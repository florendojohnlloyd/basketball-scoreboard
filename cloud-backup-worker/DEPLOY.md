# Deploying the LigaControl cloud backup Worker

Run everything from `cloud-backup-worker/`. Nothing here is deployed yet.

This Worker runs on the Cloudflare FREE plan with Workers + D1 only (no R2, no credit card). Encrypted backups are stored
in D1 as 512 KB chunks (`backup_chunks`). Limits: 10 MB per backup (413 above), newest 10 backups per install, 150 MB per install.

1. `npm install`
2. Create the D1 database: `npx wrangler d1 create ligacontrol-backup`
   Copy the printed `database_id` into `wrangler.toml` (`REPLACE_WITH_D1_DATABASE_ID`).
3. Apply the schema (fresh DB, nothing to migrate): `npm run schema:remote`
4. Generate three DIFFERENT secrets, each at least 32 chars:
   - `openssl rand -hex 32`
   - or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. Store them as Worker secrets (paste each value when prompted):
   - `npx wrangler secret put ADMIN_TOKEN`   (admin portal bearer token; the API refuses to run if shorter than 32 chars)
   - `npx wrangler secret put RC_ENC_KEY`    (encrypts recovery codes at rest, HKDF-derived; min 32 chars)
   - `npx wrangler secret put HASH_PEPPER`   (HMAC key for recovery/hardware hashes; min 32 chars; must differ from RC_ENC_KEY)
   Keep a copy of all three in a password manager. Losing HASH_PEPPER breaks hardware-id and recovery-code lookup for every
   existing install; losing RC_ENC_KEY makes stored recovery codes unreadable in the admin portal.
6. Optional vars in `wrangler.toml` `[vars]`: `DAILY_REGISTER_CAP` (default 500), `MAX_INSTALL_BYTES` (default 157286400 = 150 MB).
7. Run tests: `npx vitest run`
8. Deploy: `npx wrangler deploy`
9. Put the resulting `https://ligacontrol-backup.<account>.workers.dev` URL into `src/shared/cloudConfig.ts` of the app.
10. Smoke test: open `/admin`, sign in with ADMIN_TOKEN; `GET /` should return `{"service":"ligacontrol-backup","ok":true}`.

Rotating HASH_PEPPER later invalidates all existing hashes; do not rotate it on a live system.
