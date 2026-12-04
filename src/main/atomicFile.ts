/**
 * Atomic JSON/text file writes with a single rolling .bak of the previous good file.
 * No electron imports so it is unit-testable and usable from any main-process module.
 */
import { writeFileSync, renameSync, copyFileSync, existsSync, unlinkSync, readFileSync } from 'fs';

function renameWithRetry(from: string, to: string): void {
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (e) {
      lastErr = e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
      // Windows can briefly lock the target (AV / indexer): drop it and retry.
      try { if (existsSync(to)) unlinkSync(to); } catch { /* ignore */ }
    }
  }
  throw lastErr;
}

/** Write `data` to `path` via path.tmp + rename; previous file is kept as path.bak. */
export function atomicWriteFileSync(path: string, data: string | Buffer, keepBackup = true): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, data);
  if (keepBackup && existsSync(path)) {
    try { copyFileSync(path, `${path}.bak`); } catch { /* best effort */ }
  }
  try {
    renameWithRetry(tmp, path);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
}

/** Read+parse `path`; if missing/corrupt/invalid, fall back to path.bak. */
export function readJsonWithBackup<T>(path: string, validate: (v: any) => boolean): T | null {
  for (const p of [path, `${path}.bak`]) {
    if (!existsSync(p)) continue;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf-8'));
      if (validate(parsed)) return parsed as T;
    } catch { /* try next */ }
  }
  return null;
}
