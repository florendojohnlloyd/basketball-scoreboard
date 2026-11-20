/**
 * Feature flags — temporary switches.
 *
 * EVENT MODE (2026-11-10): login password and the Remote Monitor 2 PIN are turned OFF.
 *  - Control Panel shows a PLAY button instead of the username/password form. Pressing it
 *    opens the app as an Admin operator.
 *  - Remote Monitor 2 (phone/tablet via IP) connects without asking for a PIN.
 *
 * To bring login + PIN back: set both flags to `false` and rebuild (`npm run build:win`).
 * Nothing was deleted: the full login screen, accounts and PIN code are still in place.
 * Original copies of the touched files: backup/login-pin-2026-11-10/
 */

/** true = no password; the login screen is a single PLAY button. */
export const AUTH_DISABLED = true

/** true = Remote Monitor 2 browsers connect without the PIN. */
export const REMOTE_PIN_DISABLED = true

/** Name shown in the app / audit log for the PLAY-button operator. */
export const QUICK_START_USER = { id: 'event-operator', username: 'operator', role: 'Admin' as const }
