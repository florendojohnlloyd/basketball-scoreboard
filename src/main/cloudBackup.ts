/**
 * Cloud backup (phase 2): encrypted off-site copies of every auto backup, queued while offline.
 *
 * No electron imports - fetch, clock, filesystem, safeStorage and the hardware-id probe are
 * injected so everything is testable.
 *
 * DESIGN / TRADE-OFFS
 *  - Every install has a random 256-bit dataKey. Backups are AES-256-GCM encrypted on the PC
 *    before upload, so R2 only ever holds ciphertext.
 *  - The dataKey is wrapped twice and the wrapped copies are stored on the server:
 *      keyBlobRc = AES-GCM(scrypt(recoveryCode)),  keyBlobHw = AES-GCM(scrypt(hardwareId)).
 *    The blob plaintext is {dataKey, recoveryCode}, so a PC that recovers by hardware id also
 *    learns its recovery code again.
 *  - The recovery code is generated on the PC (60 bits, LIGA-XXXX-XXXX-XXXX) and sent to the
 *    Worker over HTTPS at registration. The Worker stores it AES-GCM-encrypted with RC_ENC_KEY (so
 *    the admin portal can show it) plus its SHA-256 for lookup.
 *    => By design the operator of the Worker (holder of ADMIN_TOKEN + RC_ENC_KEY) can read the
 *    recovery code, fetch keyBlobRc and therefore decrypt any venue's backups. That is the
 *    requirement ("admin can recover any venue's data"); it is NOT zero-knowledge. Likewise anyone
 *    who knows a PC's hardware UUID can recover that PC's backups (rate limited to 10/hour/IP).
 *  - installToken (32 random bytes) authenticates uploads; the server keeps only its SHA-256.
 *    It is rotated on every /v1/recover.
 *  - Local secrets (installToken, recoveryCode, dataKey) are stored with Electron safeStorage when
 *    available (Windows DPAPI), otherwise base64 (still only readable by the Windows user).
 */
import { randomBytes, randomInt, randomUUID, createHash, createCipheriv, createDecipheriv, scrypt } from 'node:crypto';
import * as nodeFs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { basename, join } from 'node:path';
import { hostname, platform } from 'node:os';
import { isCloudEndpointConfigured } from '../shared/cloudConfig';
import type { CloudBackupStatus } from '../shared/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_QUEUE = 20;
/** Cloud storage is Cloudflare D1 (free plan, no R2): the Worker rejects bodies over 10 MB. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const STARTUP_DELAY_MS = 60_000;
export const POLL_INTERVAL_MS = 5 * 60_000;
export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 60_000;
const DISCOVERY_TIMEOUT_MS = 6_000;
const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I
const MAGIC = Buffer.from('LGCB');
const FORMAT_VERSION = 1;
const SCRYPT_N = 1 << 15;
const SCRYPT_OPTS = { N: SCRYPT_N, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

// ---------------------------------------------------------------------------
// Recovery code
// ---------------------------------------------------------------------------

export function generateRecoveryCode(): string {
  const part = (): string => Array.from({ length: 4 }, () => RC_ALPHABET[randomInt(RC_ALPHABET.length)]).join('');
  return `LIGA-${part()}-${part()}-${part()}`;
}

export function normalizeRecoveryCode(input: string): string {
  const raw = String(input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('LIGA') ? raw.slice(4) : raw;
  if (body.length !== 12) return String(input).trim().toUpperCase();
  return `LIGA-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

// ---------------------------------------------------------------------------
// Hardware id
// ---------------------------------------------------------------------------

const KNOWN_JUNK_UUIDS = new Set([
  '03000200-0400-0500-0006-000700080009',
  '00020003-0004-0005-0006-000700080009',
  '12345678-1234-5678-9012-345678901234',
  '01234567-89ab-cdef-0123-456789abcdef',
  '0d0d0d0d-0d0d-0d0d-0d0d-0d0d0d0d0d0d',
]);

export function isJunkHardwareId(raw: string | null | undefined): boolean {
  if (!raw) return true;
  const id = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return true;
  if (KNOWN_JUNK_UUIDS.has(id)) return true;
  const hex = id.replace(/-/g, '');
  if (new Set(hex).size <= 3) return true; // 0000.., ffff.., fefe.., 1212..
  return false;
}

export type ExecFileFn = (file: string, args: string[], opts: { timeout: number; windowsHide: boolean }) => Promise<{ stdout: string }>;

const defaultExec: ExecFileFn = (file, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(file, args, opts, (e, stdout) => (e ? reject(e) : resolve({ stdout: String(stdout) })));
  });

/** SMBIOS system UUID via PowerShell (5 s timeout). null when unavailable or a vendor-default junk value. */
export async function readHardwareId(exec: ExecFileFn = defaultExec, plat: string = platform()): Promise<string | null> {
  if (plat !== 'win32') return null;
  try {
    const { stdout } = await exec('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_ComputerSystemProduct).UUID'], { timeout: 5000, windowsHide: true });
    const id = stdout.trim().toLowerCase();
    return isJunkHardwareId(id) ? null : id;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Crypto
// ---------------------------------------------------------------------------

export function generateDataKey(): Buffer {
  return randomBytes(32);
}

/** Layout: "LGCB" | ver(1) | iv(12) | tag(16) | ciphertext. Header is authenticated as AAD. */
export function encryptBackup(plain: Buffer, dataKey: Buffer): Buffer {
  const iv = randomBytes(12);
  const aad = Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION])]);
  const c = createCipheriv('aes-256-gcm', dataKey, iv);
  c.setAAD(aad);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([aad, iv, c.getAuthTag(), ct]);
}

export function decryptBackup(blob: Buffer, dataKey: Buffer): Buffer {
  if (blob.length < 33 || !blob.subarray(0, 4).equals(MAGIC)) throw new Error('Not a LigaControl encrypted backup');
  if (blob[4] !== FORMAT_VERSION) throw new Error(`Unsupported backup format version ${blob[4]}`);
  const iv = blob.subarray(5, 17);
  const tag = blob.subarray(17, 33);
  const d = createDecipheriv('aes-256-gcm', dataKey, iv);
  d.setAAD(blob.subarray(0, 5));
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(blob.subarray(33)), d.final()]);
  } catch {
    throw new Error('Backup could not be decrypted (wrong key or corrupted data)');
  }
}

function deriveKey(secret: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, 32, SCRYPT_OPTS, (e, k) => (e ? reject(e) : resolve(k)));
  });
}

export interface KeyPayload { dataKey: string; recoveryCode: string }

/** base64( ver(1) | salt(16) | iv(12) | tag(16) | ct ) of JSON {dataKey (b64), recoveryCode} */
export async function wrapKey(payload: { dataKey: Buffer; recoveryCode: string }, secret: string): Promise<string> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(secret, salt);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const json: KeyPayload = { dataKey: payload.dataKey.toString('base64'), recoveryCode: payload.recoveryCode };
  const ct = Buffer.concat([c.update(JSON.stringify(json), 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from([FORMAT_VERSION]), salt, iv, c.getAuthTag(), ct]).toString('base64');
}

export async function unwrapKey(blobB64: string, secret: string): Promise<{ dataKey: Buffer; recoveryCode: string }> {
  const b = Buffer.from(blobB64, 'base64');
  if (b.length < 46 || b[0] !== FORMAT_VERSION) throw new Error('Unsupported key blob');
  const key = await deriveKey(secret, b.subarray(1, 17));
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(17, 29));
  d.setAuthTag(b.subarray(29, 45));
  let plain: string;
  try { plain = Buffer.concat([d.update(b.subarray(45)), d.final()]).toString('utf8'); } catch { throw new Error('Wrong recovery code or hardware id'); }
  const p = JSON.parse(plain) as KeyPayload;
  return { dataKey: Buffer.from(p.dataKey, 'base64'), recoveryCode: p.recoveryCode };
}

export const rcSecret = (code: string): string => 'liga-rc:' + normalizeRecoveryCode(code);
export const hwSecret = (hwId: string): string => 'liga-hw:' + hwId.trim().toLowerCase();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(s: string): Buffer;
  decryptString(b: Buffer): string;
}

type FsLike = Pick<typeof nodeFs, 'readFile' | 'writeFile' | 'rename' | 'mkdir' | 'unlink'>;

export interface CloudBackupDeps {
  userDataPath: string;
  /** Worker base URL; empty / placeholder = cloud disabled */
  endpoint: string;
  appVersion: string;
  fetch?: typeof fetch;
  now?: () => number;
  fs?: FsLike;
  safeStorage?: SafeStorageLike | null;
  getHardwareId?: () => Promise<string | null>;
  getVenueName?: () => string | undefined;
  startupDelayMs?: number;
  intervalMs?: number;
  /** Directory for downloaded-and-decrypted restore archives (default userData/cloud-restore-tmp) */
  tmpDir?: string;
}

interface Secrets { installToken: string | null; recoveryCode: string; dataKey: string }

interface StateFile {
  version: 1;
  installId: string;
  /** endpoint the current identity is registered with (null = not registered) */
  registeredEndpoint: string | null;
  secrets: { mode: 'safe' | 'plain'; data: string };
  queue: string[];
  lastUpload: { at: string; name: string | null; ok: boolean; error: string | null } | null;
  failures: number;
  nextAttemptAt: number;
  offline: boolean;
}

export interface CloudBackupInfo { name: string; size: number; sha256: string; createdAt: string }

export interface CloudRestoreSession {
  installId: string;
  /** Empty until adopted: discovery never mints a token (see mintToken). */
  installToken: string;
  /** Request body that re-identifies the install for the adopt call. */
  adoptBody: { hwId: string } | { recoveryCode: string };
  dataKey: Buffer;
  recoveryCode: string;
  backups: CloudBackupInfo[];
  venueName?: string | null;
  lastBackupAt?: string | null;
}

export interface CloudRestoreOffer {
  createdAt: string;
  backupName: string;
  /** Venue name the install registered with (shown so the user can spot a foreign backup). */
  venueName: string | null;
  /** Downloads, decrypts, verifies and restores via the supplied restore function. */
  restore: () => Promise<{ restored: boolean; error?: string }>;
}

class HttpError extends Error {
  constructor(public status: number, public code: string) { super(`HTTP ${status} ${code}`); }
}
class NetworkError extends Error {}

export interface CloudBackupManager {
  isEnabled(): boolean;
  /** Phase-2 hook: pass to autoBackup.addBackupCreatedListener */
  onBackupCreated(zipPath: string): void;
  processQueue(opts?: { force?: boolean }): Promise<void>;
  start(): void;
  stop(): void;
  getStatus(): Promise<CloudBackupStatus>;
  getRecoveryCode(): Promise<string | null>;
  /** Fresh install: is there a cloud backup for this PC (by hardware id)? Never throws. */
  findOfferForThisPc(restoreArchive: RestoreFn): Promise<CloudRestoreOffer | null>;
  /** Restore with a typed recovery code. Throws a user-readable Error on failure. */
  restoreWithRecoveryCode(code: string, restoreArchive: RestoreFn): Promise<{ restored: boolean; error?: string }>;
}

export type RestoreFn = (archivePath: string) => Promise<{ restored: boolean; error?: string }>;

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

export function createCloudBackup(deps: CloudBackupDeps): CloudBackupManager {
  const fs: FsLike = deps.fs ?? nodeFs;
  const doFetch: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init));
  const now = deps.now ?? Date.now;
  const endpoint = (deps.endpoint ?? '').replace(/\/+$/, '');
  const enabled = isCloudEndpointConfigured(endpoint);
  const statePath = join(deps.userDataPath, 'cloud-backup.json');
  const tmpDir = deps.tmpDir ?? join(deps.userDataPath, 'cloud-restore-tmp');

  let state: StateFile | null = null;
  let secrets: Secrets | null = null;
  let loading: Promise<void> | null = null;
  let running: Promise<void> | null = null;
  let saveChain: Promise<void> = Promise.resolve();
  let saveSeq = 0;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let hwCache: Promise<string | null> | undefined;

  let hwKnown = false;
  const getHw = (): Promise<string | null> => (hwCache ??= (deps.getHardwareId ?? (() => readHardwareId()))().catch(() => null).then(v => { hwKnown = !!v; return v; }));

  // ---- persistence ----
  function packSecrets(s: Secrets): StateFile['secrets'] {
    const json = JSON.stringify(s);
    const ss = deps.safeStorage;
    try {
      if (ss && ss.isEncryptionAvailable()) return { mode: 'safe', data: ss.encryptString(json).toString('base64') };
    } catch { /* fall through to plain */ }
    return { mode: 'plain', data: Buffer.from(json, 'utf8').toString('base64') };
  }

  function safeStorageAvailable(): boolean {
    try { return !!deps.safeStorage && deps.safeStorage.isEncryptionAvailable(); } catch { return false; }
  }

  function unpackSecrets(p: StateFile['secrets']): Secrets | null {
    try {
      const raw = Buffer.from(p.data, 'base64');
      const json = p.mode === 'safe' ? deps.safeStorage!.decryptString(raw) : raw.toString('utf8');
      const s = JSON.parse(json) as Secrets;
      return s && s.dataKey && s.recoveryCode ? s : null;
    } catch { return null; }
  }

  function load(): Promise<void> {
    return (loading ??= doLoad());
  }

  async function doLoad(): Promise<void> {
    try {
      const raw = JSON.parse(await fs.readFile(statePath, 'utf8') as string) as StateFile;
      if (raw && raw.version === 1 && typeof raw.installId === 'string') {
        const s = unpackSecrets(raw.secrets);
        if (s) {
          state = { ...raw, queue: Array.isArray(raw.queue) ? raw.queue.filter(q => typeof q === 'string') : [] };
          secrets = s;
        }
      }
    } catch { /* missing / corrupt = no state yet */ }
  }

  function save(): Promise<void> {
    if (!state || !secrets) return Promise.resolve();
    const snapshot: StateFile = { ...state, secrets: packSecrets(secrets), queue: [...state.queue] };
    const tmp = `${statePath}.${process.pid}.${++saveSeq}.tmp`;
    saveChain = saveChain.then(async () => {
      try {
        await fs.mkdir(deps.userDataPath, { recursive: true });
        await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
        await fs.rename(tmp, statePath);
      } catch (e) {
        console.warn('[CloudBackup] could not save state:', (e as Error).message);
        try { await fs.unlink(tmp); } catch { /* ignore */ }
      }
    });
    return saveChain;
  }

  /** Create installId / recovery code / data key on first use (only when cloud is enabled). */
  async function ensureIdentity(): Promise<boolean> {
    if (!enabled) return false;
    await load();
    if (state && secrets) return true;
    state = {
      version: 1, installId: randomUUID(), registeredEndpoint: null, secrets: { mode: 'plain', data: '' },
      queue: [], lastUpload: null, failures: 0, nextAttemptAt: 0, offline: false,
    };
    secrets = { installToken: null, recoveryCode: generateRecoveryCode(), dataKey: generateDataKey().toString('base64') };
    await save();
    return true;
  }

  // ---- http ----
  async function http(path: string, init: { method: string; headers?: Record<string, string>; body?: Buffer | string; timeoutMs?: number }): Promise<Response> {
    let res: Response;
    try {
      res = await doFetch(endpoint + path, {
        method: init.method,
        headers: init.headers,
        body: init.body as any,
        signal: AbortSignal.timeout(init.timeoutMs ?? REQUEST_TIMEOUT_MS),
      });
    } catch (e) {
      throw new NetworkError((e as Error).message);
    }
    if (!res.ok) {
      let code = 'error';
      try { code = ((await res.json()) as { error?: string }).error ?? code; } catch { /* ignore */ }
      throw new HttpError(res.status, code);
    }
    return res;
  }
  const jsonHeaders = { 'content-type': 'application/json' };

  async function ensureRegistered(): Promise<void> {
    if (!state || !secrets) throw new Error('no identity');
    if (state.registeredEndpoint === endpoint && secrets.installToken) return;
    const hwId = await getHw();
    const dataKey = Buffer.from(secrets.dataKey, 'base64');
    const body = {
      installId: state.installId,
      hwId: hwId ?? undefined,
      venueName: deps.getVenueName?.() ?? safeHostname(),
      appVersion: deps.appVersion,
      recoveryCode: secrets.recoveryCode,
      keyBlobRc: await wrapKey({ dataKey, recoveryCode: secrets.recoveryCode }, rcSecret(secrets.recoveryCode)),
      keyBlobHw: hwId ? await wrapKey({ dataKey, recoveryCode: secrets.recoveryCode }, hwSecret(hwId)) : undefined,
    };
    try {
      const res = await http('/v1/register', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) });
      const j = (await res.json()) as { installToken: string };
      secrets.installToken = j.installToken;
      state.registeredEndpoint = endpoint;
      await save();
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) {
        // id or code already taken (lost response / reset server): start a fresh identity next time, keep the key
        state.installId = randomUUID();
        secrets.recoveryCode = generateRecoveryCode();
        await save();
      }
      throw e;
    }
  }

  // ---- queue ----
  function backoff(): void {
    if (!state) return;
    state.failures += 1;
    state.nextAttemptAt = now() + Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (state.failures - 1));
  }

  function recordFailure(e: unknown): void {
    if (!state) return;
    backoff();
    if (e instanceof NetworkError) {
      state.offline = true; // quiet: offline is normal at venues
    } else {
      state.offline = false;
      state.lastUpload = { at: new Date(now()).toISOString(), name: null, ok: false, error: (e as Error).message };
    }
  }

  async function uploadOne(zipPath: string): Promise<'ok' | 'missing' | 'dropped'> {
    let zip: Buffer;
    try { zip = await fs.readFile(zipPath) as Buffer; } catch { return 'missing'; }
    const enc = encryptBackup(zip, Buffer.from(secrets!.dataKey, 'base64'));
    const name = `${basename(zipPath)}.enc`;
    if (enc.length > MAX_UPLOAD_BYTES) {
      state!.lastUpload = { at: new Date(now()).toISOString(), name, ok: false, error: 'Backup is larger than the 10 MB cloud limit (skipped, not retried)' };
      return 'dropped';
    }
    try {
      await http(`/v1/backups/${encodeURIComponent(name)}`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${secrets!.installToken}`,
          'x-backup-sha256': createHash('sha256').update(enc).digest('hex'),
          'content-type': 'application/octet-stream',
        },
        body: enc,
        timeoutMs: 5 * 60_000,
      });
    } catch (e) {
      if (e instanceof HttpError && [400, 413, 422].includes(e.status)) {
        state!.lastUpload = { at: new Date(now()).toISOString(), name, ok: false, error: `Rejected by server (${e.code})` };
        return 'dropped';
      }
      throw e;
    }
    state!.lastUpload = { at: new Date(now()).toISOString(), name, ok: true, error: null };
    return 'ok';
  }

  async function runQueue(force: boolean): Promise<void> {
    if (!(await ensureIdentity()) || !state || !secrets) return;
    if (state.queue.length === 0) return;
    if (!force && now() < state.nextAttemptAt) return;
    try {
      await ensureRegistered();
      // Backups are full snapshots: upload newest first; once it lands, older queued ones are superseded.
      while (state.queue.length > 0) {
        const idx = state.queue.length - 1;
        const result = await uploadOne(state.queue[idx]);
        if (result === 'ok') {
          state.queue.splice(0, state.queue.length); // everything older is superseded by this newer snapshot
          state.failures = 0; state.nextAttemptAt = 0; state.offline = false;
        } else {
          state.queue.splice(idx, 1);
        }
        await save();
      }
    } catch (e) {
      if (e instanceof HttpError && e.status === 401) {
        // token revoked (recovered elsewhere / install deleted by admin): re-register as a new install
        state.registeredEndpoint = null;
        secrets.installToken = null;
        state.installId = randomUUID();
        secrets.recoveryCode = generateRecoveryCode();
      }
      recordFailure(e);
      await save();
    }
  }

  function processQueue(opts: { force?: boolean } = {}): Promise<void> {
    if (running) return running;
    running = runQueue(!!opts.force).catch(e => console.warn('[CloudBackup] queue error:', (e as Error).message)).finally(() => { running = null; });
    return running;
  }

  function onBackupCreated(zipPath: string): void {
    if (!enabled) return;
    void (async () => {
      if (!(await ensureIdentity()) || !state) return;
      if (!state.queue.includes(zipPath)) state.queue.push(zipPath);
      while (state.queue.length > MAX_QUEUE) state.queue.shift();
      await save();
      await processQueue();
    })().catch(e => console.warn('[CloudBackup] enqueue error:', (e as Error).message));
  }

  // ---- restore ----
  async function discoverByHardware(): Promise<CloudRestoreSession | null> {
    const hwId = await getHw();
    if (!hwId) return null;
    const res = await http('/v1/recover', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ hwId }), timeoutMs: DISCOVERY_TIMEOUT_MS });
    const j = (await res.json()) as { installId: string; keyBlobHw: string; backups: CloudBackupInfo[]; venueName?: string | null; lastBackupAt?: string | null };
    const k = await unwrapKey(j.keyBlobHw, hwSecret(hwId));
    return { installId: j.installId, installToken: '', adoptBody: { hwId }, dataKey: k.dataKey, recoveryCode: k.recoveryCode, backups: j.backups, venueName: j.venueName ?? null, lastBackupAt: j.lastBackupAt ?? null };
  }

  async function discoverByCode(code: string): Promise<CloudRestoreSession> {
    const norm = normalizeRecoveryCode(code);
    const res = await http('/v1/recover', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ recoveryCode: norm }) });
    const j = (await res.json()) as { installId: string; keyBlobRc: string; backups: CloudBackupInfo[] };
    const k = await unwrapKey(j.keyBlobRc, rcSecret(norm));
    return { installId: j.installId, installToken: '', adoptBody: { recoveryCode: norm }, dataKey: k.dataKey, recoveryCode: k.recoveryCode || norm, backups: j.backups };
  }

  function newest(s: CloudRestoreSession): CloudBackupInfo | null {
    return [...s.backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name))[0] ?? null;
  }

  /** Adopt step: only now does the server mint a token for this PC. */
  async function mintToken(s: CloudRestoreSession): Promise<void> {
    if (s.installToken) return;
    const res = await http('/v1/recover', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...s.adoptBody, adopt: true }) });
    const j = (await res.json()) as { installId: string; installToken: string };
    if (j.installId !== s.installId || !j.installToken) throw new Error('Cloud service returned a different install; try again.');
    s.installToken = j.installToken;
  }

  /** Download + verify + decrypt to a temp zip; returns its path. */
  async function downloadDecrypted(s: CloudRestoreSession, info: CloudBackupInfo): Promise<string> {
    const res = await http(`/v1/backups/${encodeURIComponent(info.name)}`, {
      method: 'GET', headers: { authorization: `Bearer ${s.installToken}` }, timeoutMs: 5 * 60_000,
    });
    const enc = Buffer.from(await res.arrayBuffer());
    const sha = createHash('sha256').update(enc).digest('hex');
    if (sha !== info.sha256.toLowerCase()) throw new Error('Downloaded backup failed its integrity check');
    const plain = decryptBackup(enc, s.dataKey);
    if (plain.length < 4 || plain[0] !== 0x50 || plain[1] !== 0x4b) throw new Error('Decrypted backup is not a valid zip archive');
    await fs.mkdir(tmpDir, { recursive: true });
    const out = join(tmpDir, `cloud_${Date.now()}.zip`);
    await fs.writeFile(out, plain);
    return out;
  }

  /** Continue uploading to the recovered install (same key, same recovery code). */
  async function adopt(s: CloudRestoreSession): Promise<void> {
    await load();
    state = {
      version: 1, installId: s.installId, registeredEndpoint: endpoint, secrets: { mode: 'plain', data: '' },
      queue: state?.queue ?? [], lastUpload: state?.lastUpload ?? null, failures: 0, nextAttemptAt: 0, offline: false,
    };
    secrets = { installToken: s.installToken, recoveryCode: s.recoveryCode, dataKey: s.dataKey.toString('base64') };
    await save();
  }

  async function restoreSession(s: CloudRestoreSession, restoreArchive: RestoreFn): Promise<{ restored: boolean; error?: string }> {
    const info = newest(s);
    if (!info) return { restored: false, error: 'No cloud backups were found for this venue yet.' };
    await mintToken(s);
    const zip = await downloadDecrypted(s, info);
    try {
      await adopt(s);
      return await restoreArchive(zip);
    } finally {
      try { await fs.unlink(zip); } catch { /* ignore */ }
    }
  }

  async function findOfferForThisPc(restoreArchive: RestoreFn): Promise<CloudRestoreOffer | null> {
    if (!enabled) return null;
    try {
      const s = await discoverByHardware();
      const info = s ? newest(s) : null;
      if (!s || !info) return null;
      return { createdAt: s.lastBackupAt ?? info.createdAt, backupName: info.name, venueName: s.venueName ?? null, restore: () => restoreSession(s, restoreArchive) };
    } catch {
      return null; // offline / not found / wrong key: silently no offer
    }
  }

  async function restoreWithRecoveryCode(code: string, restoreArchive: RestoreFn): Promise<{ restored: boolean; error?: string }> {
    if (!enabled) throw new Error('Cloud backup is not configured in this build.');
    try {
      const s = await discoverByCode(code);
      return await restoreSession(s, restoreArchive);
    } catch (e) {
      if (e instanceof NetworkError) throw new Error('No internet connection. Connect to the internet and try again.');
      if (e instanceof HttpError) {
        if (e.status === 404) throw new Error('Recovery code not found. Check the code and try again.');
        if (e.status === 429) throw new Error('Too many attempts. Please wait an hour and try again.');
        throw new Error(`Cloud service error (${e.code}).`);
      }
      throw e;
    }
  }

  // ---- status / lifecycle ----
  async function getStatus(): Promise<CloudBackupStatus> {
    if (enabled) await load();
    const ok = state?.lastUpload?.ok === true;
    return {
      enabled,
      registered: !!state && state.registeredEndpoint === endpoint && !!secrets?.installToken,
      pending: state?.queue.length ?? 0,
      lastUploadAt: ok ? state!.lastUpload!.at : null,
      lastUploadName: ok ? state!.lastUpload!.name : null,
      lastResult: state?.lastUpload ? (state.lastUpload.ok ? 'success' : 'failed') : null,
      lastError: state?.lastUpload && !state.lastUpload.ok ? state.lastUpload.error : null,
      offline: !!state?.offline,
      nextAttemptAt: state && state.nextAttemptAt > now() ? new Date(state.nextAttemptAt).toISOString() : null,
      hasHardwareId: hwKnown,
      secretsPlaintext: !!secrets && !safeStorageAvailable(),
    };
  }

  return {
    isEnabled: () => enabled,
    onBackupCreated,
    processQueue,
    start() {
      if (!enabled || startupTimer || pollTimer) return;
      void getHw(); // warm the hardware id so status/registration do not wait for PowerShell
      startupTimer = setTimeout(() => { void processQueue(); }, deps.startupDelayMs ?? STARTUP_DELAY_MS);
      pollTimer = setInterval(() => { void processQueue(); }, deps.intervalMs ?? POLL_INTERVAL_MS);
      startupTimer.unref?.();
      pollTimer.unref?.();
    },
    stop() {
      if (startupTimer) clearTimeout(startupTimer);
      if (pollTimer) clearInterval(pollTimer);
      startupTimer = pollTimer = undefined;
    },
    getStatus,
    async getRecoveryCode() {
      if (!(await ensureIdentity()) || !secrets) return null;
      return secrets.recoveryCode;
    },
    findOfferForThisPc,
    restoreWithRecoveryCode,
  };
}

function safeHostname(): string | undefined {
  try { return hostname().slice(0, 100); } catch { return undefined; }
}
