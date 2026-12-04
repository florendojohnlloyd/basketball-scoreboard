import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  createCloudBackup, encryptBackup, decryptBackup, generateDataKey, wrapKey, unwrapKey, generateRecoveryCode,
  isJunkHardwareId, readHardwareId, rcSecret, hwSecret, MAX_QUEUE, type SafeStorageLike,
} from '../cloudBackup';
import { isCloudEndpointConfigured, CLOUD_BACKUP_ENDPOINT } from '../../shared/cloudConfig';

const EP = 'https://backup.example.workers.dev';
const HW = 'a1b2c3d4-1111-4222-8333-123456789abc';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const ZIP = (n: number) => Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.from(`zip-${n}`)]);

/** Minimal in-memory server speaking the Worker protocol. */
function makeServer() {
  const s = {
    online: true, registers: 0, uploads: [] as string[], failNext: 0,
    installs: new Map<string, any>(), files: new Map<string, { data: Buffer; at: string }>(), clock: 0,
    fetch: async (url: any, init: any = {}): Promise<Response> => {
      if (!s.online) throw new TypeError('fetch failed');
      if (s.failNext > 0) { s.failNext--; return new Response('{"error":"boom"}', { status: 503 }); }
      const path = new URL(String(url)).pathname;
      const j = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st });
      const body = init.body;
      if (path === '/v1/register') {
        s.registers++;
        const b = JSON.parse(body);
        s.installs.set(b.installId, { ...b, token: 't' + s.registers });
        return j({ installId: b.installId, installToken: 't' + s.registers, recoveryCode: b.recoveryCode }, 201);
      }
      if (path === '/v1/recover') {
        const b = JSON.parse(body);
        const inst = [...s.installs.values()].find(i => (b.hwId ? i.hwId === b.hwId : i.recoveryCode === b.recoveryCode));
        if (!inst) return j({ error: 'not_found' }, 404);
        inst.token = 'rotated' + (++s.registers);
        const backups = [...s.files.entries()].map(([k, v]) => ({ name: k, size: v.data.length, sha256: sha(v.data), createdAt: v.at }));
        return j({ installId: inst.installId, installToken: inst.token, venueName: 'Gym A', lastBackupAt: '2026-01-01T00:02:00.000Z', ...(b.hwId ? { keyBlobHw: inst.keyBlobHw } : { keyBlobRc: inst.keyBlobRc }), backups });
      }
      const m = /^\/v1\/backups\/(.+)$/.exec(path);
      if (m && init.method === 'PUT') {
        const name = decodeURIComponent(m[1]);
        const data = Buffer.from(body);
        if (sha(data) !== init.headers['x-backup-sha256']) return j({ error: 'sha256_mismatch' }, 422);
        s.files.set(name, { data, at: new Date(2026, 0, 1, 0, ++s.clock).toISOString() });
        s.uploads.push(name);
        return j({ ok: true }, 201);
      }
      if (m && init.method === 'GET') {
        const f = s.files.get(decodeURIComponent(m[1]));
        return f ? new Response(f.data as any, { status: 200 }) : j({ error: 'not_found' }, 404);
      }
      return j({ error: 'nope' }, 404);
    },
  };
  return s;
}

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cloudbk-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const zipFile = (n: number): string => { const p = join(dir, `scoreboard_auto_${n}.zip`); writeFileSync(p, ZIP(n)); return p; };
let last: ReturnType<typeof createCloudBackup> | undefined;
const mk = (server: ReturnType<typeof makeServer>, extra: any = {}) =>
  (last = createCloudBackup({ userDataPath: dir, endpoint: EP, appVersion: '1.0.1', fetch: server.fetch as any, getHardwareId: async () => HW, ...extra }));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
/** let the fire-and-forget enqueue start, then wait for the in-flight upload to finish */
const settle = async () => { await sleep(20); await last!.processQueue(); await sleep(5); };

const PLACEHOLDER_ENDPOINT = 'https://ligacontrol-backup.<subdomain>.workers.dev';

describe('config', () => {
  it('placeholder endpoint is disabled', () => {
    expect(isCloudEndpointConfigured(PLACEHOLDER_ENDPOINT)).toBe(false);
    expect(isCloudEndpointConfigured(CLOUD_BACKUP_ENDPOINT)).toBe(true);
    expect(isCloudEndpointConfigured('')).toBe(false);
    expect(isCloudEndpointConfigured('https://x.workers.dev')).toBe(true);
    expect(isCloudEndpointConfigured('http://example.com')).toBe(false);
    expect(isCloudEndpointConfigured('http://127.0.0.1:8787')).toBe(true);
  });
  it('disabled manager does nothing and creates no files', async () => {
    const server = makeServer();
    const c = last = createCloudBackup({ userDataPath: dir, endpoint: PLACEHOLDER_ENDPOINT, appVersion: '1', fetch: server.fetch as any });
    c.onBackupCreated(zipFile(1));
    await settle();
    expect(server.registers).toBe(0);
    expect(existsSync(join(dir, 'cloud-backup.json'))).toBe(false);
    expect((await c.getStatus()).enabled).toBe(false);
    expect(await c.getRecoveryCode()).toBeNull();
  });
});

describe('hardware id', () => {
  it('rejects junk uuids', () => {
    for (const j of ['', null, '00000000-0000-0000-0000-000000000000', 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
      '03000200-0400-0500-0006-000700080009', 'To Be Filled By O.E.M.', '12121212-1212-1212-1212-121212121212']) {
      expect(isJunkHardwareId(j as any)).toBe(true);
    }
    expect(isJunkHardwareId(HW)).toBe(false);
  });
  it('readHardwareId runs powershell and filters junk', async () => {
    let args: any;
    const ok = await readHardwareId(async (f, a, o) => { args = [f, a, o]; return { stdout: HW.toUpperCase() + '\r\n' }; }, 'win32');
    expect(ok).toBe(HW);
    expect(args[1].join(' ')).toContain('Win32_ComputerSystemProduct');
    expect(args[2].timeout).toBe(5000);
    expect(await readHardwareId(async () => ({ stdout: '03000200-0400-0500-0006-000700080009' }), 'win32')).toBeNull();
    expect(await readHardwareId(async () => { throw new Error('timeout'); }, 'win32')).toBeNull();
    expect(await readHardwareId(async () => ({ stdout: HW }), 'linux')).toBeNull();
  });
});

describe('crypto', () => {
  it('round trips and detects tampering / wrong key', () => {
    const key = generateDataKey();
    const plain = Buffer.from('hello backup'.repeat(1000));
    const enc = encryptBackup(plain, key);
    expect(enc.subarray(0, 4).toString()).toBe('LGCB');
    expect(enc.includes(plain.subarray(0, 20))).toBe(false);
    expect(decryptBackup(enc, key).equals(plain)).toBe(true);
    expect(() => decryptBackup(enc, generateDataKey())).toThrow(/decrypt/);
    const bad = Buffer.from(enc); bad[bad.length - 1] ^= 1;
    expect(() => decryptBackup(bad, key)).toThrow();
  });
  it('unwraps key blobs with recovery code and hardware id only', async () => {
    const dataKey = generateDataKey();
    const code = generateRecoveryCode();
    expect(code).toMatch(/^LIGA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const rc = await wrapKey({ dataKey, recoveryCode: code }, rcSecret(code));
    const hw = await wrapKey({ dataKey, recoveryCode: code }, hwSecret(HW));
    expect((await unwrapKey(rc, rcSecret(code.toLowerCase().replace(/-/g, ' ')))).dataKey.equals(dataKey)).toBe(true);
    const u = await unwrapKey(hw, hwSecret(HW.toUpperCase()));
    expect(u.dataKey.equals(dataKey)).toBe(true);
    expect(u.recoveryCode).toBe(code);
    await expect(unwrapKey(rc, rcSecret('LIGA-AAAA-BBBB-CCCC'))).rejects.toThrow();
    await expect(unwrapKey(hw, hwSecret('other'))).rejects.toThrow();
  }, 20_000);
});

describe('queue and upload', () => {
  it('registers once, uploads encrypted, persists state', async () => {
    const server = makeServer();
    const c = mk(server);
    c.onBackupCreated(zipFile(1));
    await settle();
    c.onBackupCreated(zipFile(2));
    await settle();
    expect(server.registers).toBe(1);
    expect(server.uploads).toEqual(['scoreboard_auto_1.zip.enc', 'scoreboard_auto_2.zip.enc']);
    const stored = server.files.get('scoreboard_auto_1.zip.enc')!.data;
    expect(stored.includes(Buffer.from('zip-1'))).toBe(false);
    const st = await c.getStatus();
    expect(st).toMatchObject({ enabled: true, registered: true, pending: 0, lastResult: 'success', offline: false, hasHardwareId: true });
    const reg = [...server.installs.values()][0];
    expect(reg.keyBlobHw).toBeTruthy();
    // a new instance reuses identity: no second registration
    const c2 = mk(server);
    c2.onBackupCreated(zipFile(3));
    await settle();
    expect(server.registers).toBe(1);
    expect(await c2.getRecoveryCode()).toBe(await c.getRecoveryCode());
  });

  it('keeps the data key and token encrypted at rest with safeStorage', async () => {
    const server = makeServer();
    const safe: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: s => Buffer.from(s, 'utf8').reverse(),
      decryptString: b => Buffer.from(b).reverse().toString('utf8'),
    };
    const c = mk(server, { safeStorage: safe });
    const code = await c.getRecoveryCode();
    const file = readFileSync(join(dir, 'cloud-backup.json'), 'utf8');
    expect(JSON.parse(file).secrets.mode).toBe('safe');
    expect(file).not.toContain(code!);
    expect(file).not.toContain('dataKey');
    expect(await mk(server, { safeStorage: safe }).getRecoveryCode()).toBe(code);
  });

  it('flags plaintext secret storage in status when safeStorage is unavailable', async () => {
    const server = makeServer();
    const c = mk(server, { safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' } });
    await c.getRecoveryCode();
    expect((await c.getStatus()).secretsPlaintext).toBe(true);
    const d2 = mk(makeServer(), { safeStorage: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString() } });
    await d2.getRecoveryCode();
    expect((await d2.getStatus()).secretsPlaintext).toBe(false);
  });

  it('waits quietly offline with backoff, persists queue, then uploads only the newest', async () => {
    const server = makeServer();
    server.online = false;
    let t = 1_000_000;
    const c = mk(server, { now: () => t });
    c.onBackupCreated(zipFile(1)); await settle();
    c.onBackupCreated(zipFile(2)); await settle(); // inside backoff: no new attempt
    c.onBackupCreated(zipFile(3)); await settle();
    let st = await c.getStatus();
    expect(st.pending).toBe(3);
    expect(st.offline).toBe(true);
    expect(st.lastResult).toBeNull(); // offline is not an error
    expect(st.nextAttemptAt).not.toBeNull();
    expect(server.registers).toBe(0);

    // persisted across restart
    const c2 = mk(server, { now: () => t });
    expect((await c2.getStatus()).pending).toBe(3);
    await c2.processQueue(); // still backing off, still offline
    expect((await c2.getStatus()).pending).toBe(3);

    server.online = true;
    t += 11 * 60_000;
    await c2.processQueue();
    expect(server.uploads).toEqual(['scoreboard_auto_3.zip.enc']);
    st = await c2.getStatus();
    expect(st).toMatchObject({ pending: 0, offline: false, lastResult: 'success' });
  });

  it('backoff grows and server errors are reported as failed', async () => {
    const server = makeServer();
    let t = 0;
    const c = mk(server, { now: () => t });
    server.failNext = 5;
    c.onBackupCreated(zipFile(1)); await settle();
    let st = await c.getStatus();
    expect(st.lastResult).toBe('failed');
    expect(st.pending).toBe(1);
    const first = Date.parse(st.nextAttemptAt!) - t;
    t += first + 1;
    await c.processQueue(); await settle();
    st = await c.getStatus();
    expect(Date.parse(st.nextAttemptAt!) - t).toBeGreaterThan(first);
    t += 3_600_000;
    server.failNext = 0;
    await c.processQueue();
    expect((await c.getStatus()).pending).toBe(0);
  });

  it('caps the queue at 20 and drops files that vanished', async () => {
    const server = makeServer();
    server.online = false;
    const c = mk(server);
    for (let i = 0; i < MAX_QUEUE + 5; i++) { c.onBackupCreated(zipFile(i)); await new Promise(r => setTimeout(r, 2)); }
    await settle();
    expect((await c.getStatus()).pending).toBe(MAX_QUEUE);
    rmSync(join(dir, `scoreboard_auto_${MAX_QUEUE + 4}.zip`));
    server.online = true;
    await c.processQueue({ force: true });
    // newest vanished -> dropped, next newest uploaded
    expect(server.uploads).toEqual([`scoreboard_auto_${MAX_QUEUE + 3}.zip.enc`]);
    expect((await c.getStatus()).pending).toBe(0);
  });
});

describe('restore', () => {
  async function seed() {
    const server = makeServer();
    const c = mk(server);
    c.onBackupCreated(zipFile(1)); await settle();
    c.onBackupCreated(zipFile(2)); await settle();
    return { server, code: (await c.getRecoveryCode())! };
  }

  it('fresh install finds the cloud backup by hardware id and restores the newest', async () => {
    const { server } = await seed();
    const dir2 = mkdtempSync(join(tmpdir(), 'cloudbk2-'));
    try {
      const fresh = createCloudBackup({ userDataPath: dir2, endpoint: EP, appVersion: '1', fetch: server.fetch as any, getHardwareId: async () => HW });
      let restoredBytes: Buffer | null = null;
      const offer = await fresh.findOfferForThisPc(async p => { restoredBytes = readFileSync(p); return { restored: true }; });
      expect(offer?.backupName).toBe('scoreboard_auto_2.zip.enc');
      expect(offer?.venueName).toBe('Gym A');
      expect(offer?.createdAt).toBe('2026-01-01T00:02:00.000Z');
      const r = await offer!.restore();
      expect(r.restored).toBe(true);
      expect(restoredBytes!.equals(ZIP(2))).toBe(true);
      // identity adopted so uploads continue on the same install
      const st = await fresh.getStatus();
      expect(st.registered).toBe(true);
    } finally { rmSync(dir2, { recursive: true, force: true }); }
  });

  it('restores with the recovery code, wrong code gives a friendly error', async () => {
    const { server, code } = await seed();
    const dir2 = mkdtempSync(join(tmpdir(), 'cloudbk2-'));
    try {
      const fresh = createCloudBackup({ userDataPath: dir2, endpoint: EP, appVersion: '1', fetch: server.fetch as any, getHardwareId: async () => null });
      let bytes: Buffer | null = null;
      const r = await fresh.restoreWithRecoveryCode(code.toLowerCase(), async p => { bytes = readFileSync(p); return { restored: true }; });
      expect(r.restored).toBe(true);
      expect(bytes!.equals(ZIP(2))).toBe(true);
      await expect(fresh.restoreWithRecoveryCode('LIGA-AAAA-BBBB-CCCC', async () => ({ restored: true }))).rejects.toThrow(/not found/);
      server.online = false;
      await expect(fresh.restoreWithRecoveryCode(code, async () => ({ restored: true }))).rejects.toThrow(/internet/);
    } finally { rmSync(dir2, { recursive: true, force: true }); }
  });

  it('no offer when offline, unknown PC or no hardware id', async () => {
    const { server } = await seed();
    const noop = async () => ({ restored: true });
    server.online = false;
    expect(await mk(server).findOfferForThisPc(noop)).toBeNull();
    server.online = true;
    expect(await mk(server, { getHardwareId: async () => '99999999-8888-4777-8666-555555555555' }).findOfferForThisPc(noop)).toBeNull();
    expect(await mk(server, { getHardwareId: async () => null }).findOfferForThisPc(noop)).toBeNull();
  });
});

describe('fresh-install cloud offer', () => {
  it('offers the cloud backup when no local backup exists', async () => {
    const { offerFreshInstallRestore } = await import('../autoBackup');
    let message = '';
    let restored = false;
    const r = await offerFreshInstallRestore({
      userDataPath: dir, locations: [],
      showMessageBox: async o => { message = o.message; return { response: 0 }; },
      restore: async () => ({ restored: false }),
      cloudOffer: async () => ({ createdAt: '2026-01-02T03:04:05.000Z', venueName: 'Gym A', restore: async () => { restored = true; return { restored: true }; } }),
    });
    expect(r).toBe(true);
    expect(restored).toBe(true);
    expect(message).toContain('Found a cloud backup registered for this PC');
    expect(message).toContain('Gym A');
  });
  it('does nothing when the cloud has nothing', async () => {
    const { offerFreshInstallRestore } = await import('../autoBackup');
    expect(await offerFreshInstallRestore({
      userDataPath: dir, locations: [], showMessageBox: async () => ({ response: 0 }),
      restore: async () => ({ restored: true }), cloudOffer: async () => null,
    })).toBe(false);
  });
});
