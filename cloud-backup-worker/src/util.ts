const enc = new TextEncoder();

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export function b64encode(buf: Uint8Array): string {
  let s = '';
  for (const x of buf) s += String.fromCharCode(x);
  return btoa(s);
}

export function b64decode(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256Hex(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? enc.encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

export function randomToken(bytes = 32): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return toHex(b);
}

/** Constant-time string compare (compares SHA-256 digests so length does not leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Unambiguous alphabet: no 0/O/1/I
export const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RC_PATTERN = /^LIGA-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

export function normalizeRecoveryCode(input: string): string {
  const raw = String(input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('LIGA') ? raw.slice(4) : raw;
  if (body.length !== 12) return String(input).trim().toUpperCase();
  return `LIGA-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export const MIN_SECRET_LEN = 32;

/** HMAC-SHA256(pepper, data) as hex. Used for recovery_hash and hw_hash so a DB leak cannot be brute-forced offline. */
export async function hmacHex(pepper: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

/** Rate-limit key: IPv6 addresses collapse to their /64 prefix so one host cannot rotate through its whole range. */
export function ipKey(ip: string): string {
  if (!ip.includes(':')) return ip;
  let a = ip.toLowerCase().split('%')[0];
  // IPv4-mapped IPv6 (::ffff:1.2.3.4 or ::ffff:0102:0304) is the same host as the embedded IPv4.
  const mapped = /^(?:0{0,4}:){0,5}ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a) ?? null;
  if (mapped) return mapped[1];
  const mappedHex = /^(?:0{0,4}:){0,5}ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (v4) a = a.slice(0, a.length - v4[1].length) + '0:0';
  const [head, tail] = a.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail ? tail.split(':') : [];
  const fill = tail === undefined ? [] : Array(Math.max(0, 8 - h.length - t.length)).fill('0');
  const groups = [...h, ...fill, ...t].slice(0, 4).map(g => g.replace(/^0+(?=.)/, ''));
  return groups.join(':') + '::/64';
}

async function aesKey(secret: string): Promise<CryptoKey> {
  if (secret.length < MIN_SECRET_LEN) throw new Error('secret too short');
  const ikm = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('ligacontrol-rc-salt-v1'), info: enc.encode('ligacontrol-rc-aes-gcm-v1') },
    ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** AES-GCM; output = base64(iv(12) || ciphertext+tag) */
export async function encryptSecret(plain: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(plain)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0);
  out.set(ct, 12);
  return b64encode(out);
}

export async function decryptSecret(blob: string, secret: string): Promise<string> {
  const all = b64decode(blob);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(secret), all.slice(12));
  return new TextDecoder().decode(pt);
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
