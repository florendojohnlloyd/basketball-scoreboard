/**
 * Security / durability hardening tests:
 * remote command allowlist, AUTH_SETUP lockout, atomic writes + .bak fallback,
 * autosave throttle, restore zip-slip.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { randomUUID } from 'crypto';
import WebSocket from 'ws';

const userData = vi.hoisted(() => ({ dir: '' }));
const capturedHandlers = vi.hoisted(() => ({} as Record<string, (...a: any[]) => any>));

vi.mock('electron', () => ({
  ipcMain: {
    on: (c: string, h: (...a: any[]) => any) => { capturedHandlers[c] = h; },
    handle: (c: string, h: (...a: any[]) => any) => { capturedHandlers[c] = h; },
    removeHandler: () => {}, removeListener: () => {}, removeAllListeners: () => {},
  },
  dialog: {},
  shell: { openExternal: vi.fn() },
  app: { getPath: () => userData.dir, getAppPath: () => process.cwd(), isPackaged: false },
}));

import { atomicWriteFileSync, readJsonWithBackup } from '../atomicFile';
import { createAutosaveStore } from '../autosaveStore';
import { createLigaStore } from '../ligaStore';
import { createBackupService } from '../backupService';
import { createRemoteStatsServer, REMOTE_STATS_ALLOWED_COMMANDS, pinsMatch } from '../remoteStatsServer';

/** Minimal STORED-only zip writer (keeps '../' names intact). */
function buildStoredZip(entries: Array<[string, string]>): Buffer {
  const { crc32 } = require('zlib');
  const locals: Buffer[] = []; const centrals: Buffer[] = []; let offset = 0;
  for (const [name, content] of entries) {
    const nb = Buffer.from(name); const data = Buffer.from(content); const crc = crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nb, data); centrals.push(ch, nb);
    offset += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

let root: string;
beforeEach(() => {
  root = join(tmpdir(), `sec-${randomUUID()}`);
  userData.dir = join(root, 'userData');
  mkdirSync(userData.dir, { recursive: true });
});
afterEach(() => {
  vi.useRealTimers();
  try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('remote command allowlist', () => {
  it('contains the stat pad commands and not destructive ones', () => {
    expect(REMOTE_STATS_ALLOWED_COMMANDS.has('ADD_PLAYER_POINTS')).toBe(true);
    for (const bad of ['RESET_GAME', 'NEW_GAME', 'SET_TEAM_CONFIG', 'LOAD_PRESET']) {
      expect(REMOTE_STATS_ALLOWED_COMMANDS.has(bad)).toBe(false);
    }
  });

  it('pinsMatch is exact', () => {
    expect(pinsMatch('123456', '123456')).toBe(true);
    expect(pinsMatch('123457', '123456')).toBe(false);
    expect(pinsMatch(123456, '123456')).toBe(false);
  });

  it('remoteStatsServer drops RESET_GAME but forwards allowed commands', async () => {
    const rendererDir = join(root, 'renderer');
    mkdirSync(join(rendererDir, 'statsControl'), { recursive: true });
    writeFileSync(join(rendererDir, 'statsControl', 'index.html'), '<html><head></head></html>');
    const server = createRemoteStatsServer({ rendererDir, pin: '123456', localIPv4Resolver: () => '127.0.0.1' });
    const onCommand = vi.fn();
    server.onCommand(onCommand);
    const port = 24500 + Math.floor(Math.random() * 400);
    await server.start(port);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((r) => ws.on('open', () => r()));
    const authOk = new Promise<void>((r) => ws.on('message', (d) => { if (JSON.parse(String(d)).type === 'auth-ok') r(); }));
    ws.send(JSON.stringify({ type: 'auth', pin: '123456' }));
    await authOk;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    ws.send(JSON.stringify({ type: 'command', command: { type: 'RESET_GAME' } }));
    const ok = { type: 'ADD_PLAYER_FOUL', team: 'home', playerId: 'p1' };
    ws.send(JSON.stringify({ type: 'command', command: ok }));
    await vi.waitFor(() => expect(onCommand).toHaveBeenCalledWith(ok));
    expect(onCommand).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    ws.close();
    await server.stop();
  });
});

describe('ipcRouter hardening', () => {
  async function buildRouter(users: unknown[]) {
    const { createIpcRouter, REMOTE_STATS_SENDER_ID } = await import('../ipcRouter');
    const { createGameStore } = await import('../gameStore');
    const { SCOREBOARD_COMMAND, SCOREBOARD_QUERY } = await import('../../shared/types');
    const gameStore = createGameStore();
    const dispatch = vi.spyOn(gameStore, 'dispatch');
    const roleStore = {
      listUsers: () => users,
      createUser: vi.fn(async (username: string, _p: string, role: string) => {
        await new Promise((r) => setTimeout(r, 5));
        users.push({ id: username, username, role });
        return { id: username, username, role };
      }),
    } as any;
    let remoteCmd: ((c: any) => void) | undefined;
    const remoteStatsServer = {
      onCommand: (h: any) => { remoteCmd = h; }, onQuery: () => {}, broadcastEvent: () => {}, isRunning: () => false,
    } as any;
    const wm = {
      getControlPanelWindow: () => null, getScoreboardWindow: () => null,
      getStatsControlWindow: () => null, getShotClockWindow: () => null,
      onDisplayAdded: () => {}, onDisplayRemoved: () => {},
    } as any;
    createIpcRouter(
      gameStore, {} as any, wm, {} as any, {} as any,
      { schedule: () => {}, read: () => null, clear: () => {} } as any,
      undefined, undefined, roleStore, undefined, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, remoteStatsServer,
    );
    return { dispatch, roleStore, remoteCmd: remoteCmd!, query: capturedHandlers[SCOREBOARD_QUERY], REMOTE_STATS_SENDER_ID, SCOREBOARD_COMMAND };
  }

  it('rejects RESET_GAME from the remote sender at the router layer', async () => {
    const { dispatch, remoteCmd } = await buildRouter([]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    remoteCmd({ type: 'RESET_GAME' });
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'RESET_GAME' }));
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('AUTH_SETUP is refused when users already exist', async () => {
    const { query, roleStore } = await buildRouter([{ id: 'a', username: 'a', role: 'Admin' }]);
    const res = await query({ sender: { id: 1, send: () => {} } }, { type: 'AUTH_SETUP', username: 'evil', password: 'pw123456' });
    expect(res.success).toBe(false);
    expect(roleStore.createUser).not.toHaveBeenCalled();
  });

  it('concurrent AUTH_SETUP calls create only one admin', async () => {
    const { query, roleStore } = await buildRouter([]);
    const ev = { sender: { id: 1, send: () => {} } };
    const [a, b] = await Promise.all([
      query(ev, { type: 'AUTH_SETUP', username: 'one', password: 'pw123456' }),
      query(ev, { type: 'AUTH_SETUP', username: 'two', password: 'pw123456' }),
    ]);
    expect([a.success, b.success].sort(), JSON.stringify([a, b])).toEqual([false, true]);
    expect(roleStore.createUser).toHaveBeenCalledTimes(1);
  });
});

describe('atomic writes', () => {
  it('writes via tmp, keeps .bak, and falls back to it when main is corrupt', () => {
    const p = join(root, 'f.json');
    atomicWriteFileSync(p, JSON.stringify({ v: 1 }));
    atomicWriteFileSync(p, JSON.stringify({ v: 2 }));
    expect(existsSync(`${p}.tmp`)).toBe(false);
    expect(JSON.parse(readFileSync(`${p}.bak`, 'utf-8'))).toEqual({ v: 1 });
    writeFileSync(p, '{ truncated');
    expect(readJsonWithBackup<{ v: number }>(p, () => true)).toEqual({ v: 1 });
  });

  it('autosave read falls back to .bak when main file is corrupt', () => {
    const store = createAutosaveStore();
    const mk = (n: number) => ({ gamePhase: 'in-game', home: { n }, away: {} }) as any;
    store.flush(mk(1));
    store.flush(mk(2));
    writeFileSync(join(userData.dir, 'data', 'autosave_current.json'), 'garbage');
    expect((store.read() as any).home.n).toBe(1);
  });

  it('readLigaFile falls back to .bak (via loadLiga)', () => {
    const store = createLigaStore();
    const liga = store.createLiga('L', 2026);
    store.createLiga('unused', 2026); // keep store non-trivial
    const file = join(userData.dir, 'ligas', `${liga.id}.json`);
    const dir = existsSync(file) ? file : null;
    expect(dir).not.toBeNull();
    // second write of the same liga produces a .bak of the first
    store.addTeam(liga.id, { name: 'Team A', players: [] } as any);
    expect(existsSync(`${file}.bak`)).toBe(true);
    writeFileSync(file, '{ corrupt');
    expect(store.loadLiga(liga.id).name).toBe('L');
  });
});

describe('autosave throttle', () => {
  it('writes at most once per interval and always the latest state', () => {
    vi.useFakeTimers();
    const store = createAutosaveStore();
    const mk = (n: number) => ({ gamePhase: 'in-game', home: { n }, away: {} }) as any;
    store.schedule(mk(1));
    vi.advanceTimersByTime(5000);
    store.schedule(mk(2));
    vi.advanceTimersByTime(4000);
    store.schedule(mk(3));
    expect(store.read()).toBeNull(); // continuous activity: debounce would never have written, throttle writes at 10 s
    vi.advanceTimersByTime(1100);
    expect((store.read() as any).home.n).toBe(3);
    store.dispose();
  });
});

describe('restore zip-slip', () => {
  it('rejects an archive with an entry escaping userData', async () => {
    const zipPath = join(root, 'evil.zip');
    writeFileSync(zipPath, buildStoredZip([
      ['manifest.json', JSON.stringify({ version: 1, appVersion: '1', createdAt: new Date().toISOString(), files: ['users.json'] })],
      ['users.json', 'x'],
      ['../escaped.txt', 'pwned'], // archiver sanitises names, so the zip is hand-built
    ]));
    const svc = createBackupService({
      userDataPath: userData.dir, appVersion: '1',
      getControlPanelWindow: () => ({ isDestroyed: () => false, webContents: { send: vi.fn() } } as any),
      dialog: { showMessageBox: vi.fn().mockResolvedValue({ response: 1 }) } as any,
      app: { relaunch: vi.fn(), exit: vi.fn() } as any,
    });
    const res = await svc.restoreFromArchive(zipPath);
    expect(res.restored).toBe(false);
    expect(String((res as any).error)).toMatch(/unsafe path/);
    expect(existsSync(join(root, 'escaped.txt'))).toBe(false);
  });
});
