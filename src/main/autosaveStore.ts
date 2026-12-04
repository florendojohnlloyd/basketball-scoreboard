/**
 * AutosaveStore — throttled crash-recovery autosave.
 *
 * Writes full GameState to {userData}/data/autosave_current.json
 * every 10 seconds while a game is active.
 * On launch, main checks for existing autosave and prompts user.
 */

import { app } from 'electron';
import { join } from 'path';
import { unlinkSync, existsSync, mkdirSync } from 'fs';
import { atomicWriteFileSync, readJsonWithBackup } from './atomicFile';
import type { GameState } from '../shared/types';

const THROTTLE_MS = 10_000; // write at most every 10 s (always the latest state)

export interface AutosaveStore {
  /** Schedule a save. Throttled — at most one write per THROTTLE_MS, always of the latest state. */
  schedule(state: GameState): void;
  /** Save immediately (e.g. on app close). */
  flush(state: GameState): void;
  /** Read the saved state. Returns null if none exists or is corrupt. */
  read(): GameState | null;
  /** Clear the autosave file (call on intentional game reset/new game). */
  clear(): void;
  dispose(): void;
}

function dataDir(): string {
  const dir = join(app.getPath('userData'), 'data');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function savePath(): string {
  return join(dataDir(), 'autosave_current.json');
}

export function createAutosaveStore(): AutosaveStore {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest: GameState | null = null;

  function writeNow(state: GameState): void {
    try {
      atomicWriteFileSync(savePath(), JSON.stringify(state));
    } catch (e) {
      console.error('[AutosaveStore] Failed to write autosave:', e);
    }
  }

  return {
    schedule(state: GameState): void {
      if (state.gamePhase !== 'in-game') return; // only save active games
      latest = state; // always keep the newest state; the pending timer writes it
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        const s = latest;
        latest = null;
        if (s && s.gamePhase === 'in-game') writeNow(s);
      }, THROTTLE_MS);
    },

    flush(state: GameState): void {
      if (timer) { clearTimeout(timer); timer = null; }
      latest = null;
      if (state.gamePhase === 'in-game') writeNow(state);
    },

    read(): GameState | null {
      const path = savePath();
      return readJsonWithBackup<GameState>(path, (p) => !!(p && p.gamePhase && p.home && p.away));
    },

    clear(): void {
      if (timer) { clearTimeout(timer); timer = null; }
      latest = null;
      const path = savePath();
      for (const p of [path, `${path}.bak`, `${path}.tmp`]) {
        if (existsSync(p)) {
          try { unlinkSync(p); } catch { /* ignore */ }
        }
      }
    },

    dispose(): void {
      // App quit: persist the newest pending state rather than dropping it.
      if (timer) { clearTimeout(timer); timer = null; }
      const s = latest;
      latest = null;
      if (s && s.gamePhase === 'in-game') writeNow(s);
    },
  };
}
