import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, utimesSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  detectBackupDestination, pruneAutoBackups, isFreshInstall, createAutoBackupManager, parseOneDriveAccounts,
  autoBackupFileName, listBackups, summarizeArchive, offerFreshInstallRestore,
} from '../autoBackup';
import { createBackupService, collectBackupFilesFor, applyPendingRestore } from '../backupService';

let root: string;
let ud: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'autobak-'));
  ud = join(root, 'userData');
  mkdirSync(ud, { recursive: true });
});
afterEach(async () => {
  await new Promise(r => setTimeout(r, 50));
  try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
});

function w(rel: string, content = 'x'): void {
  const p = join(ud, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, content);
}

describe('detectBackupDestination', () => {
  it('uses OneDrive env vars in order and flags cloud', () => {
    const od = join(root, 'OneDrive'); mkdirSync(od);
    const d = detectBackupDestination({ env: { OneDriveCommercial: od }, documentsPath: join(root, 'Docs') });
    expect(d).toEqual({ folder: join(od, 'Scoreboard Backups'), isCloud: true, source: 'onedrive' });
    const consumer = join(root, 'OD2'); mkdirSync(consumer);
    expect(detectBackupDestination({ env: { OneDrive: od, OneDriveConsumer: consumer }, documentsPath: root }).folder)
      .toBe(join(od, 'Scoreboard Backups'));
  });
  it('falls back to Documents and flags not off-PC', () => {
    const d = detectBackupDestination({ env: {}, documentsPath: join(root, 'Docs') });
    expect(d).toEqual({ folder: join(root, 'Docs', 'Scoreboard Backups'), isCloud: false, source: 'documents' });
  });
  it('ignores an OneDrive env var pointing to a missing folder', () => {
    const d = detectBackupDestination({ env: { OneDrive: join(root, 'nope') }, documentsPath: root });
    expect(d.isCloud).toBe(false);
  });
  it('honours override and detects cloud override', () => {
    const od = join(root, 'OneDrive'); mkdirSync(od);
    expect(detectBackupDestination({ env: { OneDrive: od }, documentsPath: root, override: join(od, 'x') }))
      .toMatchObject({ source: 'override', isCloud: true });
    expect(detectBackupDestination({ env: { OneDrive: od }, documentsPath: root, override: join(root, 'usb') }))
      .toMatchObject({ source: 'override', isCloud: false });
  });
});

describe('backup file list', () => {
  it('includes presets.json, tournaments, Local Storage; excludes caches and machine-bound files', () => {
    for (const f of ['ligas/a.json', 'gameLogs/a/g.json', 'presets.json', 'users.json', 'api-keys.json',
      'remote-monitor2.json', 'relay-bridge-key.json', 'data/autosave_current.json', 'tournaments/a/t.json',
      'Local Storage/leveldb/000003.log', 'Local Storage/leveldb/LOCK', 'audit.db',
      'Cache/x', 'Code Cache/x', 'GPUCache/x', 'blob_storage/x', 'Network/x', 'sync.db', 'social-tokens.enc', 'data/other.json']) w(f);
    const files = collectBackupFilesFor(ud);
    for (const f of ['presets.json', 'tournaments/a/t.json', 'Local Storage/leveldb/000003.log', 'api-keys.json',
      'remote-monitor2.json', 'relay-bridge-key.json', 'data/autosave_current.json', 'audit.db', 'users.json']) expect(files).toContain(f);
    expect(files.some(f => /^(Cache|Code Cache|GPUCache|blob_storage|Network)\//.test(f))).toBe(false);
    expect(files).not.toContain('sync.db');
    expect(files).not.toContain('social-tokens.enc');
    expect(files).not.toContain('Local Storage/leveldb/LOCK');
    expect(files).not.toContain('data/other.json');
  });
});

describe('pruneAutoBackups', () => {
  it('keeps the newest 14 auto backups and never touches manual ones', () => {
    const dir = join(root, 'bk'); mkdirSync(dir);
    const names: string[] = [];
    for (let i = 0; i < 20; i++) {
      const n = autoBackupFileName(new Date(2026, 0, 1, 0, 0, i));
      names.push(n); writeFileSync(join(dir, n), 'z');
    }
    writeFileSync(join(dir, 'backup_2020-01-01_00-00-00.zip'), 'm');
    writeFileSync(join(dir, 'my-manual.zip'), 'm');
    const deleted = pruneAutoBackups(dir, 14);
    expect(deleted.length).toBe(6);
    expect(deleted.sort()).toEqual(names.slice(0, 6).sort());
    const left = listBackups(dir);
    expect(left.filter(b => b.kind === 'auto').length).toBe(14);
    expect(existsSync(join(dir, 'backup_2020-01-01_00-00-00.zip'))).toBe(true);
    expect(existsSync(join(dir, 'my-manual.zip'))).toBe(true);
  });
  it('uses the documented file name format', () => {
    expect(autoBackupFileName(new Date(2026, 11, 4, 9, 5, 7))).toBe('scoreboard_auto_2026-12-04_09-05-07.zip');
  });
});

describe('isFreshInstall', () => {
  it('is true for empty / default userData', () => {
    expect(isFreshInstall(ud)).toBe(true);
    w('users.json', JSON.stringify({ users: [] }));
    mkdirSync(join(ud, 'ligas')); mkdirSync(join(ud, 'gameLogs'));
    expect(isFreshInstall(ud)).toBe(true);
  });
  it('is false once there is a liga, game log, or user', () => {
    w('ligas/a.json', '{}');
    expect(isFreshInstall(ud)).toBe(false);
  });
  it('is false with a user account', () => {
    w('users.json', JSON.stringify({ users: [{ id: '1' }] }));
    expect(isFreshInstall(ud)).toBe(false);
  });
});

describe('auto backup manager', () => {
  it('writes a timestamped zip, prunes, records status', async () => {
    const od = join(root, 'OneDrive'); mkdirSync(od);
    const createBackup = vi.fn(async (dest: string) => { writeFileSync(dest, 'zip'); });
    const m = createAutoBackupManager({ userDataPath: ud, createBackup, getDocumentsPath: () => root, env: { OneDrive: od }, getSignedInOneDriveFolders: () => null });
    const r = await m.runNow('test');
    expect(r.success).toBe(true);
    expect(r.path).toMatch(/Scoreboard Backups[\\/]scoreboard_auto_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.zip$/);
    const st = m.getStatus();
    expect(st.isCloud).toBe(true);
    expect(st.lastResult).toBe('success');
    expect(st.backups.length).toBe(1);
  });
  it('records failures', async () => {
    const m = createAutoBackupManager({ userDataPath: ud, createBackup: async () => { throw new Error('disk full'); }, getDocumentsPath: () => root, env: {} });
    const r = await m.runNow('t');
    expect(r.success).toBe(false);
    expect(m.getStatus()).toMatchObject({ lastResult: 'failed', lastError: 'disk full' });
  });
  it('startup backup only when last success is older than 24h; trigger is debounced and respects the toggle', async () => {
    vi.useFakeTimers();
    try {
      let t = new Date('2026-12-04T10:00:00');
      const createBackup = vi.fn(async (dest: string) => { writeFileSync(dest, 'z'); });
      const m = createAutoBackupManager({ userDataPath: ud, createBackup, getDocumentsPath: () => root, env: {}, now: () => t, debounceMs: 1000 });
      await m.checkOnStartup();
      expect(createBackup).toHaveBeenCalledTimes(1);
      t = new Date('2026-12-04T20:00:00');
      expect(await m.checkOnStartup()).toBeNull();
      t = new Date('2026-12-05T11:00:00');
      await m.checkOnStartup();
      expect(createBackup).toHaveBeenCalledTimes(2);
      t = new Date('2026-12-05T11:00:05');
      m.trigger('a'); m.trigger('b'); m.trigger('c');
      await vi.advanceTimersByTimeAsync(1100);
      expect(createBackup).toHaveBeenCalledTimes(3);
      m.setAutoEnabled(false);
      m.trigger('d');
      await vi.advanceTimersByTimeAsync(2000);
      expect(createBackup).toHaveBeenCalledTimes(3);
      m.dispose();
    } finally { vi.useRealTimers(); }
  });
  it('quit backup gives up after the timeout and does not hang', async () => {
    const m = createAutoBackupManager({ userDataPath: ud, createBackup: () => new Promise(() => { /* never */ }), getDocumentsPath: () => root, env: {} });
    const t0 = Date.now();
    const r = await m.runOnQuit(150);
    expect(r).toMatchObject({ success: false, error: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('round trip with the real zip code', () => {
  it('restores ligas/users/presets into an empty userData and stages Local Storage + audit.db', async () => {
    w('ligas/l1.json', JSON.stringify({ id: 'l1', name: 'Liga Uno' }));
    w('gameLogs/l1/g1.json', JSON.stringify({ id: 'g1' }));
    w('users.json', JSON.stringify({ users: [{ id: 'u1', username: 'admin' }] }));
    w('presets.json', JSON.stringify({ presets: [{ name: 'Custom' }] }));
    w('tournaments/l1/t1.json', JSON.stringify({ id: 't1' }));
    w('Local Storage/leveldb/000003.log', 'layouts');
    w('audit.db', 'sqlite');
    w('Cache/junk', 'junk');

    const svc = createBackupService({ userDataPath: ud, appVersion: 't' });
    const bkDir = join(root, 'bk'); mkdirSync(bkDir);
    const zip = join(bkDir, autoBackupFileName(new Date()));
    await svc.createBackup(zip);
    expect(existsSync(zip + '.tmp')).toBe(false);

    const sum = await summarizeArchive(zip);
    expect(sum).toMatchObject({ ligaCount: 1, gameLogCount: 1, userCount: 1 });

    const ud2 = join(root, 'fresh'); mkdirSync(ud2);
    expect(isFreshInstall(ud2)).toBe(true);
    const app = { relaunch: vi.fn(), exit: vi.fn() };
    const svc2 = createBackupService({ userDataPath: ud2, appVersion: 't', app: app as any });
    const res = await svc2.restoreFromArchive(zip, { skipConfirm: true });
    expect(res.restored).toBe(true);
    expect(app.relaunch).toHaveBeenCalled();
    expect(JSON.parse(readFileSync(join(ud2, 'ligas/l1.json'), 'utf8')).name).toBe('Liga Uno');
    expect(JSON.parse(readFileSync(join(ud2, 'users.json'), 'utf8')).users[0].username).toBe('admin');
    expect(JSON.parse(readFileSync(join(ud2, 'presets.json'), 'utf8')).presets[0].name).toBe('Custom');
    expect(existsSync(join(ud2, 'tournaments/l1/t1.json'))).toBe(true);
    expect(existsSync(join(ud2, 'Cache'))).toBe(false);
    // deferred entries are staged, not written to the live files
    expect(existsSync(join(ud2, 'audit.db'))).toBe(false);
    expect(existsSync(join(ud2, '_pending_restore', 'audit.db'))).toBe(true);
    expect(applyPendingRestore(ud2)).toBe(true);
    expect(readFileSync(join(ud2, 'audit.db'), 'utf8')).toBe('sqlite');
    expect(readFileSync(join(ud2, 'Local Storage/leveldb/000003.log'), 'utf8')).toBe('layouts');
    expect(existsSync(join(ud2, '_pending_restore'))).toBe(false);
  });

  it('offers a restore on a fresh install only, newest backup', async () => {
    w('ligas/l1.json', '{}');
    const svc = createBackupService({ userDataPath: ud, appVersion: 't' });
    const bk = join(root, 'bk'); mkdirSync(bk);
    const zip = join(bk, autoBackupFileName(new Date()));
    await svc.createBackup(zip);
    utimesSync(zip, new Date(), new Date());
    const ask = vi.fn(async () => ({ response: 0 }));
    const restore = vi.fn(async () => ({ restored: true }));
    expect(await offerFreshInstallRestore({ userDataPath: ud, folder: bk, showMessageBox: ask, restore })).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    const fresh = join(root, 'fresh2'); mkdirSync(fresh);
    expect(await offerFreshInstallRestore({ userDataPath: fresh, folder: bk, showMessageBox: ask, restore })).toBe(true);
    expect(restore).toHaveBeenCalledWith(zip);
  });
});

describe('OneDrive signed-in detection', () => {
  it('parses UserFolder values from reg query output', () => {
    const out = [
      'HKEY_CURRENT_USER\Software\Microsoft\OneDrive\Accounts\Personal',
      '    UserFolder    REG_SZ    C:\Users\a\OneDrive',
      '',
      'HKEY_CURRENT_USER\Software\Microsoft\OneDrive\Accounts\Business1',
      '    UserFolder    REG_SZ    C:\Users\a\OneDrive - Liga Inc',
      'End of search: 2 match(es) found.',
    ].join('\r\n');
    expect(parseOneDriveAccounts(out)).toEqual(['C:\Users\a\OneDrive', 'C:\Users\a\OneDrive - Liga Inc']);
  });
  it('a OneDrive folder with nobody signed in is NOT cloud, but is still used', () => {
    const od = join(root, 'OneDrive'); mkdirSync(od);
    const d = detectBackupDestination({ env: { OneDrive: od }, documentsPath: root, signedInFolders: [] });
    expect(d.isCloud).toBe(false);
    expect(d.oneDriveSignedOut).toBe(true);
    expect(d.folder).toBe(join(od, 'Scoreboard Backups'));
  });
  it('a OneDrive folder owned by a signed-in account is cloud', () => {
    const od = join(root, 'OneDrive'); mkdirSync(od);
    const d = detectBackupDestination({ env: { OneDrive: od }, documentsPath: root, signedInFolders: [od] });
    expect(d.isCloud).toBe(true);
    expect(d.oneDriveSignedOut).toBeFalsy();
  });
  it('prefers the signed-in OneDrive when several exist', () => {
    const off = join(root, 'OneDriveOld'); mkdirSync(off);
    const on = join(root, 'OneDrive - Liga'); mkdirSync(on);
    const d = detectBackupDestination({ env: { OneDrive: off, OneDriveCommercial: on }, documentsPath: root, signedInFolders: [on] });
    expect(d.folder).toBe(join(on, 'Scoreboard Backups'));
    expect(d.isCloud).toBe(true);
  });
});
