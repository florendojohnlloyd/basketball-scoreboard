/**
 * RemoteStatsSettings — persisted configuration for the Remote Monitor 2 server
 * (enabled flag, port, PIN). Backed by electron-store so the PIN survives
 * restarts within the same day.
 *
 * The PIN changes by itself every 24 hours (PIN_MAX_AGE_MS): a PIN seen on someone's phone
 * yesterday no longer opens Monitor 2 today. Setting a PIN by hand restarts the 24 hours.
 */

import Store from 'electron-store';
import {
  DEFAULT_REMOTE_STATS_PORT,
  generateRemotePin,
  isValidRemotePin,
  isValidRemotePort,
} from './remoteStatsServer';

export interface RemoteStatsSettingsData {
  enabled: boolean;
  port: number;
  pin: string;
  /** when the current PIN was made (ms since epoch) */
  pinSetAt: number;
}

/** A PIN is replaced once it is this old. */
export const PIN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** true when a PIN made at pinSetAt must be replaced (also for a missing / future time). */
export function isPinDue(pinSetAt: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(pinSetAt) || pinSetAt <= 0 || pinSetAt > now + 60_000) return true;
  return now - pinSetAt >= PIN_MAX_AGE_MS;
}

export interface RemoteStatsSettings {
  get(): RemoteStatsSettingsData;
  setEnabled(enabled: boolean): void;
  setPort(port: number): void;
  setPin(pin: string): void;
  /** Mint a new PIN when the current one is 24 h old. Returns the new PIN, or null. */
  rotatePinIfDue(now?: number): string | null;
}

interface Schema {
  enabled: boolean;
  port: number;
  pin: string;
  pinSetAt: number;
}

export function createRemoteStatsSettings(): RemoteStatsSettings {
  const store = new Store<Schema>({
    name: 'remote-monitor2',
    defaults: { enabled: true, port: DEFAULT_REMOTE_STATS_PORT, pin: '', pinSetAt: 0 },
  });

  // First run: mint a PIN once and keep it.
  if (!isValidRemotePin(store.get('pin'))) {
    store.set('pin', generateRemotePin());
    store.set('pinSetAt', Date.now());
  }
  if (!isValidRemotePort(store.get('port'))) {
    store.set('port', DEFAULT_REMOTE_STATS_PORT);
  }

  return {
    get() {
      return { enabled: store.get('enabled'), port: store.get('port'), pin: store.get('pin'), pinSetAt: store.get('pinSetAt') };
    },
    setEnabled(enabled) {
      store.set('enabled', enabled);
    },
    setPort(port) {
      if (!isValidRemotePort(port)) throw new Error('Port must be in range 1024–65535.');
      store.set('port', port);
    },
    setPin(pin) {
      if (!isValidRemotePin(pin)) throw new Error('PIN must be 4 to 8 digits.');
      store.set('pin', pin);
      store.set('pinSetAt', Date.now());
    },
    rotatePinIfDue(now = Date.now()) {
      if (!isPinDue(store.get('pinSetAt'), now)) return null;
      const pin = generateRemotePin();
      store.set('pin', pin);
      store.set('pinSetAt', now);
      return pin;
    },
  };
}
