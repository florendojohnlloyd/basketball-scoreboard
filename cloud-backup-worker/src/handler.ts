import type { Env } from './types';
import {
  json, randomToken, sha256Hex, hmacHex, ipKey, safeEqual, encryptSecret, decryptSecret, normalizeRecoveryCode, RC_PATTERN, MIN_SECRET_LEN,
} from './util';
import { ADMIN_HTML } from './adminPage';

// Free-plan limits: storage is D1 only (no R2). D1 rows/BLOBs max ~2 MB, so bodies are chunked.
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const CHUNK_BYTES = 512 * 1024;
export const KEEP_BACKUPS = 10;
export const MAX_INSTALL_BYTES = 150 * 1024 * 1024;
const TOKEN_PROTECT_MS = 24 * 3600_000;
export const DAILY_REGISTER_CAP = 500;
export const MAX_TOKENS_PER_INSTALL = 5;
export const RATE = {
  register: { limit: 30, windowSec: 3600 },
  recover: { limit: 10, windowSec: 3600 },
  adminFail: { limit: 10, windowSec: 900 },
};
const DAY_SEC = 86400;

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA_RE = /^[0-9a-f]{64}$/i;
const MAX_BLOB_CHARS = 4096;

interface InstallRow {
  id: string; hw_hash: string | null; venue_name: string | null; app_version: string | null;
  created_at: string; last_backup_at: string | null; recovery_hash: string; recovery_enc: string;
  key_blob_hw: string | null; key_blob_rc: string;
}
interface BackupRow { name: string; size: number; sha256: string; created_at: string }

const err = (status: number, code: string, extra: Record<string, unknown> = {}): Response => json({ error: code, ...extra }, status);

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (text.length > 16_384) return null;
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

async function purgeExpiredLimits(env: Env, nowMs: number): Promise<void> {
  await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(Math.floor(nowMs / 1000)).run();
}

async function bump(env: Env, key: string, windowSec: number, nowMs: number): Promise<number> {
  const window = Math.floor(nowMs / 1000 / windowSec);
  const expires = (window + 2) * windowSec;
  // Single atomic statement: concurrent callers each get a distinct post-increment count.
  const row = await env.DB.prepare('INSERT INTO rate_limits (bucket, window, count, expires_at) VALUES (?, ?, 1, ?) ON CONFLICT(bucket, window) DO UPDATE SET count = count + 1 RETURNING count')
    .bind(key, window, expires).first<{ count: number }>();
  return row?.count ?? 1;
}

async function unbump(env: Env, key: string, windowSec: number, nowMs: number): Promise<void> {
  const window = Math.floor(nowMs / 1000 / windowSec);
  await env.DB.prepare('UPDATE rate_limits SET count = count - 1 WHERE bucket = ? AND window = ? AND count > 0').bind(key, window).run();
}

async function peek(env: Env, key: string, windowSec: number, nowMs: number): Promise<number> {
  const window = Math.floor(nowMs / 1000 / windowSec);
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ? AND window = ?').bind(key, window).first<{ count: number }>();
  return row?.count ?? 0;
}

/** Fixed-window counter in D1 (IPv6 keyed on /64). Expired rows are purged on every call. Returns true when allowed. */
export async function rateLimit(env: Env, bucket: string, ip: string, limit: number, windowSec: number, nowMs: number): Promise<boolean> {
  await purgeExpiredLimits(env, nowMs);
  return (await bump(env, `${bucket}:${ipKey(ip)}`, windowSec, nowMs)) <= limit;
}

const secretsOk = (env: Env): boolean =>
  !!env.RC_ENC_KEY && env.RC_ENC_KEY.length >= MIN_SECRET_LEN && !!env.HASH_PEPPER && env.HASH_PEPPER.length >= MIN_SECRET_LEN;

const intVar = (v: string | undefined, dflt: number): number => {
  const n = Number(v);
  return v !== undefined && Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
};

/**
 * Adds a token (never revokes existing ones) and caps the install at MAX_TOKENS_PER_INSTALL. New tokens start with
 * last_used_at NULL. Room is made by evicting never-used tokens (oldest created first), then the least recently used,
 * but never a token used within the last 24 h. Returns null (nothing inserted) when every slot is protected.
 */
async function addToken(env: Env, installId: string, now: Date): Promise<string | null> {
  const protectBefore = new Date(now.getTime() - TOKEN_PROTECT_MS).toISOString();
  const rows = (await env.DB.prepare('SELECT token_hash, created_at, last_used_at FROM install_tokens WHERE install_id = ?').bind(installId)
    .all<{ token_hash: string; created_at: string; last_used_at: string | null }>()).results ?? [];
  const excess = rows.length - (MAX_TOKENS_PER_INSTALL - 1);
  const evict: string[] = [];
  if (excess > 0) {
    const cand = rows.filter(t => !t.last_used_at || t.last_used_at < protectBefore).sort((x, y) => {
      if (!x.last_used_at !== !y.last_used_at) return x.last_used_at ? 1 : -1; // never-used first
      return (x.last_used_at ?? x.created_at).localeCompare(y.last_used_at ?? y.created_at);
    });
    if (cand.length < excess) return null;
    for (const c of cand.slice(0, excess)) evict.push(c.token_hash);
  }
  const token = randomToken(32);
  await env.DB.batch([
    ...evict.map(h => env.DB.prepare('DELETE FROM install_tokens WHERE token_hash = ?').bind(h)),
    env.DB.prepare('INSERT INTO install_tokens (token_hash, install_id, created_at, last_used_at) VALUES (?, ?, ?, NULL)').bind(await sha256Hex(token), installId, now.toISOString()),
  ]);
  return token;
}

async function authInstall(request: Request, env: Env, now: Date = new Date()): Promise<InstallRow | null> {
  const h = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+([0-9a-f]{64})$/i.exec(h);
  if (!m) return null;
  const hash = await sha256Hex(m[1].toLowerCase());
  const row = await env.DB.prepare('SELECT i.* FROM install_tokens t JOIN installs i ON i.id = t.install_id WHERE t.token_hash = ?').bind(hash).first<InstallRow>();
  if (row) {
    await env.DB.prepare('UPDATE install_tokens SET last_used_at = ? WHERE token_hash = ? AND (last_used_at IS NULL OR last_used_at < ?)')
      .bind(now.toISOString(), hash, new Date(now.getTime() - 3600_000).toISOString()).run();
  }
  return row;
}

const toU8 = (v: unknown): Uint8Array => (v instanceof ArrayBuffer ? new Uint8Array(v) : v instanceof Uint8Array ? v : new Uint8Array(v as ArrayLike<number>));

/** Streams the chunks in seq order, one D1 query per chunk (bounded memory). First chunk is read eagerly so a missing backup is a 404. */
async function chunkStream(env: Env, installId: string, name: string, size: number): Promise<ReadableStream<Uint8Array> | null> {
  const total = Math.ceil(size / CHUNK_BYTES);
  const read = async (seq: number): Promise<Uint8Array> => {
    const r = await env.DB.prepare('SELECT data FROM backup_chunks WHERE install_id = ? AND name = ? AND seq = ?').bind(installId, name, seq).first<{ data: unknown }>();
    if (!r) throw new Error('missing chunk ' + seq);
    return toU8(r.data);
  };
  let first: Uint8Array;
  try { first = await read(0); } catch { return null; }
  let next = 1;
  return new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(first); if (total <= 1) c.close(); },
    async pull(c) {
      if (next >= total) return;
      c.enqueue(await read(next++));
      if (next >= total) c.close();
    },
  });
}

async function listBackups(env: Env, installId: string) {
  const r = await env.DB.prepare('SELECT name, size, sha256, created_at FROM backups WHERE install_id = ? ORDER BY created_at DESC, name DESC').bind(installId).all<BackupRow>();
  return (r.results ?? []).map(b => ({ name: b.name, size: b.size, sha256: b.sha256, createdAt: b.created_at }));
}

// ---------------------------------------------------------------------------
// Public endpoints
// ---------------------------------------------------------------------------

async function register(request: Request, env: Env, ip: string, now: Date): Promise<Response> {
  if (!(await rateLimit(env, 'register', ip, RATE.register.limit, RATE.register.windowSec, now.getTime()))) return err(429, 'rate_limited');
  if (!secretsOk(env)) return err(503, 'server_not_configured');
  const cap = intVar(env.DAILY_REGISTER_CAP, DAILY_REGISTER_CAP);
  const b = await readJson(request);
  if (!b) return err(400, 'bad_json');
  const installId = str(b.installId, 64);
  const appVersion = str(b.appVersion, 40);
  const keyBlobRc = str(b.keyBlobRc, MAX_BLOB_CHARS);
  const keyBlobHw = b.keyBlobHw == null ? null : str(b.keyBlobHw, MAX_BLOB_CHARS);
  const hwId = b.hwId == null ? null : str(b.hwId, 100);
  const venueName = b.venueName == null ? null : str(b.venueName, 100);
  const rawCode = str(b.recoveryCode, 40);
  if (!installId || !UUID_RE.test(installId) || !appVersion || !keyBlobRc || !rawCode) return err(400, 'bad_request');
  if ((b.hwId != null && !hwId) || (b.keyBlobHw != null && !keyBlobHw) || (hwId && !keyBlobHw)) return err(400, 'bad_request');
  const recoveryCode = normalizeRecoveryCode(rawCode);
  if (!RC_PATTERN.test(recoveryCode)) return err(400, 'bad_recovery_code');

  const exists = await env.DB.prepare('SELECT id FROM installs WHERE id = ?').bind(installId).first();
  if (exists) return err(409, 'install_exists');
  const rcHash = await hmacHex(env.HASH_PEPPER!, 'rc:' + recoveryCode);
  const clash = await env.DB.prepare('SELECT id FROM installs WHERE recovery_hash = ?').bind(rcHash).first();
  if (clash) return err(409, 'recovery_code_taken');

  // Reserve a daily slot atomically BEFORE inserting so concurrent registers cannot overshoot the cap.
  if ((await bump(env, 'register-global', DAY_SEC, now.getTime())) > cap) {
    await unbump(env, 'register-global', DAY_SEC, now.getTime());
    return err(429, 'daily_register_cap');
  }
  try {
  await env.DB.prepare(
    `INSERT INTO installs (id, hw_hash, venue_name, app_version, created_at, recovery_hash, recovery_enc, key_blob_hw, key_blob_rc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    installId, hwId ? await hmacHex(env.HASH_PEPPER!, 'hw:' + hwId.toLowerCase()) : null, venueName, appVersion,
    now.toISOString(), rcHash, await encryptSecret(recoveryCode, env.RC_ENC_KEY!), keyBlobHw, keyBlobRc,
  ).run();
  } catch (e) {
    await unbump(env, 'register-global', DAY_SEC, now.getTime());
    throw e;
  }
  const installToken = await addToken(env, installId, now);
  if (!installToken) return err(500, 'token_failed');
  return json({ installId, installToken, recoveryCode }, 201);
}

async function putBackup(request: Request, env: Env, name: string, now: Date): Promise<Response> {
  const install = await authInstall(request, env, now);
  if (!install) return err(401, 'unauthorized');
  if (!NAME_RE.test(name)) return err(400, 'bad_name');
  const declared = request.headers.get('x-backup-sha256') ?? '';
  if (!SHA_RE.test(declared)) return err(400, 'bad_sha256_header');
  const clh = request.headers.get('content-length');
  const cl = clh !== null && /^\d+$/.test(clh.trim()) ? Number(clh) : NaN;
  if (!Number.isFinite(cl)) return err(411, 'length_required');
  if (cl > MAX_BACKUP_BYTES) return err(413, 'too_large');
  if (cl === 0) return err(400, 'empty_body');
  const quota = intVar(env.MAX_INSTALL_BYTES, MAX_INSTALL_BYTES);
  const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS s FROM backups WHERE install_id = ? AND name <> ?').bind(install.id, name).first<{ s: number }>();
  if ((used?.s ?? 0) + cl > quota) return err(413, 'quota_exceeded', { quotaBytes: quota, usedBytes: used?.s ?? 0 });
  const body = await request.arrayBuffer();
  if (body.byteLength === 0) return err(400, 'empty_body');
  if (body.byteLength > MAX_BACKUP_BYTES) return err(413, 'too_large');
  if (body.byteLength !== cl) return err(400, 'length_mismatch');
  const actual = await sha256Hex(body);
  if (actual !== declared.toLowerCase()) return err(422, 'sha256_mismatch');

  // One atomic D1 batch: chunks + metadata + last_backup_at commit together or not at all.
  const ts = now.toISOString();
  const stmts = [
    env.DB.prepare('DELETE FROM backup_chunks WHERE install_id = ? AND name = ?').bind(install.id, name),
    env.DB.prepare('INSERT OR REPLACE INTO backups (install_id, name, size, sha256, created_at) VALUES (?, ?, ?, ?, ?)').bind(install.id, name, body.byteLength, actual, ts),
  ];
  for (let seq = 0, off = 0; off < body.byteLength; seq++, off += CHUNK_BYTES) {
    stmts.push(env.DB.prepare('INSERT INTO backup_chunks (install_id, name, seq, data) VALUES (?, ?, ?, ?)').bind(install.id, name, seq, body.slice(off, off + CHUNK_BYTES)));
  }
  stmts.push(env.DB.prepare('UPDATE installs SET last_backup_at = ? WHERE id = ?').bind(ts, install.id));
  await env.DB.batch(stmts);
  // Retention: keep the newest KEEP_BACKUPS
  const old = await env.DB.prepare('SELECT name FROM backups WHERE install_id = ? ORDER BY created_at DESC, name DESC LIMIT -1 OFFSET ?').bind(install.id, KEEP_BACKUPS).all<{ name: string }>();
  const prune = (old.results ?? []).flatMap(o => [
    env.DB.prepare('DELETE FROM backup_chunks WHERE install_id = ? AND name = ?').bind(install.id, o.name),
    env.DB.prepare('DELETE FROM backups WHERE install_id = ? AND name = ?').bind(install.id, o.name),
  ]);
  if (prune.length) await env.DB.batch(prune);
  return json({ ok: true, name, size: body.byteLength, sha256: actual }, 201);
}

async function recover(request: Request, env: Env, ip: string, now: Date): Promise<Response> {
  if (!(await rateLimit(env, 'recover', ip, RATE.recover.limit, RATE.recover.windowSec, now.getTime()))) return err(429, 'rate_limited');
  if (!secretsOk(env)) return err(503, 'server_not_configured');
  const b = await readJson(request);
  if (!b) return err(400, 'bad_json');
  // Discovery (default) returns metadata + key blob only and mints NO token. Only adopt:true mints one.
  const adopt = b.adopt === true;
  let row: InstallRow | null = null;
  let blob: string | null = null;
  const byHw = typeof b.hwId === 'string' && b.hwId.length > 0 && b.hwId.length <= 100;
  if (byHw) {
    // Prefer installs that actually hold backups (a client re-registering on 401/409 creates newer EMPTY installs with the
    // same hw_hash); among those the oldest wins, so a later stranger cannot displace an older install that has backups.
    row = await env.DB.prepare(
      'SELECT * FROM installs WHERE hw_hash = ? AND key_blob_hw IS NOT NULL ORDER BY (last_backup_at IS NULL), created_at ASC, id ASC LIMIT 1',
    ).bind(await hmacHex(env.HASH_PEPPER!, 'hw:' + (b.hwId as string).toLowerCase())).first<InstallRow>();
    blob = row?.key_blob_hw ?? null;
  } else if (typeof b.recoveryCode === 'string' && b.recoveryCode.length > 0 && b.recoveryCode.length <= 40) {
    const code = normalizeRecoveryCode(b.recoveryCode);
    if (RC_PATTERN.test(code)) {
      row = await env.DB.prepare('SELECT * FROM installs WHERE recovery_hash = ?').bind(await hmacHex(env.HASH_PEPPER!, 'rc:' + code)).first<InstallRow>();
      blob = row?.key_blob_rc ?? null;
    }
  } else {
    return err(400, 'bad_request');
  }
  if (!row || !blob) return err(404, 'not_found');
  let installToken: string | undefined;
  if (adopt) {
    const t = await addToken(env, row.id, now);
    if (!t) return err(429, 'too_many_tokens');
    installToken = t;
  }
  return json({
    installId: row.id,
    ...(installToken ? { installToken } : {}),
    venueName: row.venue_name,
    lastBackupAt: row.last_backup_at,
    ...(byHw ? { keyBlobHw: blob } : { keyBlobRc: blob }),
    backups: await listBackups(env, row.id),
  });
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

async function adminAuthorized(request: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_TOKEN) return false;
  const m = /^Bearer\s+(.+)$/.exec(request.headers.get('authorization') ?? '');
  if (!m) return false;
  return safeEqual(m[1], env.ADMIN_TOKEN);
}

async function adminApi(request: Request, env: Env, path: string, ip: string, now: Date): Promise<Response> {
  if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < MIN_SECRET_LEN) return err(500, 'admin not configured');
  const failKey = `adminfail:${ipKey(ip)}`;
  await purgeExpiredLimits(env, now.getTime());
  if ((await peek(env, failKey, RATE.adminFail.windowSec, now.getTime())) >= RATE.adminFail.limit) return err(429, 'rate_limited');
  if (!(await adminAuthorized(request, env))) {
    await bump(env, failKey, RATE.adminFail.windowSec, now.getTime());
    return err(401, 'unauthorized');
  }
  const method = request.method;
  if (path === '/admin/api/installs' && method === 'GET') {
    const r = await env.DB.prepare(
      `SELECT i.id, i.venue_name, i.app_version, i.created_at, i.last_backup_at, (i.hw_hash IS NOT NULL) AS has_hw,
              COUNT(b.name) AS backup_count, COALESCE(SUM(b.size), 0) AS total_size
         FROM installs i LEFT JOIN backups b ON b.install_id = i.id
        GROUP BY i.id ORDER BY COALESCE(i.last_backup_at, i.created_at) DESC`,
    ).all<Record<string, unknown>>();
    return json({
      installs: (r.results ?? []).map(x => ({
        id: x.id, venueName: x.venue_name, appVersion: x.app_version, createdAt: x.created_at, lastBackupAt: x.last_backup_at,
        hasHwId: !!x.has_hw, backupCount: x.backup_count, totalSize: x.total_size,
      })),
    });
  }
  const m = /^\/admin\/api\/installs\/([^/]+)(\/recovery-code)?$/.exec(path);
  if (!m) return err(404, 'not_found');
  let id: string;
  try { id = decodeURIComponent(m[1]); } catch { return err(400, 'bad_request'); }
  const row = await env.DB.prepare('SELECT * FROM installs WHERE id = ?').bind(id).first<InstallRow>();
  if (!row) return err(404, 'not_found');
  if (m[2] && method === 'GET') {
    if (!env.RC_ENC_KEY || env.RC_ENC_KEY.length < MIN_SECRET_LEN) return err(503, 'server_not_configured');
    try { return json({ recoveryCode: await decryptSecret(row.recovery_enc, env.RC_ENC_KEY) }); } catch { return err(500, 'decrypt_failed'); }
  }
  if (!m[2] && method === 'PATCH') {
    const b = await readJson(request);
    const venueName = b && typeof b.venueName === 'string' ? b.venueName.trim().slice(0, 100) : null;
    if (venueName === null) return err(400, 'bad_request');
    await env.DB.prepare('UPDATE installs SET venue_name = ? WHERE id = ?').bind(venueName || null, id).run();
    return json({ ok: true });
  }
  if (!m[2] && method === 'DELETE') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM backup_chunks WHERE install_id = ?').bind(id),
      env.DB.prepare('DELETE FROM backups WHERE install_id = ?').bind(id),
      env.DB.prepare('DELETE FROM install_tokens WHERE install_id = ?').bind(id),
      env.DB.prepare('DELETE FROM installs WHERE id = ?').bind(id),
    ]);
    return json({ ok: true });
  }
  return err(405, 'method_not_allowed');
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export async function handle(request: Request, env: Env, now: Date = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  try {
    if (path === '/admin' || path === '/admin/') {
      return new Response(ADMIN_HTML, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          'x-frame-options': 'DENY',
          'x-content-type-options': 'nosniff',
        },
      });
    }
    if (path.startsWith('/admin/api/')) return await adminApi(request, env, path, ip, now);

    if (path === '/v1/register' && method === 'POST') return await register(request, env, ip, now);
    if (path === '/v1/recover' && method === 'POST') return await recover(request, env, ip, now);
    if (path === '/v1/backups' && method === 'GET') {
      const install = await authInstall(request, env, now);
      if (!install) return err(401, 'unauthorized');
      return json({ backups: await listBackups(env, install.id) });
    }
    const bm = /^\/v1\/backups\/([^/]+)$/.exec(path);
    if (bm) {
      let name: string;
      try { name = decodeURIComponent(bm[1]); } catch { return err(400, 'bad_name'); }
      if (method === 'PUT') return await putBackup(request, env, name, now);
      if (method === 'GET') {
        const install = await authInstall(request, env, now);
        if (!install) return err(401, 'unauthorized');
        if (!NAME_RE.test(name)) return err(400, 'bad_name');
        const meta = await env.DB.prepare('SELECT sha256, size FROM backups WHERE install_id = ? AND name = ?').bind(install.id, name).first<{ sha256: string; size: number }>();
        if (!meta) return err(404, 'not_found');
        const stream = await chunkStream(env, install.id, name, meta.size);
        if (!stream) return err(404, 'not_found');
        return new Response(stream, {
          headers: { 'content-type': 'application/octet-stream', 'x-backup-sha256': meta.sha256, 'content-length': String(meta.size), 'cache-control': 'no-store' },
        });
      }
    }
    if (path === '/' && method === 'GET') return json({ service: 'ligacontrol-backup', ok: true });
    return err(404, 'not_found');
  } catch (e) {
    console.error('worker error', (e as Error).message);
    return err(500, 'internal_error');
  }
}
