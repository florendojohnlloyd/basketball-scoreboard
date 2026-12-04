/**
 * Live end-to-end test against a running Worker (e.g. `wrangler dev --local`).
 * Skipped unless LIGA_CLOUD_E2E_URL is set (and LIGA_CLOUD_E2E_ADMIN for the admin checks).
 */
import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createCloudBackup } from '../cloudBackup';

const URL_ = process.env.LIGA_CLOUD_E2E_URL;
const ADMIN = process.env.LIGA_CLOUD_E2E_ADMIN;
const HW = '5e5e1a2b-9c3d-4e4f-8a6b-7c8d9e0f1a2b';

describe.skipIf(!URL_)('cloud backup live e2e', () => {
  it('uploads encrypted, recovers by hardware id and recovery code, bytes match', async () => {
    const d1 = mkdtempSync(join(tmpdir(), 'live1-'));
    const d2 = mkdtempSync(join(tmpdir(), 'live2-'));
    const d3 = mkdtempSync(join(tmpdir(), 'live3-'));
    try {
      const zip = Buffer.concat([Buffer.from('PK\x03\x04'), randomBytes(200_000)]);
      const zipPath = join(d1, 'scoreboard_auto_2026-12-04_10-00-00.zip');
      writeFileSync(zipPath, zip);
      const a = createCloudBackup({ userDataPath: d1, endpoint: URL_!, appVersion: '1.0.1', getHardwareId: async () => HW, getVenueName: () => 'E2E Gym' });
      a.onBackupCreated(zipPath);
      await new Promise(r => setTimeout(r, 500));
      await a.processQueue({ force: true });
      const st = await a.getStatus();
      expect(st).toMatchObject({ registered: true, pending: 0, lastResult: 'success' });
      const code = (await a.getRecoveryCode())!;

      // recover by hardware id (new PC, same hardware)
      let got: Buffer | null = null;
      const b = createCloudBackup({ userDataPath: d2, endpoint: URL_!, appVersion: '1.0.1', getHardwareId: async () => HW });
      const offer = await b.findOfferForThisPc(async p => { got = readFileSync(p); return { restored: true }; });
      expect(offer).not.toBeNull();
      expect((await offer!.restore()).restored).toBe(true);
      expect(got!.equals(zip)).toBe(true);
      expect(await b.getRecoveryCode()).toBe(code);

      // recover by recovery code on a PC with no usable hardware id
      let got2: Buffer | null = null;
      const c = createCloudBackup({ userDataPath: d3, endpoint: URL_!, appVersion: '1.0.1', getHardwareId: async () => null });
      expect((await c.restoreWithRecoveryCode(code, async p => { got2 = readFileSync(p); return { restored: true }; })).restored).toBe(true);
      expect(got2!.equals(zip)).toBe(true);

      // the old token was revoked by recovery; the adopted identity keeps uploading
      const zip2 = Buffer.concat([Buffer.from('PK\x03\x04'), randomBytes(1000)]);
      const p2 = join(d3, 'scoreboard_auto_2026-12-04_11-00-00.zip');
      writeFileSync(p2, zip2);
      c.onBackupCreated(p2);
      await new Promise(r => setTimeout(r, 500));
      await c.processQueue({ force: true });
      expect((await c.getStatus()).lastResult).toBe('success');

      if (ADMIN) {
        const res = await fetch(`${URL_}/admin/api/installs`, { headers: { authorization: `Bearer ${ADMIN}` } });
        const j = (await res.json()) as { installs: any[] };
        const mine = j.installs.find(i => i.venueName === 'E2E Gym');
        expect(mine.backupCount).toBe(2);
        const rc = (await (await fetch(`${URL_}/admin/api/installs/${mine.id}/recovery-code`, { headers: { authorization: `Bearer ${ADMIN}` } })).json()) as any;
        expect(rc.recoveryCode).toBe(code);
        const del = await fetch(`${URL_}/admin/api/installs/${mine.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ADMIN}` } });
        expect(del.status).toBe(200);
      }
    } finally {
      for (const d of [d1, d2, d3]) rmSync(d, { recursive: true, force: true });
    }
  }, 120_000);
});
