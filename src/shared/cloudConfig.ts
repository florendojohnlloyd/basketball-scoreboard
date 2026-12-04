/**
 * Cloud backup configuration - the ONE place to set after deploying the Worker.
 * Replace the placeholder with the real workers.dev (or custom domain) URL.
 * While it still contains "<" / ">" (or is empty) cloud backup stays silently disabled.
 */
export const CLOUD_BACKUP_ENDPOINT = 'https://ligacontrol-backup.fitnessexclusive-ph.workers.dev';

/** True when the endpoint is a real https URL (http allowed for localhost dev/e2e only). */
export function isCloudEndpointConfigured(url: string | null | undefined): boolean {
  if (!url || /[<>]/.test(url)) return false;
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}
