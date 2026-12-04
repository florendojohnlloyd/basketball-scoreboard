import { describe, it, expect } from 'vitest';
import { handle, MAX_BACKUP_BYTES, KEEP_BACKUPS, RATE, MAX_TOKENS_PER_INSTALL, CHUNK_BYTES } from '../src/handler';
import { sha256Hex, hmacHex, ipKey, encryptSecret, decryptSecret, normalizeRecoveryCode, safeEqual } from '../src/util';
import { makeEnv } from './fakes';

const BASE = 'https://w.test';
const INSTALL = '11111111-2222-4333-8444-555555555555';
const CODE = 'LIGA-ABCD-EFGH-JKLM';
let ipCounter = 0;

function req(path: string, init: RequestInit & { ip?: string } = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', init.ip ?? `10.0.0.${++ipCounter}`);
  return new Request(BASE + path, { ...init, headers });
}
const post = (path: string, body: unknown, ip?: string) => req(path, { method: 'POST', body: JSON.stringify(body), ip });

async function register(env: ReturnType<typeof makeEnv>, over: Record<string, unknown> = {}) {
  const res = await handle(post('/v1/register', {
    installId: INSTALL, hwId: 'AAAAAAAA-1111-2222-3333-444444444444', venueName: 'Gym A', appVersion: '1.0.1',
    keyBlobHw: 'hwblob', keyBlobRc: 'rcblob', recoveryCode: CODE, ...over,
  }), env);
  return { res, body: (await res.json()) as any };
}

async function put(env: any, token: string, name: string, data: Uint8Array, now = new Date(), sha?: string) {
  return handle(req(`/v1/backups/${name}`, {
    method: 'PUT', body: data,
    headers: { authorization: `Bearer ${token}`, 'x-backup-sha256': sha ?? (await sha256Hex(data)), 'content-length': String(data.byteLength) },
  }), env, now);
}

const chunkCount = async (env: any, name?: string): Promise<number> =>
  ((await env.DB.prepare(name ? 'SELECT COUNT(*) AS c FROM backup_chunks WHERE name = ?' : 'SELECT COUNT(*) AS c FROM backup_chunks').bind(...(name ? [name] : [])).first()) as any).c;
const bearerH = (t: string) => ({ headers: { authorization: `Bearer ${t}` } });
const adoptTok = async (env: any, body: Record<string, unknown>) => ((await (await handle(post('/v1/recover', { ...body, adopt: true }), env)).json()) as any).installToken as string;

describe('register', () => {
  it('creates an install, stores only hashes and encrypted code', async () => {
    const env = makeEnv();
    const { res, body } = await register(env);
    expect(res.status).toBe(201);
    expect(body.installToken).toMatch(/^[0-9a-f]{64}$/);
    expect(body.recoveryCode).toBe(CODE);
    const row: any = await env.DB.prepare('SELECT * FROM installs WHERE id = ?').bind(INSTALL).first();
    const tok: any = await env.DB.prepare('SELECT * FROM install_tokens WHERE install_id = ?').bind(INSTALL).first();
    expect(tok.token_hash).toBe(await sha256Hex(body.installToken));
    expect(row.hw_hash).toBe(await hmacHex(env.HASH_PEPPER!, 'hw:aaaaaaaa-1111-2222-3333-444444444444'));
    expect(row.recovery_hash).toBe(await hmacHex(env.HASH_PEPPER!, 'rc:' + CODE));
    expect(row.recovery_hash).not.toBe(await sha256Hex(CODE));
    expect(row.recovery_enc).not.toContain('ABCD');
    expect(row.hw_hash).not.toContain('AAAAAAAA');
    expect(JSON.stringify(row)).not.toContain(body.installToken);
  });
  it('rejects duplicates, bad input and bad recovery code', async () => {
    const env = makeEnv();
    await register(env);
    expect((await register(env)).res.status).toBe(409);
    expect((await register(env, { installId: 'nope' })).res.status).toBe(400);
    expect((await register(env, { installId: '11111111-2222-4333-8444-555555555556', recoveryCode: 'LIGA-0000-1111-IIII' })).res.status).toBe(400);
  });
  it('rate limits per IP', async () => {
    const env = makeEnv();
    let last = 0;
    for (let i = 0; i < RATE.register.limit + 1; i++) {
      last = (await handle(post('/v1/register', { bad: true }, '9.9.9.9'), env)).status;
    }
    expect(last).toBe(429);
  });
});

describe('backups', () => {
  it('requires auth', async () => {
    const env = makeEnv();
    expect((await handle(req('/v1/backups'), env)).status).toBe(401);
    expect((await put(env, 'f'.repeat(64), 'a.zip.enc', new Uint8Array([1]))).status).toBe(401);
  });
  it('uploads, lists, downloads, verifies sha', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    expect((await put(env, body.installToken, 'one.zip.enc', data)).status).toBe(201);
    expect(await chunkCount(env)).toBe(1);
    const list: any = await (await handle(req('/v1/backups', { headers: { authorization: `Bearer ${body.installToken}` } }), env)).json();
    expect(list.backups).toHaveLength(1);
    expect(list.backups[0].size).toBe(5);
    const dl = await handle(req('/v1/backups/one.zip.enc', { headers: { authorization: `Bearer ${body.installToken}` } }), env);
    expect(new Uint8Array(await dl.arrayBuffer())).toEqual(data);
    expect(dl.headers.get('x-backup-sha256')).toBe(await sha256Hex(data));
    const row: any = await env.DB.prepare('SELECT last_backup_at FROM installs WHERE id=?').bind(INSTALL).first();
    expect(row.last_backup_at).toBeTruthy();
    expect((await put(env, body.installToken, 'bad.zip.enc', data, new Date(), 'a'.repeat(64))).status).toBe(422);
    expect((await put(env, body.installToken, 'bad%20name', data)).status).toBe(400);
  });
  it('rejects bodies over 10 MB', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const res = await put(env, body.installToken, 'big.zip.enc', new Uint8Array(MAX_BACKUP_BYTES + 1));
    expect(res.status).toBe(413);
  });
  it('keeps only the newest 10 per install', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    for (let i = 0; i < KEEP_BACKUPS + 3; i++) {
      await put(env, body.installToken, `b${String(i).padStart(3, '0')}.zip.enc`, new Uint8Array([i]), new Date(Date.UTC(2026, 0, 1, 0, i)));
    }
    const list: any = await (await handle(req('/v1/backups', { headers: { authorization: `Bearer ${body.installToken}` } }), env)).json();
    expect(list.backups).toHaveLength(KEEP_BACKUPS);
    expect(list.backups[0].name).toBe(`b${String(KEEP_BACKUPS + 2).padStart(3, '0')}.zip.enc`);
    expect(await chunkCount(env)).toBe(KEEP_BACKUPS);
    expect(await chunkCount(env, 'b000.zip.enc')).toBe(0);
    expect(((await env.DB.prepare('SELECT COUNT(*) AS c FROM backups').first()) as any).c).toBe(KEEP_BACKUPS);
  });
});

describe('recover', () => {
  it('by hwId: discovery mints NO token; adopt ADDS one (old stays valid) and returns hw blob, venue, last backup and list', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    await put(env, body.installToken, 'x.zip.enc', new Uint8Array([9]));
    const disc: any = await (await handle(post('/v1/recover', { hwId: 'aaaaaaaa-1111-2222-3333-444444444444' }), env)).json();
    expect(disc.installToken).toBeUndefined();
    expect(((await env.DB.prepare('SELECT COUNT(*) AS c FROM install_tokens').first()) as any).c).toBe(1);
    const res = await handle(post('/v1/recover', { hwId: 'aaaaaaaa-1111-2222-3333-444444444444', adopt: true }), env);
    const r: any = await res.json();
    expect(res.status).toBe(200);
    expect(r.installId).toBe(INSTALL);
    expect(r.keyBlobHw).toBe('hwblob');
    expect(r.backups).toHaveLength(1);
    expect(r.installToken).not.toBe(body.installToken);
    expect(r.venueName).toBe('Gym A');
    expect(r.lastBackupAt).toBeTruthy();
    expect((await handle(req('/v1/backups', { headers: { authorization: `Bearer ${body.installToken}` } }), env)).status).toBe(200);
    expect((await handle(req('/v1/backups', { headers: { authorization: `Bearer ${r.installToken}` } }), env)).status).toBe(200);
  });
  it('by recovery code (case/format tolerant) returns rc blob', async () => {
    const env = makeEnv();
    await register(env);
    const res = await handle(post('/v1/recover', { recoveryCode: 'liga abcd efgh jklm' }), env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).keyBlobRc).toBe('rcblob');
  });
  it('404 for unknown, 400 for empty, strict rate limit', async () => {
    const env = makeEnv();
    expect((await handle(post('/v1/recover', { hwId: 'nope' }), env)).status).toBe(404);
    expect((await handle(post('/v1/recover', { recoveryCode: 'LIGA-AAAA-BBBB-CCCC' }), env)).status).toBe(404);
    expect((await handle(post('/v1/recover', {}), env)).status).toBe(400);
    let last = 0;
    for (let i = 0; i < RATE.recover.limit + 1; i++) last = (await handle(post('/v1/recover', { hwId: 'x' }, '7.7.7.7'), env)).status;
    expect(last).toBe(429);
  });
});

describe('admin', () => {
  const adm = (path: string, init: RequestInit = {}, token = 'admin-secret-token-0123456789abcdef-long') =>
    req(path, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers as any) } });

  it('requires the admin token', async () => {
    const env = makeEnv();
    expect((await handle(req('/admin/api/installs'), env)).status).toBe(401);
    expect((await handle(adm('/admin/api/installs', {}, 'wrong'), env)).status).toBe(401);
    expect((await handle(adm('/admin/api/installs'), makeEnv({ ADMIN_TOKEN: undefined })), ).status).toBe(500);
    expect(await safeEqual('abc', 'abc')).toBe(true);
    expect(await safeEqual('abc', 'abd')).toBe(false);
  });
  it('lists, decrypts recovery code, renames, deletes', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    await put(env, body.installToken, 'x.zip.enc', new Uint8Array(CHUNK_BYTES + 5).fill(7));
    expect(await chunkCount(env)).toBe(2);
    const list: any = await (await handle(adm('/admin/api/installs'), env)).json();
    expect(list.installs[0]).toMatchObject({ id: INSTALL, venueName: 'Gym A', backupCount: 1, totalSize: CHUNK_BYTES + 5, hasHwId: true });
    const rc: any = await (await handle(adm(`/admin/api/installs/${INSTALL}/recovery-code`), env)).json();
    expect(rc.recoveryCode).toBe(CODE);
    expect((await handle(adm(`/admin/api/installs/${INSTALL}`, { method: 'PATCH', body: JSON.stringify({ venueName: 'Court 2' }) }), env)).status).toBe(200);
    expect(((await (await handle(adm('/admin/api/installs'), env)).json()) as any).installs[0].venueName).toBe('Court 2');
    expect((await handle(adm(`/admin/api/installs/${INSTALL}`, { method: 'DELETE' }), env)).status).toBe(200);
    expect(await chunkCount(env)).toBe(0);
    expect(((await (await handle(adm('/admin/api/installs'), env)).json()) as any).installs).toHaveLength(0);
    expect((await handle(adm(`/admin/api/installs/${INSTALL}/recovery-code`), env)).status).toBe(404);
  });
  it('serves the portal without innerHTML', async () => {
    const env = makeEnv();
    const res = await handle(req('/admin'), env);
    const html = await res.text();
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(html).toContain('sessionStorage');
    expect(html).not.toContain('innerHTML');
    expect(normalizeRecoveryCode('ligaabcdefghjklm')).toBe(CODE);
  });
});

describe('security hardening', () => {
  const SECOND = '99999999-2222-4333-8444-555555555555';
  const HW = 'AAAAAAAA-1111-2222-3333-444444444444';
  const ADMIN = 'admin-secret-token-0123456789abcdef-long';
  const bearer = (t: string) => ({ headers: { authorization: `Bearer ${t}` } });

  it('hwId recovery: an older install with backups wins over a later attacker', async () => {
    const env = makeEnv();
    const orig = await register(env);
    await put(env, orig.body.installToken, 'good.zip.enc', new Uint8Array([1]));
    const atk = await register(env, { installId: SECOND, recoveryCode: 'LIGA-WXYZ-2345-6789', venueName: 'Evil' });
    expect(atk.res.status).toBe(201);
    await put(env, atk.body.installToken, 'evil.zip.enc', new Uint8Array([6]), new Date(Date.now() + 5000));
    const r: any = await (await handle(post('/v1/recover', { hwId: HW }), env)).json();
    expect(r.installId).toBe(INSTALL);
    expect(r.venueName).toBe('Gym A');
  });
  it('recovery by code returns venue + lastBackupAt too', async () => {
    const env = makeEnv();
    await register(env);
    const r: any = await (await handle(post('/v1/recover', { recoveryCode: CODE }), env)).json();
    expect(r.venueName).toBe('Gym A');
    expect('lastBackupAt' in r).toBe(true);
  });
  it('caps tokens per install, evicting never-used oldest first, never one used within 24h', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const t0 = new Date('2026-03-01T00:00:00Z').getTime();
    await handle(req('/v1/backups', bearerH(body.installToken)), env, new Date(t0)); // live token now "used"
    const minted: string[] = [];
    for (let i = 0; i < MAX_TOKENS_PER_INSTALL + 3; i++) {
      const res = await handle(post('/v1/recover', { recoveryCode: CODE, adopt: true }), env, new Date(t0 + (i + 1) * 1000));
      if (res.status === 200) minted.push(((await res.json()) as any).installToken);
    }
    const c: any = await env.DB.prepare('SELECT COUNT(*) AS c FROM install_tokens WHERE install_id = ?').bind(INSTALL).first();
    expect(c.c).toBe(MAX_TOKENS_PER_INSTALL);
    // the live (recently used) token survived every eviction
    expect((await handle(req('/v1/backups', bearerH(body.installToken)), env, new Date(t0 + 20_000))).status).toBe(200);
    // the newest minted tokens survived, the oldest never-used were evicted
    expect((await handle(req('/v1/backups', bearerH(minted[minted.length - 1])), env, new Date(t0 + 20_000))).status).toBe(200);
    expect((await handle(req('/v1/backups', bearerH(minted[0])), env, new Date(t0 + 20_000))).status).toBe(401);
  });
  it('refuses to mint (429) when every token was used in the last 24h', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const t0 = new Date('2026-03-01T00:00:00Z').getTime();
    const toks = [body.installToken];
    for (let i = 1; i < MAX_TOKENS_PER_INSTALL; i++) toks.push(await adoptTok(env, { recoveryCode: CODE }));
    for (const t of toks) await handle(req('/v1/backups', bearerH(t)), env, new Date(t0));
    const res = await handle(post('/v1/recover', { recoveryCode: CODE, adopt: true }), env, new Date(t0 + 60_000));
    expect(res.status).toBe(429);
    for (const t of toks) expect((await handle(req('/v1/backups', bearerH(t)), env, new Date(t0 + 60_000))).status).toBe(200);
  });
  it('hwId recovery prefers the install that has backups over newer empty re-registrations', async () => {
    const env = makeEnv();
    const first = await register(env);
    await put(env, first.body.installToken, 'x.zip.enc', new Uint8Array([9]));
    await register(env, { installId: SECOND, recoveryCode: 'LIGA-WXYZ-2345-6789', venueName: 'Re-registered' });
    const r: any = await (await handle(post('/v1/recover', { hwId: HW }), env)).json();
    expect(r.installId).toBe(INSTALL);
    expect(r.backups).toHaveLength(1);
  });
  it('multi-chunk backup (1.3 MB) round-trips byte for byte; failed upload leaves nothing', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const data = new Uint8Array(CHUNK_BYTES * 2 + 12345);
    for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, Math.min(i + 65536, data.length)));
    expect((await put(env, body.installToken, 'big.zip.enc', data)).status).toBe(201);
    expect(await chunkCount(env, 'big.zip.enc')).toBe(3);
    const dl = await handle(req('/v1/backups/big.zip.enc', bearerH(body.installToken)), env);
    expect(dl.headers.get('content-length')).toBe(String(data.length));
    const got = new Uint8Array(await dl.arrayBuffer());
    expect(got.length).toBe(data.length);
    expect(Buffer.compare(Buffer.from(got), Buffer.from(data))).toBe(0);
    // overwrite with a smaller body: stale chunks are gone
    expect((await put(env, body.installToken, 'big.zip.enc', new Uint8Array([1, 2, 3]))).status).toBe(201);
    expect(await chunkCount(env, 'big.zip.enc')).toBe(1);
    // bad sha: nothing written
    expect((await put(env, body.installToken, 'bad.zip.enc', data, new Date(), 'a'.repeat(64))).status).toBe(422);
    expect(await chunkCount(env, 'bad.zip.enc')).toBe(0);
  });
  it('prune and admin delete remove multi-chunk data', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    for (let i = 0; i < KEEP_BACKUPS + 1; i++) {
      await put(env, body.installToken, `m${String(i).padStart(2, '0')}.zip.enc`, new Uint8Array(CHUNK_BYTES + 1).fill(i + 1), new Date(Date.UTC(2026, 0, 1, 0, i)));
    }
    expect(await chunkCount(env)).toBe(KEEP_BACKUPS * 2);
    expect(await chunkCount(env, 'm00.zip.enc')).toBe(0);
    const del = await handle(req(`/admin/api/installs/${INSTALL}`, { method: 'DELETE', headers: { authorization: 'Bearer ' + ADMIN } }), env);
    expect(del.status).toBe(200);
    expect(await chunkCount(env)).toBe(0);
  });
  it('needs HASH_PEPPER and long RC_ENC_KEY', async () => {
    expect((await register(makeEnv({ HASH_PEPPER: undefined }))).res.status).toBe(503);
    expect((await register(makeEnv({ RC_ENC_KEY: 'short' }))).res.status).toBe(503);
    await expect(encryptSecret('x', 'short')).rejects.toThrow();
    const k = 'k'.repeat(32);
    expect(await decryptSecret(await encryptSecret('hello', k), k)).toBe('hello');
  });
  it('hashes differ with different peppers', async () => {
    expect(await hmacHex('a'.repeat(32), 'x')).not.toBe(await hmacHex('b'.repeat(32), 'x'));
  });
  it('collapses IPv6 to /64 for rate limiting', async () => {
    expect(ipKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(ipKey('2001:db8:1:2::1'));
    expect(ipKey('2001:db8:1:3::1')).not.toBe(ipKey('2001:db8:1:2::1'));
    expect(ipKey('1.2.3.4')).toBe('1.2.3.4');
    expect(ipKey('::ffff:1.2.3.4')).toBe('1.2.3.4');
    expect(ipKey('::FFFF:102:304')).toBe('1.2.3.4');
    expect(ipKey('0:0:0:0:0:ffff:1.2.3.4')).toBe('1.2.3.4');
    const env = makeEnv();
    let last = 0;
    for (let i = 0; i < RATE.register.limit + 1; i++) last = (await handle(post('/v1/register', { bad: 1 }, `2001:db8:5:6:${i}::${i}`), env)).status;
    expect(last).toBe(429);
  });
  it('enforces a global daily register cap', async () => {
    const env = makeEnv({ DAILY_REGISTER_CAP: '2' });
    const ids = ['aaaaaaaa', 'bbbbbbbb', 'cccccccc'].map(c => `${c}-2222-4333-8444-555555555555`);
    const codes = ['LIGA-AAAA-BBBB-CCCC', 'LIGA-DDDD-EEEE-FFFF', 'LIGA-GGGG-HHHH-JJJJ'];
    const st: number[] = [];
    for (let i = 0; i < 3; i++) st.push((await register(env, { installId: ids[i], recoveryCode: codes[i], hwId: null, keyBlobHw: null })).res.status);
    expect(st).toEqual([201, 201, 429]);
  });
  it('daily register cap is reserved atomically under concurrency', async () => {
    const env = makeEnv({ DAILY_REGISTER_CAP: '3' });
    const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => register(env, {
      installId: `${String(i).padStart(8, '0')}-2222-4333-8444-555555555555`, recoveryCode: `LIGA-${'ABCDEFGH'[i].repeat(4)}-2345-6789`, hwId: null, keyBlobHw: null })));
    expect(rs.filter(x => x.res.status === 201)).toHaveLength(3);
    expect(rs.filter(x => x.res.status === 429)).toHaveLength(5);
  });
  it('purges expired rate_limit rows on each call', async () => {
    const env = makeEnv();
    await env.DB.prepare('INSERT INTO rate_limits (bucket, window, count, expires_at) VALUES (?, 1, 1, 10)').bind('old').run();
    await handle(post('/v1/recover', {}), env);
    expect(await env.DB.prepare("SELECT 1 FROM rate_limits WHERE bucket = 'old'").first()).toBeNull();
  });
  it('enforces per-install storage quota with 413 quota_exceeded', async () => {
    const env = makeEnv({ MAX_INSTALL_BYTES: '10' });
    const { body } = await register(env);
    expect((await put(env, body.installToken, 'a.zip.enc', new Uint8Array(6))).status).toBe(201);
    const r = await put(env, body.installToken, 'b.zip.enc', new Uint8Array(6));
    expect(r.status).toBe(413);
    expect(((await r.json()) as any).error).toBe('quota_exceeded');
    expect((await put(env, body.installToken, 'a.zip.enc', new Uint8Array(9))).status).toBe(201);
  });
  it('PUT without a valid Content-Length gets 411', async () => {
    const env = makeEnv();
    const { body } = await register(env);
    const data = new Uint8Array([1]);
    const base = { authorization: `Bearer ${body.installToken}`, 'x-backup-sha256': await sha256Hex(data) };
    expect((await handle(req('/v1/backups/a.zip.enc', { method: 'PUT', body: data, headers: base }), env)).status).toBe(411);
    expect((await handle(req('/v1/backups/a.zip.enc', { method: 'PUT', body: data, headers: { ...base, 'content-length': 'abc' } }), env)).status).toBe(411);
  });
  it('admin: frame headers, failed-auth rate limit, short token refused', async () => {
    const env = makeEnv();
    const page = await handle(req('/admin'), env);
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    let last = 0;
    for (let i = 0; i < RATE.adminFail.limit + 1; i++) {
      last = (await handle(req('/admin/api/installs', { ip: '8.8.8.8', ...bearer('wrong') }), env)).status;
    }
    expect(last).toBe(429);
    expect((await handle(req('/admin/api/installs', { ip: '8.8.4.4', ...bearer(ADMIN) }), env)).status).toBe(200);
    const short = await handle(req('/admin/api/installs', bearer('short')), makeEnv({ ADMIN_TOKEN: 'short' }));
    expect(short.status).toBe(500);
    expect(((await short.json()) as any).error).toBe('admin not configured');
  });
  it('malformed percent-encoding returns 400', async () => {
    const env = makeEnv();
    expect((await handle(req('/v1/backups/%E0%A4%A', { method: 'GET' }), env)).status).toBe(400);
    expect((await handle(req('/admin/api/installs/%E0%A4%A', bearer(ADMIN)), env)).status).toBe(400);
  });
});
