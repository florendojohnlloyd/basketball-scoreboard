/**
 * Automatic off-PC backup.
 *
 * Zero setup: zips land in `<OneDrive>\Scoreboard Backups` (Windows already syncs that to the
 * cloud). With no OneDrive they go to `Documents\Scoreboard Backups`, flagged "not off-PC".
 * Triggers (wired in index.ts / ipcRouter.ts): after a game, on app start if the last good
 * backup is >24 h old, and on quit (bounded by a timeout). Zip creation is async.
 *
 * No electron imports: everything is injected so it is unit-testable.
 */
import { join, resolve as resolvePath, sep } from 'path';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'fs';
import { atomicWriteFileSync } from './atomicFile';
import type { BackupListEntry, BackupStatusInfo, BackupTargetInfo } from '../shared/types';
import {
  resolveSecondaryTargets, readUsbMarker, writeUsbMarker, volumeKey, driveLabel, backupFolderOf,
  copyBackupInto, pickFixedDrive, DRIVE_POLL_MS, type DriveInfo, type DriveLister,
} from './usbBackup';

export const BACKUP_FOLDER_NAME = 'Scoreboard Backups';
export const AUTO_KEEP_COUNT = 14;
export const STARTUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const QUIT_TIMEOUT_MS = 10_000;
const AUTO_NAME_RE = /^scoreboard_auto_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.zip$/;
const SETTINGS_FILE = 'backup-settings.json';

// ---------------------------------------------------------------------------
// Destination
// ---------------------------------------------------------------------------

export interface Destination {
  folder: string;
  isCloud: boolean;
  source: 'override' | 'onedrive' | 'documents';
  /** A OneDrive folder exists but no OneDrive account is signed in, so nothing is uploaded */
  oneDriveSignedOut?: boolean;
}

/**
 * Folders of the OneDrive accounts that are signed in (Windows registry
 * HKCU\Software\Microsoft\OneDrive\Accounts\*\UserFolder). A OneDrive folder can exist
 * with nobody signed in (local Windows account, OneDrive never set up): files there are
 * NOT uploaded. Returns null when it cannot be read (not Windows / reg failed) = unknown.
 */
export function readSignedInOneDriveFolders(
  runRegQuery: () => string = defaultRegQuery,
): string[] | null {
  if (process.platform !== 'win32') return null;
  let out: string;
  try { out = runRegQuery(); } catch (err) {
    // reg exits with an error when the Accounts key does not exist = never signed in
    const msg = String((err as { stdout?: unknown })?.stdout ?? '');
    if (msg || (err as { status?: number })?.status === 1) return [];
    return null;
  }
  return parseOneDriveAccounts(out);
}

export function parseOneDriveAccounts(regOutput: string): string[] {
  const folders: string[] = [];
  for (const line of regOutput.split(/\r?\n/)) {
    const m = /^\s*UserFolder\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/i.exec(line);
    if (m && m[1] && !folders.includes(m[1])) folders.push(m[1]);
  }
  return folders;
}

function defaultRegQuery(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { execFileSync } = require('child_process') as typeof import('child_process');
  return execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\OneDrive\\Accounts', '/s', '/v', 'UserFolder'],
    { encoding: 'utf8', windowsHide: true, timeout: 3000 });
}

export function oneDriveRoots(env: NodeJS.ProcessEnv, exists: (p: string) => boolean = existsSync): string[] {
  const roots: string[] = [];
  for (const k of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
    const v = env[k];
    if (v && exists(v) && !roots.includes(v)) roots.push(v);
  }
  return roots;
}

function isInside(child: string, parent: string): boolean {
  const c = resolvePath(child).toLowerCase() + sep;
  const p = resolvePath(parent).toLowerCase() + sep;
  return c.startsWith(p);
}

export function detectBackupDestination(opts: {
  env: NodeJS.ProcessEnv;
  documentsPath: string;
  override?: string | null;
  exists?: (p: string) => boolean;
  /** From readSignedInOneDriveFolders: null/undefined = unknown (trust the folder) */
  signedInFolders?: string[] | null;
}): Destination {
  const exists = opts.exists ?? existsSync;
  const roots = oneDriveRoots(opts.env, exists);
  const signed = opts.signedInFolders;
  // A OneDrive root only uploads when a signed-in account owns it
  const syncing = (root: string): boolean => !signed || signed.some(f => isInside(root, f) || isInside(f, root));
  const cloudRoots = roots.filter(syncing);
  const inCloud = (p: string): boolean => cloudRoots.some(r => isInside(p, r));

  if (opts.override && opts.override.trim()) {
    const folder = opts.override.trim();
    return { folder, isCloud: inCloud(folder), source: 'override' };
  }
  if (cloudRoots.length > 0) {
    return { folder: join(cloudRoots[0], BACKUP_FOLDER_NAME), isCloud: true, source: 'onedrive' };
  }
  if (roots.length > 0) {
    // OneDrive folder without a signed-in account: still save there, so the backups upload
    // by themselves once someone signs in, but warn that they are on this PC only for now.
    return { folder: join(roots[0], BACKUP_FOLDER_NAME), isCloud: false, source: 'onedrive', oneDriveSignedOut: true };
  }
  const folder = join(opts.documentsPath, BACKUP_FOLDER_NAME);
  // Documents may itself be redirected into OneDrive (known-folder move) — roots is empty here, so no.
  return { folder, isCloud: false, source: 'documents' };
}

// ---------------------------------------------------------------------------
// Files in the backup folder
// ---------------------------------------------------------------------------

const pad = (n: number): string => String(n).padStart(2, '0');

/** scoreboard_auto_YYYY-MM-DD_HH-mm-ss.zip in local time. */
export function autoBackupFileName(d: Date): string {
  return `scoreboard_auto_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.zip`;
}

export function listBackups(folder: string): BackupListEntry[] {
  let names: string[];
  try { names = readdirSync(folder); } catch { return []; }
  const out: BackupListEntry[] = [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.zip')) continue;
    const path = join(folder, name);
    try {
      const st = statSync(path);
      if (!st.isFile()) continue;
      out.push({
        path, name, modifiedAt: st.mtime.toISOString(), sizeBytes: st.size,
        kind: AUTO_NAME_RE.test(name) ? 'auto' : 'manual',
      });
    } catch { /* ignore unreadable entries */ }
  }
  // Newest first (mtime, then name for stability)
  out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || b.name.localeCompare(a.name));
  return out;
}

/** Delete auto backups beyond the newest `keep`. Manual backups are never touched. Returns deleted names. */
export function pruneAutoBackups(folder: string, keep: number = AUTO_KEEP_COUNT): string[] {
  let names: string[];
  try { names = readdirSync(folder); } catch { return []; }
  // Timestamped names sort chronologically.
  const autos = names.filter(n => AUTO_NAME_RE.test(n)).sort().reverse();
  const deleted: string[] = [];
  for (const n of autos.slice(Math.max(0, keep))) {
    try { unlinkSync(join(folder, n)); deleted.push(n); } catch { /* locked by sync: retry next time */ }
  }
  // Leftover partial writes from an interrupted (e.g. quit-timeout) backup.
  for (const n of names) {
    if (/^scoreboard_auto_.*\.zip\.tmp$/.test(n)) {
      try {
        if (Date.now() - statSync(join(folder, n)).mtimeMs > 60 * 60 * 1000) unlinkSync(join(folder, n));
      } catch { /* ignore */ }
    }
  }
  return deleted;
}

// ---------------------------------------------------------------------------
// Fresh install detection + archive inspection
// ---------------------------------------------------------------------------

function countFilesRecursive(dir: string, limit = 1): number {
  let n = 0;
  const walk = (d: string): void => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (n >= limit) return;
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.isFile() && !e.name.endsWith('.tmp') && !e.name.endsWith('.bak')) n++;
    }
  };
  walk(dir);
  return n;
}

/** Fresh = no ligas, no game logs, no user accounts (defaults are an empty users list). */
export function isFreshInstall(userDataPath: string): boolean {
  if (countFilesRecursive(join(userDataPath, 'ligas')) > 0) return false;
  if (countFilesRecursive(join(userDataPath, 'gameLogs')) > 0) return false;
  try {
    const raw = JSON.parse(readFileSync(join(userDataPath, 'users.json'), 'utf8'));
    if (Array.isArray(raw?.users) && raw.users.length > 0) return false;
  } catch { /* missing/unreadable = no users */ }
  return true;
}

export interface ArchiveSummary { createdAt: string | null; ligaCount: number; gameLogCount: number; userCount: number }

/** Cheap summary of an archive (entry names + manifest date) for the restore prompt. */
export async function summarizeArchive(archivePath: string): Promise<ArchiveSummary> {
  const unzipper = require('unzipper');
  const dir = await unzipper.Open.file(archivePath);
  const names: string[] = dir.files.map((f: { path: string }) => f.path);
  let createdAt: string | null = null;
  try {
    const m = dir.files.find((f: { path: string }) => f.path === 'manifest.json');
    if (m) createdAt = JSON.parse((await m.buffer()).toString('utf-8')).createdAt ?? null;
  } catch { /* ignore */ }
  let userCount = 0;
  try {
    const u = dir.files.find((f: { path: string }) => f.path === 'users.json');
    if (u) {
      const parsed = JSON.parse((await u.buffer()).toString('utf-8'));
      userCount = Array.isArray(parsed?.users) ? parsed.users.length : 0;
    }
  } catch { /* ignore */ }
  return {
    createdAt,
    ligaCount: names.filter(n => /^ligas\/[^/]+\.json$/.test(n)).length,
    gameLogCount: names.filter(n => /^gameLogs\/.+\.json$/.test(n)).length,
    userCount,
  };
}

export interface RestoreLocation { label: string; folder: string }

type MessageBoxFn = (opts: { type: 'question'; title: string; message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number }) => Promise<{ response: number }>;

/** Every backup in every location, newest first (per-location cap keeps this cheap). */
export function listBackupsAcross(locations: RestoreLocation[], perLocation = 5): BackupListEntry[] {
  const all: BackupListEntry[] = [];
  for (const loc of locations) {
    for (const b of listBackups(loc.folder).slice(0, perLocation)) all.push({ ...b, location: loc.label });
  }
  all.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || b.name.localeCompare(a.name));
  return all;
}

/**
 * On a fresh install with backups available, ask the user whether to restore the newest one
 * found in ANY location (primary/OneDrive, second drive, USBs) and say where it was found.
 * Returns true if a restore was performed (the app is relaunching).
 */
export async function offerFreshInstallRestore(deps: {
  userDataPath: string;
  /** Single folder (legacy) and/or several labelled locations */
  folder?: string;
  locations?: RestoreLocation[];
  showMessageBox: MessageBoxFn;
  restore: (archivePath: string) => Promise<{ restored: boolean; error?: string }>;
  /** Optional cloud lookup (phase 2); resolves null when offline / nothing found. Offered when no local backup exists or the cloud one is newer. */
  cloudOffer?: () => Promise<{ createdAt: string; venueName?: string | null; restore: () => Promise<{ restored: boolean; error?: string }> } | null>;
}): Promise<boolean> {
  if (!isFreshInstall(deps.userDataPath)) return false;
  const locations: RestoreLocation[] = [...(deps.locations ?? [])];
  if (deps.folder) locations.push({ label: 'this PC', folder: deps.folder });
  // Only backups that contain data are worth offering.
  let local: { candidate: BackupListEntry; summary: ArchiveSummary } | null = null;
  for (const candidate of listBackupsAcross(locations).slice(0, 8)) {
    let summary: ArchiveSummary;
    try { summary = await summarizeArchive(candidate.path); } catch { continue; }
    if (summary.ligaCount === 0 && summary.gameLogCount === 0 && summary.userCount === 0) continue;
    local = { candidate, summary };
    break;
  }

  let cloud: Awaited<ReturnType<NonNullable<typeof deps.cloudOffer>>> = null;
  if (deps.cloudOffer) {
    try { cloud = await deps.cloudOffer(); } catch { cloud = null; }
  }
  const localTime = local ? Date.parse(local.summary.createdAt ?? local.candidate.modifiedAt) : 0;
  if (cloud && (!local || Date.parse(cloud.createdAt) > localTime + 60_000)) {
    const { response } = await deps.showMessageBox({
      type: 'question',
      title: 'Cloud backup found',
      message: `Found a cloud backup registered for this PC${cloud.venueName ? ` (venue: "${cloud.venueName}")` : ''}, last backed up ${new Date(cloud.createdAt).toLocaleString()}. Restore?`,
      detail: 'This looks like a new installation. Only restore if the venue name and date look like your own data. Choose "Start fresh" to ignore the backup.',
      buttons: ['Restore', 'Start fresh'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return false;
    try {
      const r = await cloud.restore();
      if (r.restored) return true;
      console.warn('[AutoBackup] Cloud restore failed:', r.error);
    } catch (e) {
      console.warn('[AutoBackup] Cloud restore failed:', (e as Error).message);
    }
    if (!local) return false;
  }

  if (local) {
    const { candidate, summary } = local;
    const when = new Date(summary.createdAt ?? candidate.modifiedAt).toLocaleString();
    const { response } = await deps.showMessageBox({
      type: 'question',
      title: 'Backup found',
      message: `Found a backup on ${candidate.location ?? 'this PC'} from ${when} (${summary.ligaCount} liga${summary.ligaCount === 1 ? '' : 's'}, ${summary.gameLogCount} saved game${summary.gameLogCount === 1 ? '' : 's'}, ${summary.userCount} user${summary.userCount === 1 ? '' : 's'}). Restore it now?`,
      detail: `${candidate.path}

This looks like a new installation. Choose "Start fresh" to ignore the backup.`,
      buttons: ['Restore', 'Start fresh'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return false;
    try {
      const r = await deps.restore(candidate.path);
      return r.restored;
    } catch (e) {
      console.warn('[AutoBackup] Fresh-install restore failed:', (e as Error).message);
      return false;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Manager (settings, triggers, debounce, quit backup, USB / second-drive copies)
// ---------------------------------------------------------------------------

interface TargetRecord {
  kind: 'usb' | 'fixed';
  label: string;
  folder: string;
  lastCopyAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastError: string | null;
}

interface Settings {
  autoEnabled: boolean;
  folderOverride: string | null;
  lastSuccessAt: string | null;
  lastSuccessPath: string | null;
  lastAttemptAt: string | null;
  lastResult: 'success' | 'failed' | null;
  lastError: string | null;
  /** Per-secondary-target copy results, keyed 'fixed' or 'usb:<markerId>' */
  targets: Record<string, TargetRecord>;
}

const DEFAULT_SETTINGS: Settings = {
  autoEnabled: true, folderOverride: null, lastSuccessAt: null, lastSuccessPath: null,
  lastAttemptAt: null, lastResult: null, lastError: null, targets: {},
};

export type BackupCreatedListener = (zipPath: string) => void | Promise<void>;

export interface AutoBackupDeps {
  userDataPath: string;
  /** BackupService.createBackup — writes zip to dest (.tmp + rename). */
  createBackup: (dest: string) => Promise<void>;
  getDocumentsPath: () => string;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  sendEvent?: (payload: { type: string; [k: string]: unknown }) => void;
  /** Debounce for event triggers (ms). */
  debounceMs?: number;
  keep?: number;
  /** Signed-in OneDrive folders (default: Windows registry, cached 60 s); null = unknown */
  getSignedInOneDriveFolders?: () => string[] | null;
  /** Drive discovery. Omitted = no USB / second-drive features (opt-in). */
  listDrives?: DriveLister;
  /** Native dialog (asks once per unmarked USB; fresh-install restore offer on hot-plug) */
  showMessageBox?: MessageBoxFn;
  /** Used for the "offer restore when a USB with backups is inserted on a fresh install" flow */
  restore?: (archivePath: string) => Promise<{ restored: boolean; error?: string }>;
  /** USB prompts are deferred while this returns true (game clock running) */
  isClockRunning?: () => boolean;
  /** Drive poll interval (ms) */
  pollMs?: number;
  /** Phase 2 hook: called with every freshly created primary zip (a future cloud uploader queues it). Errors are swallowed. */
  onBackupCreated?: BackupCreatedListener[];
}

export interface TargetCopyResult { id: string; label: string; ok: boolean; error?: string }
export interface AutoBackupResult { success: boolean; path?: string; error?: string; skipped?: boolean; targets?: TargetCopyResult[] }

export interface AutoBackupManager {
  getStatus(): BackupStatusInfo;
  getDestination(): Destination;
  setAutoEnabled(enabled: boolean): void;
  setFolderOverride(folder: string | null): void;
  /** Debounced; safe to call from game events. Does nothing when disabled. */
  trigger(reason: string): void;
  /** Immediate backup (single-flight). Ignores the enabled flag (used by tests/"Backup now"). */
  runNow(reason: string): Promise<AutoBackupResult>;
  /** Startup catch-up: backup if the last success is older than 24 h (or never). */
  checkOnStartup(): Promise<AutoBackupResult | null>;
  /** Quit backup, resolves after done or timeout, never rejects. */
  runOnQuit(timeoutMs?: number): Promise<AutoBackupResult>;
  /** Start polling drives (hot-plug). No-op without listDrives. */
  start(): void;
  /** One drive poll (also called by the timer); resolves when done. */
  pollDrives(): Promise<void>;
  /** All places to look for backups (primary, second drive, every USB), for restore. */
  getRestoreLocations(): Promise<RestoreLocation[]>;
  /** Phase 2 hook: register a listener for newly created backups. */
  addBackupCreatedListener(cb: BackupCreatedListener): void;
  dispose(): void;
}

export function createAutoBackupManager(deps: AutoBackupDeps): AutoBackupManager {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const debounceMs = deps.debounceMs ?? 8000;
  const keep = deps.keep ?? AUTO_KEEP_COUNT;
  const settingsPath = join(deps.userDataPath, SETTINGS_FILE);
  const lister = deps.listDrives;
  const createdListeners: BackupCreatedListener[] = [...(deps.onBackupCreated ?? [])];

  // Signed-in OneDrive folders: the registry read is cheap but status is polled, so cache 60 s
  const readSignedIn = deps.getSignedInOneDriveFolders ?? (() => readSignedInOneDriveFolders());
  let signedInCache: { at: number; value: string[] | null } | null = null;
  function signedIn(): string[] | null {
    const t = Date.now();
    if (!signedInCache || t - signedInCache.at > 60_000) signedInCache = { at: t, value: readSignedIn() };
    return signedInCache.value;
  }

  let inFlight: Promise<AutoBackupResult> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let firstPendingAt = 0;
  let lastDrives: DriveInfo[] | null = null;
  let copyChain: Promise<unknown> = Promise.resolve();
  let polling = false;
  let firstPoll = true;
  const askedVolumes = new Set<string>();
  const restoreOffered = new Set<string>();
  const attempted = new Set<string>();

  function load(): Settings {
    try {
      const raw = JSON.parse(readFileSync(settingsPath, 'utf8'));
      return { ...DEFAULT_SETTINGS, ...raw, targets: { ...(raw?.targets ?? {}) } };
    } catch { return { ...DEFAULT_SETTINGS, targets: {} }; }
  }
  function save(patch: Partial<Settings>): Settings {
    const next = { ...load(), ...patch };
    try { atomicWriteFileSync(settingsPath, JSON.stringify(next, null, 2)); } catch { /* non-fatal */ }
    return next;
  }
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = copyChain.then(fn, fn);
    copyChain = p.catch(() => undefined);
    return p;
  }

  function getDestination(): Destination {
    return detectBackupDestination({ env, documentsPath: deps.getDocumentsPath(), override: load().folderOverride, signedInFolders: signedIn() });
  }

  function primaryLabel(d: Destination): string {
    if (d.source === 'override') return d.isCloud ? 'OneDrive (custom folder)' : 'Custom folder';
    if (d.source === 'onedrive') return d.isCloud ? 'OneDrive' : 'OneDrive folder (not signed in)';
    return 'This PC (Documents)';
  }

  function recordTarget(id: string, rec: Omit<TargetRecord, 'lastCopyAt'>): void {
    const s = load();
    s.targets[id] = { ...rec, lastCopyAt: now().toISOString() };
    save({ targets: s.targets });
  }

  /** Labelled backup folders on connected drives (sync, from the last poll). */
  function driveLocations(drives: DriveInfo[] | null, primaryFolder: string): RestoreLocation[] {
    const out: RestoreLocation[] = [];
    if (!drives) return out;
    const fx = pickFixedDrive(drives, env);
    if (fx && existsSync(backupFolderOf(fx)) && resolvePath(backupFolderOf(fx)) !== resolvePath(primaryFolder)) {
      out.push({ label: `Drive ${fx.id}`, folder: backupFolderOf(fx) });
    }
    for (const d of drives) {
      if (d.kind !== 'removable' || !existsSync(backupFolderOf(d))) continue;
      out.push({ label: `USB ${driveLabel(d)}`, folder: backupFolderOf(d) });
    }
    return out;
  }

  function allLocations(): RestoreLocation[] {
    const d = getDestination();
    return [{ label: primaryLabel(d), folder: d.folder }, ...driveLocations(lastDrives, d.folder)];
  }

  function getStatus(): BackupStatusInfo {
    const s = load();
    const d = getDestination();
    const targets: BackupTargetInfo[] = [{
      id: 'primary', kind: 'primary', label: primaryLabel(d), folder: d.folder, connected: true,
      lastCopyAt: s.lastAttemptAt, lastResult: s.lastResult, lastError: s.lastError,
    }];
    const sec = lastDrives ? resolveSecondaryTargets(lastDrives, { env, primaryFolder: d.folder }) : [];
    const seen = new Set<string>();
    for (const t of [...sec, ...Object.entries(s.targets).filter(([id]) => !sec.some(x => x.id === id)).map(([id, r]) => ({ id, kind: r.kind, label: r.label, folder: r.folder, drive: null as DriveInfo | null }))]) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      const r = s.targets[t.id];
      targets.push({
        id: t.id, kind: t.kind, label: t.label, folder: t.folder, connected: !!t.drive,
        lastCopyAt: r?.lastCopyAt ?? null, lastResult: r?.lastResult ?? null, lastError: r?.lastError ?? null,
      });
    }
    return {
      folder: d.folder, isCloud: d.isCloud, source: d.source, oneDriveSignedOut: d.oneDriveSignedOut ?? false, folderOverride: s.folderOverride,
      autoEnabled: s.autoEnabled, lastSuccessAt: s.lastSuccessAt, lastSuccessPath: s.lastSuccessPath,
      lastAttemptAt: s.lastAttemptAt, lastResult: s.lastResult, lastError: s.lastError,
      backups: listBackups(d.folder).slice(0, 15),
      allBackups: listBackupsAcross(allLocations(), 10).slice(0, 40),
      targets,
      drivesSupported: lastDrives !== null,
      usbBackupConnected: sec.some(t => t.kind === 'usb'),
    };
  }

  /** Copy `zipPath` to one secondary target, record the result, prune. Never throws. */
  async function copyToTarget(zipPath: string, t: { id: string; kind: 'usb' | 'fixed'; label: string; folder: string; drive: DriveInfo }): Promise<TargetCopyResult> {
    return serial(async () => {
      try {
        copyBackupInto(zipPath, t.folder, { free: t.drive.freeBytes });
        try { pruneAutoBackups(t.folder, keep); } catch { /* ignore */ }
        recordTarget(t.id, { kind: t.kind, label: t.label, folder: t.folder, lastResult: 'success', lastError: null });
        return { id: t.id, label: t.label, ok: true };
      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        recordTarget(t.id, { kind: t.kind, label: t.label, folder: t.folder, lastResult: 'failed', lastError: msg });
        return { id: t.id, label: t.label, ok: false, error: msg };
      }
    });
  }

  async function copyToSecondaries(zipPath: string, primaryFolder: string, refresh: boolean): Promise<TargetCopyResult[]> {
    if (!lister) return [];
    let drives: DriveInfo[] | null = null;
    try { drives = await lister.list(refresh); } catch { drives = null; }
    if (!drives) return [];
    lastDrives = drives;
    const results: TargetCopyResult[] = [];
    for (const t of resolveSecondaryTargets(drives, { env, primaryFolder })) results.push(await copyToTarget(zipPath, t));
    return results;
  }

  function runNow(reason: string): Promise<AutoBackupResult> {
    if (inFlight) return inFlight;
    inFlight = (async (): Promise<AutoBackupResult> => {
      const d = getDestination();
      const attemptAt = now().toISOString();
      try {
        try {
          if (!existsSync(d.folder)) mkdirSync(d.folder, { recursive: true });
        } catch (e) {
          deps.sendEvent?.({ type: 'BACKUP_DESTINATION_INACCESSIBLE', destinationFolder: d.folder });
          throw e;
        }
        const dest = join(d.folder, autoBackupFileName(now()));
        await deps.createBackup(dest);
        try { pruneAutoBackups(d.folder, keep); } catch { /* pruning must not fail the backup */ }
        save({ lastAttemptAt: attemptAt, lastSuccessAt: now().toISOString(), lastSuccessPath: dest, lastResult: 'success', lastError: null });
        // Secondary copies (USB / second drive): a failure here never fails the backup.
        let targets: TargetCopyResult[] = [];
        try { targets = await copyToSecondaries(dest, d.folder, reason !== 'quit'); } catch { /* ignore */ }
        for (const cb of createdListeners) {
          try { void Promise.resolve(cb(dest)).catch(() => undefined); } catch { /* hook errors are not backup errors */ }
        }
        deps.sendEvent?.({ type: 'BACKUP_COMPLETE', success: true, path: dest, auto: true, reason, targets });
        return { success: true, path: dest, targets };
      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        save({ lastAttemptAt: attemptAt, lastResult: 'failed', lastError: msg });
        deps.sendEvent?.({ type: 'BACKUP_COMPLETE', success: false, error: msg, auto: true, reason });
        return { success: false, error: msg };
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  // ---- Hot-plug polling -----------------------------------------------------

  function newestBackupPath(primaryFolder: string): string | null {
    const s = load();
    if (s.lastSuccessPath && existsSync(s.lastSuccessPath)) return s.lastSuccessPath;
    const newest = listBackups(primaryFolder).find(b => b.kind === 'auto');
    return newest ? newest.path : null;
  }

  function sigOf(drives: DriveInfo[] | null): string {
    return drives ? drives.map(d => `${d.id}|${d.label}|${d.sizeBytes}`).join(',') : 'null';
  }

  async function pollDrives(): Promise<void> {
    if (!lister || polling || inFlight) return;
    polling = true;
    try {
      const drives = await lister.list(true);
      if (!drives) return; // unknown: keep what we had
      const changed = sigOf(drives) !== sigOf(lastDrives);
      lastDrives = drives;
      const d = getDestination();
      const removable = drives.filter(x => x.kind === 'removable');

      // 1. Marked USB without the newest backup: copy it, no dialog.
      const newest = newestBackupPath(d.folder);
      for (const t of resolveSecondaryTargets(drives, { env, primaryFolder: d.folder })) {
        if (t.kind !== 'usb') continue;
        if (!newest) break;
        const name = newest.split(/[\\/]/).pop() as string;
        const key = `${t.id}|${name}`;
        if (existsSync(join(t.folder, name)) || attempted.has(key)) continue;
        attempted.add(key);
        await copyToTarget(newest, t);
      }

      // 2. Fresh install + a USB with backups appeared: offer the restore.
      if (firstPoll) {
        // The startup restore check already covered what is plugged in at launch
        for (const r of removable) restoreOffered.add(volumeKey(r));
      } else if (deps.restore && deps.showMessageBox && isFreshInstall(deps.userDataPath)) {
        for (const r of removable) {
          const key = volumeKey(r);
          if (restoreOffered.has(key) || listBackups(backupFolderOf(r)).length === 0) continue;
          restoreOffered.add(key);
          const done = await offerFreshInstallRestore({
            userDataPath: deps.userDataPath, showMessageBox: deps.showMessageBox, restore: deps.restore,
            locations: [...driveLocations(drives, d.folder), { label: primaryLabel(d), folder: d.folder }],
          });
          if (done) return;
        }
      }
      firstPoll = false;

      // 3. Ask once per unmarked removable drive (deferred while the game clock runs).
      if (deps.showMessageBox) {
        for (const r of removable) {
          const key = volumeKey(r);
          if (askedVolumes.has(key) || readUsbMarker(r)) continue;
          if (deps.isClockRunning?.()) break; // ask later, once the clock is stopped
          askedVolumes.add(key);
          const { response } = await deps.showMessageBox({
            type: 'question',
            title: 'Backup USB',
            message: `Use USB ${driveLabel(r)} for automatic backups?`,
            detail: `A copy of every automatic backup will be saved to "${backupFolderOf(r)}" whenever this USB is plugged in. Nothing else on the USB is touched.`,
            buttons: ['Yes', 'No'], defaultId: 0, cancelId: 1,
          });
          if (response === 0) {
            try { writeUsbMarker(r); } catch (e) { console.warn('[AutoBackup] could not mark USB:', (e as Error).message); continue; }
            const t = resolveSecondaryTargets(drives, { env, primaryFolder: d.folder }).find(x => x.drive.id === r.id && x.kind === 'usb');
            if (t && newest) { attempted.add(`${t.id}|${newest.split(/[\\/]/).pop()}`); await copyToTarget(newest, t); }
            deps.sendEvent?.({ type: 'BACKUP_TARGETS_CHANGED' });
          }
        }
      }
      if (changed) deps.sendEvent?.({ type: 'BACKUP_TARGETS_CHANGED' });
    } catch (e) {
      console.warn('[AutoBackup] drive poll failed:', (e as Error).message);
    } finally {
      polling = false;
    }
  }

  function start(): void {
    if (!lister || pollTimer) return;
    void pollDrives();
    pollTimer = setInterval(() => { void pollDrives(); }, deps.pollMs ?? DRIVE_POLL_MS);
    pollTimer.unref?.();
  }

  async function getRestoreLocations(): Promise<RestoreLocation[]> {
    const d = getDestination();
    const locs: RestoreLocation[] = [{ label: primaryLabel(d), folder: d.folder }];
    if (lister) {
      let drives: DriveInfo[] | null = null;
      try { drives = await lister.list(); } catch { drives = null; }
      if (drives) { lastDrives = drives; locs.push(...driveLocations(drives, d.folder)); }
    }
    return locs;
  }

  function trigger(reason: string): void {
    if (!load().autoEnabled) return;
    const t = Date.now();
    if (!timer) firstPendingAt = t;
    if (timer) clearTimeout(timer);
    // Trailing debounce, but never postpone more than 60 s past the first trigger.
    const wait = Math.max(0, Math.min(debounceMs, firstPendingAt + 60_000 - t));
    timer = setTimeout(() => {
      timer = null;
      void runNow(reason);
    }, wait);
    timer.unref?.();
  }

  async function checkOnStartup(): Promise<AutoBackupResult | null> {
    const s = load();
    if (!s.autoEnabled) return null;
    const last = s.lastSuccessAt ? Date.parse(s.lastSuccessAt) : NaN;
    if (Number.isFinite(last) && now().getTime() - last < STARTUP_MAX_AGE_MS) return null;
    return runNow('startup');
  }

  async function runOnQuit(timeoutMs: number = QUIT_TIMEOUT_MS): Promise<AutoBackupResult> {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!load().autoEnabled) return { success: true, skipped: true };
    let t: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<AutoBackupResult>(resolve => {
      t = setTimeout(() => resolve({ success: false, error: 'timeout' }), timeoutMs);
    });
    try {
      return await Promise.race([runNow('quit').catch(e => ({ success: false, error: (e as Error).message })), timeout]);
    } finally {
      if (t) clearTimeout(t);
    }
  }

  return {
    getStatus, getDestination, runNow, trigger, checkOnStartup, runOnQuit, start, pollDrives, getRestoreLocations,
    addBackupCreatedListener: (cb) => { createdListeners.push(cb); },
    setAutoEnabled: (enabled) => { save({ autoEnabled: !!enabled }); },
    setFolderOverride: (folder) => { save({ folderOverride: folder && folder.trim() ? folder.trim() : null }); },
    dispose: () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    },
  };
}
