/**
 * Drive discovery + backup-USB helpers (Windows only; everything is a no-op elsewhere).
 *
 * - listDrives: logical drives via PowerShell/CIM (async, cached, never throws).
 * - A removable drive becomes the "backup USB" once it holds
 *   `LigaControl Backups\.ligacontrol-backup.json`.
 * - Secondary targets: every marked USB + the first non-system fixed drive.
 *
 * No electron imports; the lister and fs are injectable for tests.
 */
import { join, resolve as resolvePath, sep } from 'path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'fs';
import { randomUUID } from 'crypto';

export const SECONDARY_FOLDER_NAME = 'LigaControl Backups';
export const USB_MARKER_NAME = '.ligacontrol-backup.json';
export const DRIVE_CACHE_MS = 15_000;
export const DRIVE_POLL_MS = 15_000;

export type DriveKind = 'removable' | 'fixed';

export interface DriveInfo {
  /** e.g. 'E:' */
  id: string;
  /** Root path, e.g. 'E:\\' (tests point this at temp dirs) */
  root: string;
  kind: DriveKind;
  label: string;
  freeBytes: number;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export const DRIVE_QUERY_COMMAND =
  'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,DriveType,VolumeName,FreeSpace,Size | ConvertTo-Json -Compress';

/** Parse the ConvertTo-Json output (object for one drive, array for several). Skips network/CD and no-media drives. */
export function parseDriveJson(stdout: string): DriveInfo[] {
  const text = stdout.trim();
  if (!text) return [];
  const raw = JSON.parse(text) as unknown;
  const rows = Array.isArray(raw) ? raw : [raw];
  const out: DriveInfo[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const id = typeof r?.DeviceID === 'string' ? r.DeviceID : '';
    const type = Number(r?.DriveType);
    if (!/^[A-Za-z]:$/.test(id) || (type !== 2 && type !== 3)) continue;
    const size = Number(r.Size);
    if (!Number.isFinite(size) || size <= 0) continue; // empty card reader
    const free = Number(r.FreeSpace);
    out.push({
      id: id.toUpperCase(), root: id.toUpperCase() + '\\', kind: type === 2 ? 'removable' : 'fixed',
      label: typeof r.VolumeName === 'string' ? r.VolumeName : '',
      freeBytes: Number.isFinite(free) ? free : 0, sizeBytes: size,
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function defaultExec(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { execFile } = require('child_process') as typeof import('child_process');
  return new Promise((resolve, reject) => {
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', DRIVE_QUERY_COMMAND],
      { timeout: 5000, windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

export interface DriveLister {
  /** null = unknown (not Windows, or the query failed) */
  list(force?: boolean): Promise<DriveInfo[] | null>;
}

export function createDriveLister(opts: {
  platform?: NodeJS.Platform;
  exec?: () => Promise<string>;
  cacheMs?: number;
  now?: () => number;
} = {}): DriveLister {
  const platform = opts.platform ?? process.platform;
  const exec = opts.exec ?? defaultExec;
  const cacheMs = opts.cacheMs ?? DRIVE_CACHE_MS;
  const now = opts.now ?? Date.now;
  let cache: { at: number; value: DriveInfo[] | null } | null = null;
  let pending: Promise<DriveInfo[] | null> | null = null;
  return {
    list(force = false) {
      if (platform !== 'win32') return Promise.resolve(null);
      if (!force && cache && now() - cache.at < cacheMs) return Promise.resolve(cache.value);
      if (pending) return pending;
      pending = (async () => {
        let value: DriveInfo[] | null;
        try { value = parseDriveJson(await exec()); } catch { value = null; }
        cache = { at: now(), value };
        return value;
      })().finally(() => { pending = null; });
      return pending;
    },
  };
}

export function systemDriveId(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SystemDrive || 'C:').toUpperCase();
}

/** Stable-ish identity for "don't ask again" (drive letter + volume name + size). */
export function volumeKey(d: DriveInfo): string {
  return `${d.id}|${d.label}|${d.sizeBytes}`;
}

export function driveLabel(d: DriveInfo): string {
  return d.label ? `${d.label} (${d.id})` : d.id;
}

// ---------------------------------------------------------------------------
// Marker
// ---------------------------------------------------------------------------

export function backupFolderOf(d: DriveInfo): string {
  return join(d.root, SECONDARY_FOLDER_NAME);
}

export interface UsbMarker { id: string; label: string; createdAt?: string }

export function readUsbMarker(d: DriveInfo): UsbMarker | null {
  try {
    const m = JSON.parse(readFileSync(join(backupFolderOf(d), USB_MARKER_NAME), 'utf8'));
    if (m && typeof m.id === 'string' && m.id) return { id: m.id, label: typeof m.label === 'string' ? m.label : '', createdAt: m.createdAt };
  } catch { /* no marker */ }
  return null;
}

export function writeUsbMarker(d: DriveInfo): UsbMarker {
  const marker: UsbMarker = { id: randomUUID(), label: d.label || `USB ${d.id}`, createdAt: new Date().toISOString() };
  mkdirSync(backupFolderOf(d), { recursive: true });
  writeFileSync(join(backupFolderOf(d), USB_MARKER_NAME), JSON.stringify(marker, null, 2));
  return marker;
}

// ---------------------------------------------------------------------------
// Targets + copy
// ---------------------------------------------------------------------------

export interface SecondaryTarget {
  /** 'usb:<markerId>' or 'fixed' */
  id: string;
  kind: 'usb' | 'fixed';
  label: string;
  folder: string;
  drive: DriveInfo;
}

function isInside(child: string, parent: string): boolean {
  return (resolvePath(child).toLowerCase() + sep).startsWith(resolvePath(parent).toLowerCase() + sep);
}

/** The first non-system fixed drive (D:, E:, ...) or null. */
export function pickFixedDrive(drives: DriveInfo[], env: NodeJS.ProcessEnv = process.env): DriveInfo | null {
  const sys = systemDriveId(env);
  return drives.find(d => d.kind === 'fixed' && d.id !== sys) ?? null;
}

export function resolveSecondaryTargets(drives: DriveInfo[], opts: { env?: NodeJS.ProcessEnv; primaryFolder?: string } = {}): SecondaryTarget[] {
  const out: SecondaryTarget[] = [];
  for (const d of drives) {
    if (d.kind !== 'removable') continue;
    const m = readUsbMarker(d);
    if (m) out.push({ id: `usb:${m.id}`, kind: 'usb', label: `USB ${driveLabel({ ...d, label: m.label || d.label })}`, folder: backupFolderOf(d), drive: d });
  }
  const fx = pickFixedDrive(drives, opts.env);
  // A second copy on the same drive as the primary folder is no protection.
  if (fx && !(opts.primaryFolder && isInside(opts.primaryFolder, fx.root))) {
    out.push({ id: 'fixed', kind: 'fixed', label: `Drive ${fx.id}`, folder: backupFolderOf(fx), drive: fx });
  }
  return out;
}

/** Copy a zip into `folder` via .tmp + rename (keeps the source mtime so "newest" ordering holds). */
export function copyBackupInto(zipPath: string, folder: string, requiredFreeBytes?: { free: number }): string {
  const size = statSync(zipPath).size;
  if (requiredFreeBytes && requiredFreeBytes.free < size * 1.1 + 10 * 1024 * 1024) {
    throw new Error('Not enough free space');
  }
  mkdirSync(folder, { recursive: true });
  const name = zipPath.split(/[\\/]/).pop() as string;
  const dest = join(folder, name);
  const tmp = dest + '.tmp';
  try {
    copyFileSync(zipPath, tmp);
    renameSync(tmp, dest);
    const st = statSync(zipPath);
    try { utimesSync(dest, st.atime, st.mtime); } catch { /* cosmetic */ }
  } catch (e) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
  return dest;
}
