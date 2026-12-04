// Minimal structural types for the bindings we use (avoids a @cloudflare/workers-types dependency).

export interface D1Result<T = unknown> { results?: T[]; success?: boolean; meta?: { changes?: number } }
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

export interface Env {
  DB: D1Database;
  ADMIN_TOKEN?: string;
  /** Secrets (wrangler secret put): each >= 32 chars, generate with `openssl rand -hex 32`. */
  RC_ENC_KEY?: string;
  HASH_PEPPER?: string;
  /** Optional vars (wrangler.toml [vars]). */
  DAILY_REGISTER_CAP?: string;
  MAX_INSTALL_BYTES?: string;
}
