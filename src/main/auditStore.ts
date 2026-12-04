/**
 * AuditStore — append-only SQLite audit log (Requirement 31)
 *
 * Opens/creates {userData}/audit.db with an audit_log table.
 * All writes are synchronous (better-sqlite3). On INSERT failure,
 * the error is swallowed and an AUDIT_WRITE_FAILED event is emitted
 * to the Control Panel — the store never throws to callers.
 *
 * purgeOldEntries() is the YEAR-END RESET: every entry from before 1 January of the
 * current year is deleted. Before deleting, those rows are saved to
 * {userData}/audit-archive/audit-<year>.csv so nothing is lost. It runs when the app
 * starts and again (checked hourly) when the year changes while the app is open.
 */

// Conditionally import app — not available in test environments
let _appGetPath: ((name: any) => string) | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const electron = require('electron');
  _appGetPath = (name: any) => (electron.app as Electron.App).getPath(name);
} catch {
  _appGetPath = null;
}

// Lazy-load better-sqlite3 to avoid crash if native module is incompatible
let Database: any;
try {
  Database = require('better-sqlite3');
} catch {
  Database = null;
}
import { join, dirname } from 'path';
import { mkdirSync, existsSync, renameSync } from 'fs';
import type { BrowserWindow } from 'electron';
import { SCOREBOARD_EVENT } from '../shared/types';
import type { AuditEntry, AuditFilter, AuditCounts } from '../shared/types';

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface AuditStore {
  /**
   * Synchronous INSERT. On failure, emits AUDIT_WRITE_FAILED to Control Panel
   * and returns without throwing.
   */
  append(entry: AuditEntry): void;

  /** SELECT with optional filter — returns matching entries ordered by timestamp ASC. */
  query(filter: AuditFilter): AuditEntry[];

  /**
   * Row counts per action type for the date/user part of `filter` (action filters and
   * limit are ignored) — one indexed GROUP BY, so it stays fast with 100k+ rows.
   */
  countByAction(filter: AuditFilter): AuditCounts;

  /**
   * Write filtered results to a CSV file at destinationPath.
   * Headers match AuditEntry field names.
   */
  exportCsv(filter: AuditFilter, destinationPath: string): void;

  /**
   * Same file as exportCsv, but written 2000 rows at a time with a pause between batches,
   * so a 100k-row export never freezes the main process (game clock, buzzer, broadcasts).
   */
  exportCsvAsync?(filter: AuditFilter, destinationPath: string): Promise<void>;

  /**
   * Year-end reset: DELETE WHERE timestamp < 1 January of the current year
   * (rows are archived to CSV first). Called at start-up and when the year changes.
   */
  purgeOldEntries(): void;

  /** Release the database handle. */
  close(): void;
}

// ---------------------------------------------------------------------------
// CSV helper
// ---------------------------------------------------------------------------

/** 1 January 00:00 (local time) of the year that `now` falls in, as ISO — the year-end reset cutoff. */
export function yearStartIso(now: Date = new Date()): string {
  return new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0).toISOString();
}

function escapeCsvField(value: unknown): string {
  const str = value == null ? '' : String(value);
  // Fields containing commas, newlines, or quotes must be quoted
  if (str.includes(',') || str.includes('\n') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADERS: Array<keyof AuditEntry> = [
  'id', 'timestamp', 'username', 'role', 'actionType',
  'entityId', 'previousValue', 'newValue',
];

// ---------------------------------------------------------------------------
// Row ↔ AuditEntry conversion
// ---------------------------------------------------------------------------

interface AuditRow {
  id: string;
  timestamp: string;
  username: string;
  role: string;
  action_type: string;
  entity_id: string;
  previous_value: string;
  new_value: string;
}

/** Stored values longer than this are legacy full-state snapshots */
const MAX_VALUE_CHARS = 4000;

function rowToEntry(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    timestamp: row.timestamp,
    username: row.username,
    role: row.role as AuditEntry['role'],
    actionType: row.action_type,
    entityId: row.entity_id,
    previousValue: tryParse(row.previous_value),
    newValue: tryParse(row.new_value),
  };
}

function tryParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return s; }
}

/** Action types to match: a single `actionType` wins over the `actionTypes` group. */
function actionList(filter: AuditFilter): string[] | null {
  if (filter.actionType) return [filter.actionType];
  if (Array.isArray(filter.actionTypes) && filter.actionTypes.length > 0) return filter.actionTypes.map(String);
  return null;
}

/** SQL WHERE clause + params for a filter. `withActions: false` skips the action filter (chip counts). */
function buildWhere(filter: AuditFilter, withActions = true): { where: string; params: unknown[] } {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filter.fromDate) { conditions.push('timestamp >= ?'); params.push(filter.fromDate); }
  if (filter.toDate) { conditions.push('timestamp <= ?'); params.push(filter.toDate); }
  if (filter.username) { conditions.push('username = ?'); params.push(filter.username); }
  const actions = withActions ? actionList(filter) : null;
  if (actions) {
    conditions.push(`action_type IN (${actions.map(() => '?').join(', ')})`);
    params.push(...actions);
  }
  return { where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

/** One CSV line for an entry (complex values are JSON-serialised first). */
function csvLine(entry: AuditEntry): string {
  return CSV_HEADERS.map(key => {
    const value = entry[key];
    const formatted = typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
    return escapeCsvField(formatted);
  }).join(',');
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

function createInMemoryAuditStore(): AuditStore {
  let rows: AuditRow[] = [];
  return {
    append(entry: AuditEntry): void {
      rows.push({
        id: entry.id,
        timestamp: entry.timestamp,
        username: entry.username,
        role: entry.role,
        action_type: entry.actionType,
        entity_id: entry.entityId ?? '',
        previous_value: JSON.stringify(entry.previousValue ?? null),
        new_value: JSON.stringify(entry.newValue ?? null),
      });
    },
    query(filter: AuditFilter): AuditEntry[] {
      const actions = actionList(filter);
      return rows
        .filter(r => {
          if (filter.fromDate && r.timestamp < filter.fromDate) return false;
          if (filter.toDate && r.timestamp > filter.toDate) return false;
          if (filter.username && r.username !== filter.username) return false;
          if (actions && !actions.includes(r.action_type)) return false;
          return true;
        })
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
        .slice(filter.limit && filter.limit > 0 ? -Math.floor(filter.limit) : 0)
        .map(rowToEntry);
    },
    countByAction(filter: AuditFilter): AuditCounts {
      const byAction: Record<string, number> = {};
      let total = 0;
      for (const r of rows) {
        if (filter.fromDate && r.timestamp < filter.fromDate) continue;
        if (filter.toDate && r.timestamp > filter.toDate) continue;
        if (filter.username && r.username !== filter.username) continue;
        byAction[r.action_type] = (byAction[r.action_type] ?? 0) + 1;
        total++;
      }
      return { total, byAction };
    },
    exportCsv(filter: AuditFilter, destinationPath: string): void {
      const entries = this.query({ ...filter, limit: undefined });
      const lines: string[] = [CSV_HEADERS.join(',')];
      for (const entry of entries) lines.push(csvLine(entry));
      const { writeFileSync } = require('fs') as typeof import('fs');
      writeFileSync(destinationPath, lines.join('\n'), 'utf-8');
    },
    async exportCsvAsync(filter: AuditFilter, destinationPath: string): Promise<void> {
      this.exportCsv(filter, destinationPath);
    },
    purgeOldEntries(): void {
      const cutoffIso = yearStartIso();
      rows = rows.filter(r => r.timestamp >= cutoffIso);
    },
    close(): void {},
  };
}

/**
 * Creates (or opens) the audit database.
 *
 * @param dbPath   - absolute path to audit.db; when omitted the default
 *                   {userData}/audit.db is used.
 * @param getControlPanelWindow - optional factory that returns the Control Panel
 *                   BrowserWindow for emitting warning events.
 */
export function createAuditStore(
  dbPath?: string,
  getControlPanelWindow?: () => BrowserWindow | null,
): AuditStore {

  // Audit history will NOT survive a restart in the memory fallback — make that visible.
  let warnedFallback = false;
  function memoryFallback(reason: string): AuditStore {
    if (!warnedFallback) {
      warnedFallback = true;
      console.error(`[AuditStore] Using IN-MEMORY audit log (history will be lost on exit): ${reason}`);
      const payload = {
        type: 'AUDIT_DB_FALLBACK_MEMORY',
        message: 'Audit log database is unavailable. Audit entries are kept in memory only and will be lost when the app closes.',
      };
      const send = (): void => {
        try {
          const win = getControlPanelWindow?.();
          if (win && !win.isDestroyed()) win.webContents.send(SCOREBOARD_EVENT, payload);
        } catch { /* best effort */ }
      };
      send();
      // The Control Panel window usually does not exist yet at startup: retry once.
      const t = setTimeout(send, 5000);
      (t as { unref?: () => void }).unref?.();
    }
    return createInMemoryAuditStore();
  }

  // If better-sqlite3 failed to load, return an in-memory store fallback
  if (!Database) {
    return memoryFallback('better-sqlite3 not available');
  }

  // ── Resolve DB path ──
  let resolvedPath: string;
  if (dbPath) {
    resolvedPath = dbPath;
  } else if (_appGetPath) {
    const userDataDir = _appGetPath('userData');
    resolvedPath = join(userDataDir, 'audit.db');
  } else {
    // Fallback for test environments without Electron
    resolvedPath = join(process.cwd(), 'audit.db');
  }

  // ── Ensure parent directory exists ──
  // ':memory:' is an in-memory SQLite sentinel, not a filesystem path — skip mkdir.
  if (resolvedPath !== ':memory:') {
    const parentDir = resolvedPath.replace(/[/\\][^/\\]+$/, '');
    if (parentDir && !existsSync(parentDir)) {
      mkdirSync(parentDir, { recursive: true });
    }
  }

  // ── Send event to Control Panel helper ──
  function sendEvent(payload: { type: string; [k: string]: unknown }): void {
    const win = getControlPanelWindow?.();
    if (win && !win.isDestroyed()) {
      win.webContents.send(SCOREBOARD_EVENT, payload);
    }
  }

  // ── Open database, handling unreadable file or native module load errors ──
  let db: any;
  try {
    db = new Database(resolvedPath);
  } catch (err: any) {
    if (err?.code === 'ERR_DLOPEN_FAILED' || (err?.message && String(err.message).includes('NODE_MODULE_VERSION'))) {
      return memoryFallback('SQLite native addon ABI mismatch');
    }
    console.error('[AuditStore] Failed to open audit.db, resetting:', err);
    const backupPath = `${resolvedPath}.bak.${Date.now()}`;
    try {
      if (existsSync(resolvedPath)) renameSync(resolvedPath, backupPath);
    } catch {
      // best-effort rename
    }
    try {
      db = new Database(resolvedPath);
      sendEvent({ type: 'AUDIT_DB_RESET', message: 'audit.db was unreadable and has been reset.' });
    } catch (retryErr) {
      return memoryFallback(`SQLite failed to instantiate: ${(retryErr as Error)?.message ?? retryErr}`);
    }
  }

  // ── Schema ──
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id             TEXT NOT NULL PRIMARY KEY,
      timestamp      TEXT NOT NULL,
      username       TEXT NOT NULL,
      role           TEXT NOT NULL,
      action_type    TEXT NOT NULL,
      entity_id      TEXT NOT NULL DEFAULT '',
      previous_value TEXT NOT NULL DEFAULT '""',
      new_value      TEXT NOT NULL DEFAULT '""'
    );

    CREATE INDEX IF NOT EXISTS idx_audit_timestamp   ON audit_log (timestamp);
    CREATE INDEX IF NOT EXISTS idx_audit_username    ON audit_log (username);
    CREATE INDEX IF NOT EXISTS idx_audit_action_type ON audit_log (action_type);
    -- quick-filter groups: "action_type IN (...) ORDER BY timestamp DESC LIMIT n"
    CREATE INDEX IF NOT EXISTS idx_audit_action_ts   ON audit_log (action_type, timestamp);
    -- user filter: "username = ? ORDER BY timestamp DESC LIMIT n" (without it: ~0.3 s at 100k rows, 0.8 s at 300k)
    CREATE INDEX IF NOT EXISTS idx_audit_user_ts     ON audit_log (username, timestamp);
  `);

  // ── Prepared statements ──
  // (db is untyped here, so no generic: params are id, timestamp, username, role,
  //  action_type, entity_id, previous_value, new_value — all strings)
  const insertStmt = db.prepare(`
    INSERT INTO audit_log (id, timestamp, username, role, action_type, entity_id, previous_value, new_value)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // ── Read cache ──
  // The Audit Log tab refreshes every 5 s. Between two refreshes usually nothing (or very little)
  // was written, so re-running the page query + GROUP BY over a 100k-row table — and re-parsing
  // its JSON — on the main process would be wasted work. Results are cached per filter and thrown
  // away as soon as anything is written (`revision` bumps on every append / purge / compaction).
  let revision = 0;
  const CACHE_MAX = 8;
  const cache = new Map<string, { rev: number; value: unknown }>();
  function cached<T>(key: string, compute: () => T): T {
    const hit = cache.get(key);
    if (hit && hit.rev === revision) return hit.value as T;
    const value = compute();
    cache.delete(key);
    cache.set(key, { rev: revision, value });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    return value;
  }
  const filterKey = (kind: string, f: AuditFilter): string =>
    `${kind}|${f.fromDate ?? ''}|${f.toDate ?? ''}|${f.username ?? ''}|${(actionList(f) ?? []).join(',')}|${f.limit ?? ''}`;

  // Whole-log chip counts (no date/user filter — the default view) are kept up to date on every
  // append instead of re-running GROUP BY over the whole table during a live game.
  let allCounts: AuditCounts | null = null;
  let compactionTimer: ReturnType<typeof setTimeout> | null = null;

  const EXPORT_BATCH = 2000;
  const yieldToEventLoop = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

  const store: AuditStore = {

    append(entry: AuditEntry): void {
      revision++;
      try {
        insertStmt.run(
          entry.id,
          entry.timestamp,
          entry.username,
          entry.role,
          entry.actionType,
          entry.entityId ?? '',
          JSON.stringify(entry.previousValue ?? null),
          JSON.stringify(entry.newValue ?? null),
        );
        if (allCounts) {
          allCounts.byAction[entry.actionType] = (allCounts.byAction[entry.actionType] ?? 0) + 1;
          allCounts.total++;
        }
      } catch (err) {
        console.error('[AuditStore] INSERT failed:', err);
        sendEvent({ type: 'AUDIT_WRITE_FAILED', error: String(err) });
        // Do NOT rethrow — audit failures must not affect the game flow
      }
    },

    query(filter: AuditFilter): AuditEntry[] {
      const { where, params } = buildWhere(filter);
      if (filter.limit && filter.limit > 0) {
        // Paged view query: cached until the next write (callers only read the array).
        return cached(filterKey('q', filter), () => {
        // Newest N only, and old rows that stored a whole game state are shortened in SQL,
        // so the main process never parses megabytes of JSON (that froze the app).
        const short = (col: string): string =>
          `CASE WHEN length(${col}) > ${MAX_VALUE_CHARS} THEN '"(full game state)"' ELSE ${col} END AS ${col}`;
        const sql = `SELECT id, timestamp, username, role, action_type, entity_id, ${short('previous_value')}, ${short('new_value')}
          FROM audit_log ${where} ORDER BY timestamp DESC LIMIT ?`;
        const rows = db.prepare(sql).all(...params, Math.floor(filter.limit!)) as AuditRow[];
        return rows.reverse().map(rowToEntry);
        });
      }
      const sql = `SELECT * FROM audit_log ${where} ORDER BY timestamp ASC`;
      const rows = db.prepare(sql).all(...params) as AuditRow[];
      return rows.map(rowToEntry);
    },

    countByAction(filter: AuditFilter): AuditCounts {
      const base: AuditFilter = { fromDate: filter.fromDate, toDate: filter.toDate, username: filter.username };
      const compute = (): AuditCounts => {
        const { where, params } = buildWhere(base, false);
        const rows = db.prepare(`SELECT action_type AS a, COUNT(*) AS n FROM audit_log ${where} GROUP BY action_type`)
          .all(...params) as Array<{ a: string; n: number }>;
        const byAction: Record<string, number> = {};
        let total = 0;
        for (const r of rows) { byAction[r.a] = r.n; total += r.n; }
        return { total, byAction };
      };
      if (!base.fromDate && !base.toDate && !base.username) {
        if (!allCounts) allCounts = compute();
        return { total: allCounts.total, byAction: { ...allCounts.byAction } };
      }
      return cached(filterKey('c', base), compute);
    },

    async exportCsvAsync(filter: AuditFilter, destinationPath: string): Promise<void> {
      // Keyset pages on (timestamp, rowid) — each page is one short indexed query, and the
      // event loop runs between pages, so clock ticks and audit writes keep flowing.
      // (A single open iterate() would also block every INSERT until the export finished.)
      const { openSync, writeSync, closeSync } = require('fs') as typeof import('fs');
      const { where, params } = buildWhere(filter);
      const cols = 'rowid AS _r, id, timestamp, username, role, action_type, entity_id, previous_value, new_value';
      const firstPage = db.prepare(`SELECT ${cols} FROM audit_log ${where} ORDER BY timestamp, rowid LIMIT ${EXPORT_BATCH}`);
      const nextPage = db.prepare(`SELECT ${cols} FROM audit_log ${where ? `${where} AND` : 'WHERE'}
        (timestamp > ? OR (timestamp = ? AND rowid > ?)) ORDER BY timestamp, rowid LIMIT ${EXPORT_BATCH}`);
      const fd = openSync(destinationPath, 'w');
      try {
        writeSync(fd, CSV_HEADERS.join(','), null, 'utf8');
        let last: { ts: string; r: number } | null = null;
        for (;;) {
          const rows = (last ? nextPage.all(...params, last.ts, last.ts, last.r) : firstPage.all(...params)) as Array<AuditRow & { _r: number }>;
          if (rows.length === 0) break;
          let chunk = '';
          for (const row of rows) chunk += '\n' + csvLine(rowToEntry(row));
          writeSync(fd, chunk, null, 'utf8');
          const tail = rows[rows.length - 1];
          last = { ts: tail.timestamp, r: tail._r };
          if (rows.length < EXPORT_BATCH) break;
          await yieldToEventLoop();
        }
      } finally {
        closeSync(fd);
      }
    },

    exportCsv(filter: AuditFilter, destinationPath: string): void {
      // Stream rows straight from SQLite to the file in chunks: a 10k–100k row export never
      // holds the whole log (and one giant string) in memory at once.
      const { openSync, writeSync, closeSync } = require('fs') as typeof import('fs');
      const { where, params } = buildWhere(filter);
      const stmt = db.prepare(`SELECT * FROM audit_log ${where} ORDER BY timestamp ASC`);
      const fd = openSync(destinationPath, 'w');
      try {
        let chunk = CSV_HEADERS.join(',');
        for (const row of stmt.iterate(...params) as Iterable<AuditRow>) {
          chunk += '\n' + csvLine(rowToEntry(row));
          if (chunk.length > 256 * 1024) { writeSync(fd, chunk, null, 'utf8'); chunk = ''; }
        }
        if (chunk) writeSync(fd, chunk, null, 'utf8');
      } finally {
        closeSync(fd);
      }
    },

    purgeOldEntries(): void {
      const cutoffIso = yearStartIso();
      // Save last year's rows to CSV before the reset (skipped for in-memory test DBs)
      if (resolvedPath !== ':memory:') {
        try {
          const old = db.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE timestamp < ?').get(cutoffIso) as { n: number } | undefined;
          if (old && old.n > 0) {
            const dir = join(dirname(resolvedPath), 'audit-archive');
            if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
            const year = new Date(cutoffIso).getFullYear() - 1;
            let file = join(dir, 'audit-' + year + '.csv');
            if (existsSync(file)) file = join(dir, 'audit-' + year + '-' + Date.now() + '.csv');
            this.exportCsv({ toDate: cutoffIso }, file);
          }
        } catch (err) {
          // never lose data: if the archive could not be written, keep the rows
          console.warn('[LigaControl] AuditStore: year-end archive failed, nothing deleted:', (err as Error).message);
          return;
        }
      }
      revision++;
      allCounts = null;
      db.prepare('DELETE FROM audit_log WHERE timestamp < ?').run(cutoffIso);
    },

    close(): void {
      if (compactionTimer) { clearTimeout(compactionTimer); compactionTimer = null; }
      db.close();
    },
  };

  // Year-end reset at start-up, and again if the year changes while the app is open
  store.purgeOldEntries();
  let purgedYear = new Date().getFullYear();
  const yearTimer = setInterval(() => {
    const y = new Date().getFullYear();
    if (y !== purgedYear) { purgedYear = y; try { store.purgeOldEntries(); } catch { /* non-blocking */ } }
  }, 60 * 60 * 1000);
  (yearTimer as { unref?: () => void }).unref?.();

  // Older versions stored the whole game state in every row (a database could reach GBs).
  // Shrink those rows in the background, 200 at a time by rowid, so start-up never blocks.
  if (resolvedPath !== ':memory:') {
    let cursor = 0;
    const batch = db.prepare('SELECT rowid AS r, length(previous_value) AS p, length(new_value) AS n FROM audit_log WHERE rowid > ? ORDER BY rowid LIMIT 200');
    const shrink = db.prepare(`UPDATE audit_log SET
      previous_value = CASE WHEN length(previous_value) > ? THEN '"(full game state)"' ELSE previous_value END,
      new_value      = CASE WHEN length(new_value) > ? THEN '"(full game state)"' ELSE new_value END
      WHERE rowid = ?`);
    let compacted = 0;
    const step = (): void => {
      try {
        const rows = batch.all(cursor) as Array<{ r: number; p: number; n: number }>;
        if (rows.length === 0) {
          if (compacted) console.log(`[AuditStore] Compacted ${compacted} legacy rows`);
          return;
        }
        db.transaction(() => {
          for (const row of rows) {
            if (row.p > MAX_VALUE_CHARS || row.n > MAX_VALUE_CHARS) { shrink.run(MAX_VALUE_CHARS, MAX_VALUE_CHARS, row.r); compacted++; revision++ }
          }
        })();
        cursor = rows[rows.length - 1].r;
        compactionTimer = setTimeout(step, 25);
      } catch (err) {
        console.warn('[AuditStore] compaction stopped:', err);
      }
    };
    compactionTimer = setTimeout(step, 4000);
  }

  return store;
}
