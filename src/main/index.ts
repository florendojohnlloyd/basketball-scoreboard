/**
 * Main process entry point — LigaControl V17.11
 *
 * Bootstrap order:
 *  1. GameStore        (with undo stack + event log)
 *  2. ClockEngine
 *  3. WindowManager
 *  4. PresetStore
 *  5. LigaStore
 *  6. AutosaveStore
 *  7. AuditStore
 *  8. IpcRouter
 *  9. AutoUpdater (checks for updates from GitHub)
 */

import { app, powerMonitor, protocol, net, dialog, Menu, ipcMain, safeStorage } from 'electron';
import { createVolleyLinkServer, registerVolleyLinkIpc, type VolleyLinkServer } from './volleyLinkServer';
import { randomUUID } from 'crypto';
import { createGameStore } from './gameStore';
import { createClockEngine } from './clockEngine';
import { createWindowManager } from './windowManager';
import { createPresetStore } from './presetStore';
import { createLigaStore } from './ligaStore';
import { createAutosaveStore } from './autosaveStore';
import { createIpcRouter } from './ipcRouter';
import { createAuditStore } from './auditStore';
import { createRoleStore } from './roleStore';
import { createBackupService, applyPendingRestore } from './backupService';
import { createAutoBackupManager, offerFreshInstallRestore, type AutoBackupManager } from './autoBackup';
import { createDriveLister } from './usbBackup';
import { createCloudBackup, type CloudBackupManager } from './cloudBackup';
import { CLOUD_BACKUP_ENDPOINT } from '../shared/cloudConfig';
import { createOverlayServer } from './overlayServer';
import { createBracketEngine } from './bracketEngine';
import { createOfflineSyncService } from './offlineSyncService';
import { createMobileViewerServer } from './mobileViewerServer';
import { createRemoteStatsServer, type RemoteStatsServer } from './remoteStatsServer';
import { createRemoteStatsSettings } from './remoteStatsSettings';
import { createApiKeyStore } from './apiKeyStore';
import { createApiServer } from './apiServer';
import { createSocialShareService } from './socialShareService';
import { relayBridgeServer } from './relayBridgeServer';
import { initAutoUpdater } from './autoUpdater';
import { SCOREBOARD_EVENT } from '../shared/types';
import type { GameState, GameLogRecord } from '../shared/types';

protocol.registerSchemesAsPrivileged([{
  scheme: 'local-file',
  privileges: { secure: true, supportFetchAPI: true, corsEnabled: false },
}]);

let clockEngineInstance:  ReturnType<typeof createClockEngine>  | null = null;
let windowManagerInstance: ReturnType<typeof createWindowManager> | null = null;
let autosaveInstance:      ReturnType<typeof createAutosaveStore> | null = null;
let offlineSyncInstance:   ReturnType<typeof createOfflineSyncService> | null = null;
let socialShareInstance:   ReturnType<typeof createSocialShareService> | null = null;
let remoteStatsInstance: RemoteStatsServer | undefined;
let autoBackupInstance: AutoBackupManager | undefined;
let cloudBackupInstance: CloudBackupManager | undefined;
// One shared drive lister (cached 15 s) for the startup restore check and the manager
const driveLister = createDriveLister();

// A restore stages Local Storage / audit.db; put them in place before Chromium/SQLite open them.
try { applyPendingRestore(app.getPath('userData')); } catch (err) { console.warn('[LigaControl] pending restore failed:', (err as Error).message); }

// Custom URL scheme used for the OAuth authorization-code callback (Requirement 35).
const OAUTH_SCHEME = 'ligacontrol';

/** Forward a `ligacontrol://oauth-callback` URL (from argv or open-url) to the service. */
function handleOAuthCallbackUrl(url: string | undefined): void {
  if (!url || !url.startsWith(`${OAUTH_SCHEME}://`)) return;
  try {
    void socialShareInstance?.handleOAuthCallback(url);
  } catch (err) {
    console.warn('[LigaControl] OAuth callback handling failed:', (err as Error).message);
  }
}

function bootstrap(): void {
  // Disable default menu bar across the app (File, Edit, View, Window, Help)
  Menu.setApplicationMenu(null);

  // ── Check for autosave / crash recovery ──
  const autosaveStore = createAutosaveStore();
  autosaveInstance = autosaveStore;
  const savedState = autosaveStore.read();

  // 1. GameStore — restore from autosave if found
  let initialState = savedState ?? undefined;
  // Always clear timeout from autosave — timeouts are live-only, don't persist
  if (initialState?.timeout) {
    initialState = { ...initialState, timeout: null };
  }
  // Ensure new fields exist in restored state
  if (initialState && !initialState.sponsorLogos) {
    initialState = { ...initialState, sponsorLogos: [] };
  }
  if (initialState && !initialState.periodSnapshots) {
    initialState = { ...initialState, periodSnapshots: [] };
  }
  if (initialState && initialState.showPhotosOnScoreboard === undefined) {
    initialState = { ...initialState, showPhotosOnScoreboard: false };
  }
  // Patch missing timeout half-tracking fields from old saves
  if (initialState) {
    const currentState = initialState;
    const patchTeam = (team: any) => {
      const existing = team?.timeouts || {};
      return {
        ...team,
        timeouts: {
          ...existing,
          firstHalfUsed: existing.firstHalfUsed ?? 0,
          secondHalfUsed: existing.secondHalfUsed ?? 0,
          overtimeUsed: existing.overtimeUsed ?? 0,
        },
      };
    };
    initialState = { ...currentState, home: patchTeam(currentState.home), away: patchTeam(currentState.away) };
  }
  // Clock engine is not running after a restart: never restore a "running" clock.
  if (initialState) {
    initialState = {
      ...initialState,
      gameClock: { ...initialState.gameClock, running: false },
      shotClock: { ...initialState.shotClock, running: false },
    };
  }
  const gameStore = createGameStore(initialState);

  // 2. ClockEngine
  let broadcastFn: ((prev: GameState, next: GameState) => void) = () => { /* noop */ };
  let clockEngineRef: ReturnType<typeof createClockEngine> | null = null;

  const clockEngine = createClockEngine((cmd) => {
    const prev = gameStore.getState();
    const next = gameStore.dispatch(cmd);
    broadcastFn(prev, next);
    autosaveStore.schedule(next);

    // Detect timeout expired — timeout was running, now stopped
    if (cmd.type === 'TIMEOUT_TICK' && prev.timeout?.running && next.timeout && !next.timeout.running) {
      // Stop the timeout timer
      clockEngineRef?.stopTimeoutClock();
      // Timeout-end buzzer (ipcRouter only sees renderer-sent commands, not engine ticks)
      try {
        const evt = { type: 'BUZZER_TIMEOUT_END' };
        const cpWin = windowManager.getControlPanelWindow();
        const statsWin = windowManager.getStatsControlWindow();
        if (cpWin && !cpWin.isDestroyed()) cpWin.webContents.send(SCOREBOARD_EVENT, evt);
        if (statsWin && !statsWin.isDestroyed()) statsWin.webContents.send(SCOREBOARD_EVENT, evt);
        if (remoteStatsServerInstance?.isRunning()) remoteStatsServerInstance.broadcastEvent(evt);
      } catch { /* buzzer event must never break the tick */ }
      // Clear timeout state
      const cleared = gameStore.dispatch({ type: 'END_TIMEOUT' });
      broadcastFn(next, cleared);
    }
  });
  clockEngineRef = clockEngine;
  // Stop clocks cleanly on system suspend so state and engine agree.
  try {
    powerMonitor.on('suspend', () => {
      const prev = gameStore.getState();
      clockEngine.stopGameClock();
      clockEngine.stopShotClock();
      if (!prev.gameClock.running && !prev.shotClock.running) return;
      const next = gameStore.dispatch({ type: 'STOP_GAME_CLOCK' });
      broadcastFn(prev, next);
      autosaveStore.schedule(next);
    });
  } catch (err) {
    console.warn('[LigaControl] powerMonitor unavailable:', (err as Error).message);
  }
  clockEngineInstance = clockEngine;

  // 3. WindowManager
  const windowManager = createWindowManager();
  windowManagerInstance = windowManager;
  windowManager.createWindows();

  // 9. Auto-Updater (checks for updates from GitHub)
  const controlPanel = windowManager.getControlPanelWindow();
  if (controlPanel) {
    initAutoUpdater(controlPanel);
  }

  // 4. PresetStore
  const presetStore = createPresetStore(windowManager.getControlPanelWindow());

  // 5. LigaStore
  const ligaStore = createLigaStore();

  // 6. AuditStore (gracefully handles missing native modules)
  let auditStore: any;
  try {
    auditStore = createAuditStore(
      undefined,
      () => windowManager.getControlPanelWindow(),
    );
  } catch (err) {
    console.warn('[LigaControl] AuditStore creation failed:', (err as Error).message);
    auditStore = { log() {}, query() { return [] }, purgeOldEntries() { return 0 }, getRecentEntries() { return [] }, close() {} };
  }

  // 6b. RoleStore (Requirement 28)
  let roleStore: ReturnType<typeof createRoleStore> | undefined;
  try {
    roleStore = createRoleStore();
  } catch (err) {
    console.warn('[LigaControl] RoleStore creation failed:', (err as Error).message);
  }

  // 6c. BackupService (Requirement 29)
  let backupServiceInstance: ReturnType<typeof createBackupService> | undefined;
  try {
    backupServiceInstance = createBackupService({
      userDataPath: app.getPath('userData'),
      appVersion: app.getVersion(),
      getControlPanelWindow: () => windowManager.getControlPanelWindow(),
      dialog,
      app,
    });
  } catch (err) {
    console.warn('[LigaControl] BackupService creation failed:', (err as Error).message);
  }

  // 6c-2. Automatic off-PC backup (OneDrive folder): after games, on start (>24h), on quit.
  if (backupServiceInstance) {
    const bs = backupServiceInstance;
    autoBackupInstance = createAutoBackupManager({
      userDataPath: app.getPath('userData'),
      createBackup: (dest) => bs.createBackup(dest),
      getDocumentsPath: () => app.getPath('documents'),
      listDrives: driveLister,
      showMessageBox: (o) => dialog.showMessageBox(o),
      restore: (p) => bs.restoreFromArchive(p, { skipConfirm: true }),
      isClockRunning: () => gameStore.getState().gameClock.running,
      sendEvent: (payload) => {
        const w = windowManager.getControlPanelWindow();
        if (w && !w.isDestroyed()) w.webContents.send(SCOREBOARD_EVENT, payload);
      },
    });
    autoBackupInstance.start(); // hot-plug polling for backup USBs
    // Phase 2: encrypted cloud copy of every auto backup (silently inert until the endpoint is configured; queued while offline).
    cloudBackupInstance = createCloudBackup({ userDataPath: app.getPath('userData'), endpoint: CLOUD_BACKUP_ENDPOINT, appVersion: app.getVersion(), safeStorage });
    const cloudRef = cloudBackupInstance;
    autoBackupInstance.addBackupCreatedListener((zipPath) => cloudRef.onBackupCreated(zipPath));
    cloudRef.start();
    const startupTimer = setTimeout(() => { void autoBackupInstance?.checkOnStartup(); }, 30_000);
    startupTimer.unref?.();
  }

  // 6d. OverlayServer (Requirement 33 / 9.x)
  // Wire RTMP + port-conflict events to the Control Panel so the Live Streaming
  // panel and status bar can react (Requirement 33.5, 33.6, 33.7, Task 72).
  const sendOverlayEvent = (event: { type: string; [k: string]: unknown }): void => {
    const cpWin = windowManager.getControlPanelWindow();
    if (cpWin && !cpWin.isDestroyed()) {
      cpWin.webContents.send(SCOREBOARD_EVENT, event);
    }
  };
  const overlayServer = createOverlayServer({
    onPortConflict: (port: number) => {
      sendOverlayEvent({ type: 'OVERLAY_PORT_CONFLICT', port });
    },
    rtmpEvents: {
      onStatusUpdate: (status) => sendOverlayEvent({ type: 'RTMP_STATUS_UPDATE', status }),
      onReconnectAttempt: (attempt, maxAttempts) =>
        sendOverlayEvent({ type: 'RTMP_RECONNECT_ATTEMPT', attempt, maxAttempts }),
      onFailed: () => sendOverlayEvent({ type: 'RTMP_FAILED' }),
      onError: (message) => sendOverlayEvent({ type: 'RTMP_ERROR', message }),
    },
  });

  // 6d-2. OfflineSyncService (Requirement 30)
  let offlineSyncServiceInstance: ReturnType<typeof createOfflineSyncService> | undefined;
  try {
    offlineSyncServiceInstance = createOfflineSyncService({
      getControlPanelWindow: () => windowManager.getControlPanelWindow(),
      pollIntervalMs: 10_000,
      replayDelayMs: 30_000,
      retryIntervalMs: 60_000,
      maxRetries: 3,
      cloudSyncEnabled: false, // disabled by default; toggled when CloudSyncService configures it
    });
    offlineSyncInstance = offlineSyncServiceInstance;
  } catch (err) {
    console.warn('[LigaControl] OfflineSyncService creation failed:', (err as Error).message);
  }

  // 6e. BracketEngine (Requirements 1–10)
  let bracketEngineInstance: ReturnType<typeof createBracketEngine> | undefined;
  try {
    bracketEngineInstance = createBracketEngine({ ligaStore, overlayServer });
    // Wire the overlay server's bracket-state getter so new WS clients receive
    // the current in-progress bracket immediately upon connection (Requirement 9.3).
    // Scans all ligas to find the first in-progress tournament.
    overlayServer.setBracketStateGetter(() => {
      if (!bracketEngineInstance) return null;
      try {
        const ligas = ligaStore.listLigas();
        for (const liga of ligas) {
          const active = bracketEngineInstance.getActiveTournament(liga.id);
          if (active) {
            return bracketEngineInstance.getFullBracketPayload(active.id);
          }
        }
      } catch {
        // Bracket state getter failure must never crash the overlay server
      }
      return null;
    });
  } catch (err) {
    console.warn('[LigaControl] BracketEngine creation failed:', (err as Error).message);
  }

  // 6f. MobileViewerServer (Requirement 36) — live mobile scores page + QR code.
  // Port conflicts are surfaced to the Control Panel via MOBILE_VIEWER_PORT_CONFLICT.
  let mobileViewerServerInstance: ReturnType<typeof createMobileViewerServer> | undefined;
  try {
    mobileViewerServerInstance = createMobileViewerServer({
      onPortConflict: (port: number) => {
        const cpWin = windowManager.getControlPanelWindow();
        if (cpWin && !cpWin.isDestroyed()) {
          cpWin.webContents.send(SCOREBOARD_EVENT, { type: 'MOBILE_VIEWER_PORT_CONFLICT', port });
        }
      },
    });
  } catch (err) {
    console.warn('[LigaControl] MobileViewerServer creation failed:', (err as Error).message);
  }

  // 6f-2. RemoteStatsServer — Monitor 2 (Stats Control) served to a browser on the LAN.
  // Settings (enabled / port / PIN) persist via electron-store; the server object
  // is wrapped so every start / stop / PIN change made from Settings is remembered.
  let remoteStatsServerInstance: RemoteStatsServer | undefined;
  let remoteStatsAutoStart: (() => void) | undefined;
  try {
    const remoteSettings = createRemoteStatsSettings();
    remoteSettings.rotatePinIfDue(); // a PIN older than 24 h is replaced before the server starts
    const saved = remoteSettings.get();
    const rawRemote = createRemoteStatsServer({
      pin: saved.pin,
      onPortConflict: (port: number) => {
        const cpWin = windowManager.getControlPanelWindow();
        if (cpWin && !cpWin.isDestroyed()) {
          cpWin.webContents.send(SCOREBOARD_EVENT, { type: 'REMOTE_STATS_PORT_CONFLICT', port });
        }
      },
    });
    remoteStatsServerInstance = {
      ...rawRemote,
      async start(port: number) {
        await rawRemote.start(port);
        try { remoteSettings.setPort(port); remoteSettings.setEnabled(true); } catch { /* non-blocking */ }
      },
      async stop() {
        await rawRemote.stop();
        try { remoteSettings.setEnabled(false); } catch { /* non-blocking */ }
      },
      setPin(pin: string) {
        rawRemote.setPin(pin);
        try { remoteSettings.setPin(pin); } catch { /* non-blocking */ }
      },
    };
    remoteStatsInstance = rawRemote;
    // New PIN every 24 hours while the app stays open (checked every 10 minutes)
    setInterval(() => {
      try {
        const fresh = remoteSettings.rotatePinIfDue();
        if (!fresh) return;
        rawRemote.setPin(fresh);
        void rawRemote.getStatus().then(status => {
          const cpWin = windowManager.getControlPanelWindow();
          if (cpWin && !cpWin.isDestroyed()) cpWin.webContents.send(SCOREBOARD_EVENT, { type: 'REMOTE_STATS_STATUS_CHANGED', status });
        }).catch(() => {});
        console.log('[LigaControl] Remote Monitor 2 PIN changed (24 h rotation)');
      } catch { /* non-blocking */ }
    }, 10 * 60 * 1000).unref?.();
    if (saved.enabled) {
      remoteStatsAutoStart = () => {
        rawRemote.start(saved.port).then(
          () => console.log('[LigaControl] Remote Monitor 2 ready at ' + rawRemote.getLocalUrl() + ' (PIN ' + rawRemote.getPin() + ')'),
          (err) => console.warn('[LigaControl] Remote Monitor 2 failed to start:', (err as Error).message),
        );
      };
    }
  } catch (err) {
    console.warn('[LigaControl] RemoteStatsServer creation failed:', (err as Error).message);
  }

  // 6g. ApiKeyStore + ApiServer (Requirement 34) — local read-only REST API.
  let apiKeyStoreInstance: ReturnType<typeof createApiKeyStore> | undefined;
  let apiServerInstance: ReturnType<typeof createApiServer> | undefined;
  try {
    apiKeyStoreInstance = createApiKeyStore();

    // Aggregate all saved game logs for the current Liga (unpaginated).
    const getGameLogs = (): GameLogRecord[] => {
      try {
        const ligaId = gameStore.getState().ligaId;
        if (!ligaId) return [];
        const summaries = ligaStore.listGameLogs(ligaId);
        const records: GameLogRecord[] = [];
        for (const s of summaries) {
          try {
            records.push(ligaStore.loadGameLog(ligaId, s.id));
          } catch {
            // Skip corrupted logs rather than fail the whole request.
          }
        }
        return records;
      } catch {
        return [];
      }
    };

    apiServerInstance = createApiServer({
      getState: () => gameStore.getState(),
      getGameLogs,
      getApiKeys: () => apiKeyStoreInstance!.listActiveKeys(),
      onRequest: (audit) => {
        if (!auditStore) return;
        try {
          auditStore.append({
            id: randomUUID(),
            timestamp: audit.timestamp,
            username: audit.keyLabel || 'api',
            role: 'Viewer',
            actionType: `API_REQUEST ${audit.status}`,
            entityId: audit.path,
            previousValue: '',
            newValue: String(audit.status),
          });
        } catch { /* audit failure is non-blocking */ }
      },
      onPortConflict: (port: number) => {
        const cpWin = windowManager.getControlPanelWindow();
        if (cpWin && !cpWin.isDestroyed()) {
          cpWin.webContents.send(SCOREBOARD_EVENT, { type: 'API_PORT_CONFLICT', port });
        }
      },
    });

    // Auto-start the API server when it was previously enabled (Requirement 34.1).
    const apiCfg = apiKeyStoreInstance.getConfig();
    if (apiCfg.enabled) {
      apiServerInstance.start(apiCfg.port).catch((err) => {
        const message = (err as Error).message ?? '';
        if (/API_PORT_CONFLICT/.test(message)) {
          // onPortConflict already notified the Control Panel.
          console.warn('[LigaControl] API server port conflict on launch:', apiCfg.port);
        } else {
          console.warn('[LigaControl] API server auto-start failed:', message);
        }
      });
    }
  } catch (err) {
    console.warn('[LigaControl] ApiServer creation failed:', (err as Error).message);
  }

  // 6g. SocialShareService (Requirement 35) — OAuth 2.0 (PKCE) + social post dispatch.
  let socialShareServiceInstance: ReturnType<typeof createSocialShareService> | undefined;
  try {
    socialShareServiceInstance = createSocialShareService({
      getGameState: () => gameStore.getState(),
      getScoreboardWindow: () => windowManager.getScoreboardWindow(),
      getControlPanelWindow: () => windowManager.getControlPanelWindow(),
      appendAudit: (entry) => {
        try {
          // Real AuditStore exposes append(); the degraded fallback exposes log().
          if (typeof auditStore.append === 'function') auditStore.append(entry);
          else if (typeof auditStore.log === 'function') auditStore.log(entry);
        } catch { /* audit failure is non-blocking */ }
      },
    });
    socialShareInstance = socialShareServiceInstance;
  } catch (err) {
    console.warn('[LigaControl] SocialShareService creation failed:', (err as Error).message);
  }

  // 6b. 2-player volleyball over the LAN (login-screen mini game). Listens only while hosting.
  try {
    volleyLinkInstance = createVolleyLinkServer();
    registerVolleyLinkIpc(ipcMain, volleyLinkInstance);
  } catch (err) {
    console.warn('[LigaControl] Volleyball link failed to start:', (err as Error).message);
  }

  // 7. IpcRouter
  const ipcRouter = createIpcRouter(gameStore, clockEngine, windowManager, presetStore, ligaStore, autosaveStore, auditStore, undefined, roleStore, backupServiceInstance, bracketEngineInstance, offlineSyncServiceInstance, mobileViewerServerInstance, apiKeyStoreInstance, apiServerInstance, socialShareServiceInstance, overlayServer, remoteStatsServerInstance, autoBackupInstance, cloudBackupInstance);
  broadcastFn = ipcRouter.broadcastWithBuzzerCheck.bind(ipcRouter);
  // Start Remote Monitor 2 only after the router has wired its command/query handlers.
  remoteStatsAutoStart?.();

  // 8. Start Relay Bridge Server for Vercel Web Console (Dual Mode)
  try {
    void relayBridgeServer.start();
    relayBridgeServer.onStatusChange((status) => {
      const cpWin = windowManager.getControlPanelWindow();
      if (cpWin && !cpWin.isDestroyed()) {
        cpWin.webContents.send(SCOREBOARD_EVENT, {
          type: 'RELAY_BRIDGE_STATUS',
          connected: status.webClientsCount > 0,
          clientsCount: status.webClientsCount,
        });
      }
    });
  } catch (err) {
    console.warn('[LigaControl] RelayBridgeServer startup error:', err);
  }

  // If autosave was found, notify the control panel after it opens
  if (savedState) {
    const cpWin = windowManager.getControlPanelWindow();
    if (cpWin) {
      cpWin.webContents.once('did-finish-load', () => {
        setTimeout(() => {
          cpWin.webContents.send(SCOREBOARD_EVENT, {
            type: 'AUTOSAVE_FOUND',
            ligaName: savedState.ligaName ?? 'Unknown Liga',
          });
        }, 1000);
      });
    }
  }
}

// Register the app as the handler for the ligacontrol:// OAuth callback scheme
// (Requirement 35). On Windows/Linux the callback arrives as an argv on a second
// launch; on macOS via the open-url event.
try {
  app.setAsDefaultProtocolClient(OAUTH_SCHEME);
} catch { /* protocol registration is best-effort */ }

// macOS delivers the callback via open-url.
app.on('open-url', (event, url) => {
  event.preventDefault();
  handleOAuthCallbackUrl(url);
});

// Windows/Linux deliver the callback as argv on a second launch. Ensure a single
// instance so the running app receives it.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const callbackArg = argv.find((a) => a.startsWith(`${OAUTH_SCHEME}://`));
    handleOAuthCallbackUrl(callbackArg);
    // Focus the Control Panel if present.
    const cp = windowManagerInstance?.getControlPanelWindow();
    if (cp && !cp.isDestroyed()) {
      if (cp.isMinimized()) cp.restore();
      cp.focus();
    }
  });
}

app.whenReady().then(async () => {
  protocol.handle('local-file', (request) => {
    const filePath = decodeURIComponent(request.url.replace(/^local-file:\/\/\//, ''));
    // Convert to file:// URL and use net.fetch which handles range requests properly
    const fileUrl = `file:///${filePath.replace(/\\/g, '/')}`;
    return net.fetch(fileUrl, {
      headers: request.headers,
    });
  });

  try {
    const ud = app.getPath('userData');
    const probe = createBackupService({ userDataPath: ud, appVersion: app.getVersion(), dialog, app });
    const probeMgr = createAutoBackupManager({ userDataPath: ud, createBackup: () => Promise.resolve(), getDocumentsPath: () => app.getPath('documents'), listDrives: driveLister });
    const probeCloud = createCloudBackup({ userDataPath: ud, endpoint: CLOUD_BACKUP_ENDPOINT, appVersion: app.getVersion(), safeStorage });
    const locations = await probeMgr.getRestoreLocations();
    const restored = await offerFreshInstallRestore({
      userDataPath: ud,
      locations,
      showMessageBox: (o) => dialog.showMessageBox(o),
      restore: (p) => probe.restoreFromArchive(p, { skipConfirm: true }),
      cloudOffer: () => probeCloud.findOfferForThisPc((p) => probe.restoreFromArchive(p, { skipConfirm: true })),
    });
    if (restored) return;
  } catch (err) {
    console.warn('[LigaControl] fresh-install restore check failed:', (err as Error).message);
  }

  try {
    bootstrap();
  } catch (err) {
    console.error('[LigaControl] FATAL: bootstrap() crashed:', err);
  }

  app.on('activate', () => {
    if (windowManagerInstance) {
      const cp = windowManagerInstance.getControlPanelWindow();
      if (!cp || cp.isDestroyed()) windowManagerInstance.createWindows();
    }
  });
});

let volleyLinkInstance: VolleyLinkServer | undefined;

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

let quitBackup: 'idle' | 'running' | 'done' = 'idle';
app.on('before-quit', (event) => {
  if (quitBackup === 'running') { event.preventDefault(); return; }
  if (quitBackup === 'idle' && autoBackupInstance) {
    // Flush the autosave so it is in the backup, then run a bounded (10 s) quit backup.
    if (autosaveInstance) { try { autosaveInstance.dispose(); } catch { /* ignore */ } }
    event.preventDefault();
    quitBackup = 'running';
    void autoBackupInstance.runOnQuit(10_000).finally(() => { quitBackup = 'done'; app.quit(); });
    return;
  }
  void volleyLinkInstance?.stop();
  clockEngineInstance?.dispose();
  offlineSyncInstance?.dispose();
  socialShareInstance?.dispose();
  if (autosaveInstance) {
    // Flush autosave on quit if possible — best-effort
    try { autosaveInstance.dispose(); } catch { /* ignore */ }
  }
  windowManagerInstance?.dispose();
  if (remoteStatsInstance) {
    try { void remoteStatsInstance.stop(); } catch { /* ignore */ }
  }
});
