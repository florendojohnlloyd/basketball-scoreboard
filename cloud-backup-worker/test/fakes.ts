import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { D1Database, D1PreparedStatement, Env } from '../src/types';

const require_ = createRequire(import.meta.url);
// node:sqlite (Node 22.5+/24) gives us a real SQL engine to stand in for D1.
const { DatabaseSync } = require_('node:sqlite') as { DatabaseSync: new (p: string) => any };

export function createFakeD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(fileURLToPath(new URL('../schema.sql', import.meta.url)), 'utf8'));
  // D1 accepts ArrayBuffer for BLOBs; node:sqlite wants Uint8Array.
  const norm = (a: unknown[]) => a.map(x => (x instanceof ArrayBuffer ? new Uint8Array(x) : x));
  const make = (sql: string, raw: unknown[] = []): D1PreparedStatement => ({
    bind: (...v: unknown[]) => make(sql, v),
    first: async <T>() => (db.prepare(sql).get(...norm(raw)) as T | undefined) ?? null,
    all: async <T>() => ({ results: db.prepare(sql).all(...norm(raw)) as T[] }),
    run: async () => { const r = db.prepare(sql).run(...norm(raw)); return { success: true, meta: { changes: Number(r.changes) } }; },
  });
  return { prepare: (sql: string) => make(sql), batch: async (stmts) => {
    // D1 batches are transactional: all statements commit or none do.
    db.exec('BEGIN');
    try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  } };
}

export function makeEnv(extra: Partial<Env> = {}): Env {
  return { DB: createFakeD1(), ADMIN_TOKEN: 'admin-secret-token-0123456789abcdef-long', RC_ENC_KEY: 'test-rc-enc-key-0123456789abcdef-long', HASH_PEPPER: 'test-hash-pepper-0123456789abcdef-long', ...extra } as any;
}
