import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, readdirSync, utimesSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createAutoBackupManager, offerFreshInstallRestore, autoBackupFileName, listBackupsAcross } from '../autoBackup';
import { createBackupService } from '../backupService';
import {
  createDriveLister, parseDriveJson, resolveSecondaryTargets, readUsbMarker, writeUsbMarker, backupFolderOf,
  type DriveInfo, type DriveLister,
} from '../usbBackup';

let root: string;
let ud: string;
let docs: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'usbbak-'));
  ud = join(root, 'userData'); mkdirSync(ud, { recursive: true });
  docs = join(root, 'Docs'); mkdirSync(docs, { recursive: true });
});
afterEach(async () => {
  await new Promise(r => setTimeout(r, 50));
  try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
});

/** A fake drive whose "root" is a temp dir. */
function drive(id: string, kind: 'removable' | 'fixed', label = '', free = 10 * 1024 ** 3): DriveInfo {
  const r = join(root, 'drive_' + id.replace(':', ''));
  mkdirSync(r, { recursive: true });
  return { id, root: r, kind, label, freeBytes: free, sizeBytes: 32 * 1024 ** 3 };
}
function fakeLister(get: () => DriveInfo[] | null): DriveLister {
  return { list: async () => get() };
}
const ENV = { SystemDrive: 'C:' } as NodeJS.ProcessEnv;
const SYS = (): DriveInfo => drive('C:', 'fixed', 'OS');

function stubBackup(): (dest: string) => Promise<void> {
  return async (dest) => { writeFileSync(dest, 'zipdata'); };
}
let clock = 0;
function mgr(over: Partial<Parameters<typeof createAutoBackupManager>[0]>) {
  return createAutoBackupManager({
    userDataPath: ud, createBackup: stubBackup(), getDocumentsPath: () => docs, env: ENV,
    getSignedInOneDriveFolders: () => [],
    // each backup gets a distinct second
    now: () => new Date(2026, 0, 1, 12, 0, clock++ % 60),
    ...over,
  });
}

describe('drive discovery', () => {
  it('parses single-object and array JSON, skipping network and no-media drives', () => {
    const one = parseDriveJson('{"DeviceID":"E:","DriveType":2,"VolumeName":"STICK","FreeSpace":100,"Size":1000}');
    expect(one).toMatchObject([{ id: 'E:', kind: 'removable', label: 'STICK', freeBytes: 100, sizeBytes: 1000 }]);
    const many = parseDriveJson(JSON.stringify([
      { DeviceID: 'C:', DriveType: 3, VolumeName: null, FreeSpace: 5, Size: 10 },
      { DeviceID: 'Z:', DriveType: 4, VolumeName: 'net', FreeSpace: 5, Size: 10 },
      { DeviceID: 'F:', DriveType: 2, VolumeName: null, FreeSpace: null, Size: null },
      { DeviceID: 'D:', DriveType: 3, VolumeName: 'DATA', FreeSpace: 5, Size: 10 },
    ]));
    expect(many.map(d => d.id)).toEqual(['C:', 'D:']);
  });
  it('is a no-op (null) off Windows and on query failure, and caches', async () => {
    const exec = vi.fn(async () => '[]');
    expect(await createDriveLister({ platform: 'linux', exec }).list()).toBeNull();
    expect(exec).not.toHaveBeenCalled();
    expect(await createDriveLister({ platform: 'win32', exec: async () => { throw new Error('boom'); } }).list()).toBeNull();
    let t = 0;
    const l = createDriveLister({ platform: 'win32', exec, now: () => t, cacheMs: 15_000 });
    await l.list(); await l.list(); expect(exec).toHaveBeenCalledTimes(1);
    t = 16_000; await l.list(); expect(exec).toHaveBeenCalledTimes(2);
    await l.list(true); expect(exec).toHaveBeenCalledTimes(3);
  });
});

describe('marker + targets', () => {
  it('only a removable drive with the marker file is a backup USB; first non-system fixed drive is a target', () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK'); const d = drive('D:', 'fixed', 'DATA'); const f = drive('F:', 'fixed');
    expect(readUsbMarker(usb)).toBeNull();
    expect(resolveSecondaryTargets([c, usb, d, f], { env: ENV }).map(t => t.id)).toEqual(['fixed']);
    const m = writeUsbMarker(usb);
    expect(readUsbMarker(usb)?.id).toBe(m.id);
    const ts = resolveSecondaryTargets([c, usb, d, f], { env: ENV });
    expect(ts.map(t => t.kind)).toEqual(['usb', 'fixed']);
    expect(ts[1].drive.id).toBe('D:');
    expect(ts[0].label).toContain('STICK');
  });
});

describe('copy to targets', () => {
  it('copies to marked USB and D:, prunes each target to the keep count, records results', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK'); const d = drive('D:', 'fixed');
    writeUsbMarker(usb);
    const m = mgr({ listDrives: fakeLister(() => [c, usb, d]), keep: 2 });
    const names: string[] = [];
    for (let i = 0; i < 4; i++) { const r = await m.runNow('t'); expect(r.success).toBe(true); names.push(r.path!.split(/[\\/]/).pop()!); }
    for (const dr of [usb, d]) {
      const files = readdirSync(backupFolderOf(dr)).filter(n => n.endsWith('.zip')).sort();
      expect(files).toEqual(names.slice(-2));
    }
    expect(readdirSync(join(docs, 'Scoreboard Backups')).filter(n => n.endsWith('.zip'))).toHaveLength(2);
    const st = m.getStatus();
    expect(st.usbBackupConnected).toBe(true);
    expect(st.targets!.map(t => [t.kind, t.lastResult])).toEqual([['primary', 'success'], ['usb', 'success'], ['fixed', 'success']]);
    expect(st.allBackups!.some(b => b.location?.startsWith('USB'))).toBe(true);
  });
  it('a failing secondary copy does not fail the backup', async () => {
    const c = SYS(); const d = drive('D:', 'fixed');
    writeFileSync(backupFolderOf(d), 'i am a file, not a folder'); // mkdir will fail
    const m = mgr({ listDrives: fakeLister(() => [c, d]) });
    const r = await m.runNow('t');
    expect(r.success).toBe(true);
    expect(r.targets![0]).toMatchObject({ id: 'fixed', ok: false });
    const st = m.getStatus();
    expect(st.lastResult).toBe('success');
    expect(st.targets!.find(t => t.kind === 'fixed')).toMatchObject({ lastResult: 'failed' });
  });
  it('skips a target without enough free space', async () => {
    const c = SYS(); const d = drive('D:', 'fixed', '', 10);
    const r = await mgr({ listDrives: fakeLister(() => [c, d]) }).runNow('t');
    expect(r.success).toBe(true);
    expect(r.targets![0]).toMatchObject({ ok: false, error: 'Not enough free space' });
  });
  it('calls the phase-2 onBackupCreated hook with the primary zip', async () => {
    const cb = vi.fn();
    const r = await mgr({ onBackupCreated: [cb] }).runNow('t');
    expect(cb).toHaveBeenCalledWith(r.path);
  });
  it('without a lister (or when the drive list fails) nothing extra happens', async () => {
    const r1 = await mgr({}).runNow('t');
    expect(r1).toMatchObject({ success: true, targets: [] });
    const r2 = await mgr({ listDrives: fakeLister(() => null) }).runNow('t');
    expect(r2).toMatchObject({ success: true, targets: [] });
    const st = mgr({ listDrives: fakeLister(() => null) }).getStatus();
    expect(st.drivesSupported).toBe(false);
  });
});

describe('asking about unmarked USB drives', () => {
  it('asks once per drive, Yes writes the marker and copies the newest backup', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK');
    const ask = vi.fn(async () => ({ response: 0 }));
    const m = mgr({ listDrives: fakeLister(() => [c, usb]), showMessageBox: ask });
    const first = await m.runNow('t'); // primary backup exists
    await m.pollDrives(); // first poll
    expect(ask).toHaveBeenCalledTimes(1);
    expect((ask.mock.calls[0] as any)[0].message).toBe('Use USB STICK (E:) for automatic backups?');
    expect(readUsbMarker(usb)).not.toBeNull();
    expect(existsSync(join(backupFolderOf(usb), first.path!.split(/[\\/]/).pop()!))).toBe(true);
    await m.pollDrives(); expect(ask).toHaveBeenCalledTimes(1);
  });
  it('No is remembered for the session (no marker, no repeat prompt)', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK');
    const ask = vi.fn(async () => ({ response: 1 }));
    const m = mgr({ listDrives: fakeLister(() => [c, usb]), showMessageBox: ask });
    await m.pollDrives(); await m.pollDrives(); await m.pollDrives();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(readUsbMarker(usb)).toBeNull();
  });
  it('defers the question while the game clock runs, then asks', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK');
    let running = true;
    const ask = vi.fn(async () => ({ response: 1 }));
    const m = mgr({ listDrives: fakeLister(() => [c, usb]), showMessageBox: ask, isClockRunning: () => running });
    await m.pollDrives(); await m.pollDrives();
    expect(ask).not.toHaveBeenCalled();
    running = false;
    await m.pollDrives();
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('does not ask when the list is unknown (non-Windows / query failure)', async () => {
    const ask = vi.fn(async () => ({ response: 0 }));
    await mgr({ listDrives: fakeLister(() => null), showMessageBox: ask }).pollDrives();
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('hot-plug', () => {
  it('copies the newest backup to a marked USB that appears later, without a dialog', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK'); writeUsbMarker(usb);
    let drives: DriveInfo[] = [c];
    const ask = vi.fn(async () => ({ response: 0 }));
    const m = mgr({ listDrives: fakeLister(() => drives), showMessageBox: ask });
    const r1 = await m.runNow('t');
    const r2 = await m.runNow('t');
    await m.pollDrives();
    expect(existsSync(backupFolderOf(usb)) ? readdirSync(backupFolderOf(usb)).filter(n => n.endsWith('.zip')) : []).toEqual([]);
    drives = [c, usb];
    await m.pollDrives();
    const got = readdirSync(backupFolderOf(usb)).filter(n => n.endsWith('.zip'));
    expect(got).toEqual([r2.path!.split(/[\\/]/).pop()]);
    expect(got).not.toContain(r1.path!.split(/[\\/]/).pop());
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('restore search across locations', () => {
  async function makeZip(folder: string, date: Date, ligaId: string): Promise<string> {
    mkdirSync(folder, { recursive: true });
    const src = mkdtempSync(join(root, 'src-'));
    mkdirSync(join(src, 'ligas'), { recursive: true });
    writeFileSync(join(src, 'ligas', ligaId + '.json'), '{}');
    const zip = join(folder, autoBackupFileName(date));
    await createBackupService({ userDataPath: src, appVersion: 't' }).createBackup(zip);
    utimesSync(zip, date, date);
    return zip;
  }

  it('picks the newest across primary, D: and USB and names where it was found', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK'); const d = drive('D:', 'fixed');
    const primary = join(docs, 'Scoreboard Backups');
    await makeZip(primary, new Date(2026, 0, 1), 'a');
    await makeZip(backupFolderOf(d), new Date(2026, 0, 2), 'b');
    const newest = await makeZip(backupFolderOf(usb), new Date(2026, 0, 3), 'c'); // not even marked
    const m = mgr({ listDrives: fakeLister(() => [c, usb, d]) });
    const locations = await m.getRestoreLocations();
    expect(locations.map(l => l.label)).toEqual(['This PC (Documents)', 'Drive D:', 'USB STICK (E:)']);
    expect(listBackupsAcross(locations)[0].path).toBe(newest);

    const ask = vi.fn(async () => ({ response: 0 }));
    const restore = vi.fn(async () => ({ restored: true }));
    expect(await offerFreshInstallRestore({ userDataPath: ud, locations, showMessageBox: ask, restore })).toBe(true);
    expect(restore).toHaveBeenCalledWith(newest);
    expect((ask.mock.calls[0] as any)[0].message).toMatch(/^Found a backup on USB STICK \(E:\) from /);
  });

  it('offers the restore when a USB with backups is inserted later on a still-fresh install', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK');
    await makeZip(backupFolderOf(usb), new Date(2026, 0, 3), 'c');
    let drives: DriveInfo[] = [c];
    const ask = vi.fn(async () => ({ response: 0 }));
    const restore = vi.fn(async () => ({ restored: true }));
    const m = mgr({ listDrives: fakeLister(() => drives), showMessageBox: ask, restore });
    await m.pollDrives(); // startup poll: nothing plugged in
    drives = [c, usb];
    await m.pollDrives();
    expect(restore).toHaveBeenCalledTimes(1);
    expect((ask.mock.calls[0] as any)[0].title).toBe('Backup found');
  });

  it('a drive already present at startup is not re-offered by the poller', async () => {
    const c = SYS(); const usb = drive('E:', 'removable', 'STICK');
    await makeZip(backupFolderOf(usb), new Date(2026, 0, 3), 'c');
    const ask = vi.fn(async () => ({ response: 1 }));
    const restore = vi.fn(async () => ({ restored: true }));
    const m = mgr({ listDrives: fakeLister(() => [c, usb]), showMessageBox: ask, restore });
    await m.pollDrives(); await m.pollDrives();
    expect(restore).not.toHaveBeenCalled();
    // only the "use this USB?" question was asked
    expect(ask.mock.calls.every((a: any) => a[0].title === 'Backup USB')).toBe(true);
  });
});
