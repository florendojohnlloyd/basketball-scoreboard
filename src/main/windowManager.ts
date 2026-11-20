/**
 * WindowManager — creates and positions the Control Panel and Scoreboard Display
 * BrowserWindow instances, handles multi-monitor management, display change events,
 * heartbeat monitoring, and persists window bounds via electron-store.
 */

import { BrowserWindow, screen, shell } from 'electron';
import { join } from 'path';
import Store from 'electron-store';
import { SCOREBOARD_EVENT } from '@shared/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PersistedBounds {
  controlPanel?: WindowBounds;
  scoreboard?: WindowBounds;
}

interface WindowManagerState {
  controlPanelWindow: BrowserWindow | null;
  scoreboardWindow: BrowserWindow | null;
  shotClockWindow: BrowserWindow | null;
  statsControlWindow: BrowserWindow | null;
  isSingleMonitor: boolean;
}

// The WindowManager interface as defined in design.md / types
export interface WindowManager {
  createWindows(): void;
  openScoreboard(): void;
  openShotClock(): void;
  openStatsControl(displayId?: number): void;
  assignStatsControlToDisplay(displayId: number): void;
  getAvailableDisplays(): Electron.Display[];
  assignScoreboardToDisplay(displayId: number): void;
  onDisplayAdded(handler: (display: Electron.Display) => void): void;
  onDisplayRemoved(handler: (display: Electron.Display) => void): void;
  getControlPanelWindow(): BrowserWindow | null;
  getScoreboardWindow(): BrowserWindow | null;
  getShotClockWindow(): BrowserWindow | null;
  getStatsControlWindow(): BrowserWindow | null;
  isSingleMonitor: boolean;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Renderer URL helpers (electron-vite pattern)
// ---------------------------------------------------------------------------

/**
 * Resolve the URL for a named renderer entry in dev or production.
 *
 * electron-vite dev server exposes a single dev server URL, and each renderer
 * entry is served at `<devServerUrl>/<entryName>.html`.
 *
 * In production the built files are in `out/renderer/<entryName>.html`.
 */
function getRendererUrl(
  entryName: 'controlPanel' | 'scoreboard' | 'shotclock' | 'statsControl'
): { type: 'url'; value: string } | { type: 'file'; value: string } {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];

  // electron-vite sets ELECTRON_RENDERER_URL in dev mode
  if (devServerUrl) {
    // With root='src/renderer', Vite serves entries at /<entryDir>/index.html
    const url = `${devServerUrl}/${entryName}/index.html`;
    console.log(`[WindowManager] loadURL: ${url}`);
    return { type: 'url', value: url };
  }

  // Production / preview: load from built output directory
  const filePath = join(__dirname, `../renderer/${entryName}/index.html`);
  console.log(`[WindowManager] loadFile: ${filePath}`);
  return { type: 'file', value: filePath };
}

function loadRenderer(
  win: BrowserWindow,
  entryName: 'controlPanel' | 'scoreboard' | 'shotclock' | 'statsControl'
): void {
  // Support Ctrl+Shift+R / Ctrl+R / F5 reload and F12 DevTools even with removed/hidden menu
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = (input.key || '').toLowerCase();
    const isCmdOrCtrl = input.control || input.meta;
    if ((isCmdOrCtrl && key === 'r') || input.key === 'F5') {
      if (input.shift) {
        win.webContents.reloadIgnoringCache();
      } else {
        win.webContents.reload();
      }
      event.preventDefault();
      return;
    }
    if (input.key === 'F12' || (isCmdOrCtrl && input.shift && key === 'i')) {
      win.webContents.toggleDevTools();
      event.preventDefault();
      return;
    }
  });

  const resolved = getRendererUrl(entryName);
  if (resolved.type === 'url') {
    win.loadURL(resolved.value);
  } else {
    win.loadFile(resolved.value);
  }
}

// ---------------------------------------------------------------------------
// electron-store schema for persisted bounds
// ---------------------------------------------------------------------------

const boundsStore = new Store<PersistedBounds>({
  name: 'window-bounds',
  defaults: {}
});

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createWindowManager(): WindowManager {
  const state: WindowManagerState = {
    controlPanelWindow: null,
    scoreboardWindow: null,
    shotClockWindow: null,
    statsControlWindow: null,
    isSingleMonitor: false
  };

  // Heartbeat timer reference
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  // Display event handlers registered by consumers
  const displayAddedHandlers: Array<(display: Electron.Display) => void> = [];
  const displayRemovedHandlers: Array<(display: Electron.Display) => void> = [];

  // Track if screen event listeners have been registered to avoid duplicates
  let listenersRegistered = false;

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  /** Return all displays, primary first. */
  function getSortedDisplays(): Electron.Display[] {
    const primary = screen.getPrimaryDisplay();
    const all = screen.getAllDisplays();
    return [primary, ...all.filter((d) => d.id !== primary.id)];
  }

  /** Find which display contains (or is closest to) the given window bounds. */
  function getDisplayForBounds(bounds: WindowBounds): Electron.Display | null {
    const displays = screen.getAllDisplays();
    // Find first display whose bounds fully contain the window origin
    const match = displays.find((d) => {
      const { x, y, width, height } = d.bounds;
      return (
        bounds.x >= x &&
        bounds.x < x + width &&
        bounds.y >= y &&
        bounds.y < y + height
      );
    });
    return match ?? null;
  }

  /** Persist the current bounds of both windows to electron-store. */
  function persistBounds(): void {
    if (state.controlPanelWindow && !state.controlPanelWindow.isDestroyed()) {
      boundsStore.set('controlPanel', state.controlPanelWindow.getBounds());
    }
    if (state.scoreboardWindow && !state.scoreboardWindow.isDestroyed()) {
      boundsStore.set('scoreboard', state.scoreboardWindow.getBounds());
    }
  }

  /** Emit DISPLAY_DISCONNECTED to the Control Panel renderer. */
  function emitDisplayDisconnected(): void {
    if (
      state.controlPanelWindow &&
      !state.controlPanelWindow.isDestroyed() &&
      state.controlPanelWindow.webContents
    ) {
      state.controlPanelWindow.webContents.send(SCOREBOARD_EVENT, {
        type: 'DISPLAY_DISCONNECTED'
      });
    }
  }

  /** Start the 1-second heartbeat that watches the scoreboard's current display. */
  function startHeartbeat(): void {
    if (heartbeatTimer) return;

    heartbeatTimer = setInterval(() => {
      if (!state.scoreboardWindow || state.scoreboardWindow.isDestroyed()) {
        return;
      }

      const sbBounds = state.scoreboardWindow.getBounds();
      const currentDisplay = getDisplayForBounds(sbBounds);

      if (!currentDisplay) {
        // The display the scoreboard was on has disappeared
        emitDisplayDisconnected();
      }
    }, 1000);
  }

  /** Stop the heartbeat timer. */
  function stopHeartbeat(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  /** Register screen event listeners (once). */
  function ensureScreenListeners(): void {
    if (listenersRegistered) return;
    listenersRegistered = true;

    screen.on('display-added', (_event, display) => {
      // Notify consumer handlers
      for (const handler of displayAddedHandlers) {
        try {
          handler(display);
        } catch {
          // ignore handler errors
        }
      }
    });

    screen.on('display-removed', (_event, display) => {
      // Notify consumer handlers
      for (const handler of displayRemovedHandlers) {
        try {
          handler(display);
        } catch {
          // ignore handler errors
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // Public interface implementation
  // -------------------------------------------------------------------------

  function createWindows(): void {
    const preloadPath = join(__dirname, '../preload/index.js');
    const displays = getSortedDisplays();
    const primaryDisplay = displays[0];
    const hasSecondaryDisplay = displays.length > 1;
    state.isSingleMonitor = !hasSecondaryDisplay;

    // ------------------------------------------------------------------
    // Control Panel window — always maximize for best experience
    // ------------------------------------------------------------------
    const controlPanelOptions: Electron.BrowserWindowConstructorOptions = {
      width: primaryDisplay.workArea.width,
      height: primaryDisplay.workArea.height,
      x: primaryDisplay.workArea.x,
      y: primaryDisplay.workArea.y,
      minWidth: 1024,
      minHeight: 700,
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath,
        sandbox: false
      }
    };

    state.controlPanelWindow = new BrowserWindow(controlPanelOptions);
    state.controlPanelWindow.removeMenu();
    state.controlPanelWindow.maximize();

    // Handle external links (e.g., http://localhost:5000 Relay server) to open in system browser
    state.controlPanelWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http:') || url.startsWith('https:')) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    // Configure Web Serial API permissions for USB Relay hardware
    const cpSession = state.controlPanelWindow.webContents.session;
    cpSession.on('select-serial-port', (event, portList, _webContents, callback) => {
      event.preventDefault();
      console.log('[Electron Serial] Available ports for selection:', portList);

      const findRelayPort = (list: any[]): any => {
        if (!list || list.length === 0) return null;
        // 1. CH340 match (hex 1a86, dec 6790, or name string)
        const ch340 = list.find((p) => {
          const vId = String(p.vendorId || '').toLowerCase();
          const name = `${p.displayName || ''} ${p.portName || ''}`.toUpperCase();
          return vId === '1a86' || vId === '6790' || name.includes('CH340') || name.includes('1A86');
        });
        if (ch340) return ch340;

        // 2. Any USB Serial or COM port (filter out Bluetooth)
        const usbPort = list.find((p) => {
          const name = `${p.displayName || ''} ${p.portName || ''}`.toUpperCase();
          return (name.includes('USB') || name.includes('COM') || name.includes('SERIAL')) && !name.includes('BLUETOOTH');
        });
        if (usbPort) return usbPort;

        // 3. Fallback to first non-bluetooth or first port
        const nonBt = list.find((p) => !`${p.displayName || ''} ${p.portName || ''}`.toUpperCase().includes('BLUETOOTH'));
        return nonBt || list[0];
      };

      const selected = findRelayPort(portList);
      if (selected) {
        console.log('[Electron Serial] Automatically matched relay port:', selected.portName || selected.displayName, selected.portId);
        state.controlPanelWindow?.webContents.send(SCOREBOARD_EVENT, {
          type: 'SERIAL_PORT_SELECTED',
          portName: selected.portName || selected.displayName || 'USB Relay',
        });
        callback(selected.portId);
        return;
      }

      // If portList was empty initially, wait for serial-port-added
      let callbackDone = false;
      const onPortAdded = (_e: any, port: any): void => {
        if (callbackDone) return;
        callbackDone = true;
        console.log('[Electron Serial] serial-port-added received:', port);
        callback(port.portId);
      };

      cpSession.once('serial-port-added', onPortAdded as any);

      setTimeout(() => {
        if (!callbackDone) {
          callbackDone = true;
          cpSession.removeListener('serial-port-added', onPortAdded as any);
          console.warn('[Electron Serial] Timed out waiting for serial port');
          callback('');
        }
      }, 3000);
    });

    cpSession.setPermissionCheckHandler((_webContents, permission) => {
      if (permission === 'serial') return true;
      return true;
    });

    cpSession.setDevicePermissionHandler((details) => {
      if (details.deviceType === 'serial') return true;
      return true;
    });

    // ------------------------------------------------------------------
    // Scoreboard Display window — created on demand
    // ------------------------------------------------------------------

    // Scoreboard window is NOT created automatically.
    // It will be created when the user clicks "Open Scoreboard" in the control panel.

    // ------------------------------------------------------------------
    // Load renderer content
    // ------------------------------------------------------------------
    loadRenderer(state.controlPanelWindow, 'controlPanel');

    // Scoreboard window is NOT created automatically.
    // It will be created when the user clicks "Open Scoreboard" in the control panel.

    // ------------------------------------------------------------------
    // Start heartbeat & screen listeners
    // ------------------------------------------------------------------
    ensureScreenListeners();
    startHeartbeat();
  }

  function openScoreboard(): void {
    if (state.scoreboardWindow && !state.scoreboardWindow.isDestroyed()) {
      state.scoreboardWindow.focus();
      return;
    }

    const preloadPath = join(__dirname, '../preload/index.js');
    const displays = getSortedDisplays();
    const primaryDisplay = displays[0];
    const hasSecondaryDisplay = displays.length > 1;

    let scoreboardX: number;
    let scoreboardY: number;
    let scoreboardWidth: number;
    let scoreboardHeight: number;
    let startFullscreen: boolean;

    if (hasSecondaryDisplay) {
      const secondaryDisplay = displays[1];
      const savedScoreboardBounds = boundsStore.get('scoreboard');
      const boundsToUse =
        savedScoreboardBounds &&
        getDisplayForBounds(savedScoreboardBounds)?.id === secondaryDisplay.id
          ? savedScoreboardBounds
          : secondaryDisplay.bounds;

      scoreboardX = boundsToUse.x;
      scoreboardY = boundsToUse.y;
      scoreboardWidth = boundsToUse.width;
      scoreboardHeight = boundsToUse.height;
      startFullscreen = true;
    } else {
      scoreboardX = primaryDisplay.bounds.x;
      scoreboardY = primaryDisplay.bounds.y;
      scoreboardWidth = primaryDisplay.bounds.width;
      scoreboardHeight = primaryDisplay.bounds.height;
      startFullscreen = true;
    }

    state.scoreboardWindow = new BrowserWindow({
      x: scoreboardX,
      y: scoreboardY,
      width: scoreboardWidth,
      height: scoreboardHeight,
      frame: false,
      fullscreen: startFullscreen,
      webPreferences: {
        preload: preloadPath,
        sandbox: false,
        webSecurity: false,
      }
    });

    state.scoreboardWindow.on('moved', persistBounds);
    state.scoreboardWindow.on('resized', persistBounds);
    loadRenderer(state.scoreboardWindow, 'scoreboard');
    state.isSingleMonitor = !hasSecondaryDisplay;
  }

  function getAvailableDisplays(): Electron.Display[] {
    return getSortedDisplays();
  }

  function assignScoreboardToDisplay(displayId: number): void {
    if (!state.scoreboardWindow || state.scoreboardWindow.isDestroyed()) {
      return;
    }

    const displays = screen.getAllDisplays();
    const target = displays.find((d) => d.id === displayId);
    if (!target) {
      console.warn(`[WindowManager] Display ${displayId} not found`);
      return;
    }

    // Exit fullscreen first so setBounds takes effect, then re-enter
    state.scoreboardWindow.setFullScreen(false);
    state.scoreboardWindow.setBounds({
      x: target.bounds.x,
      y: target.bounds.y,
      width: target.bounds.width,
      height: target.bounds.height
    });
    state.scoreboardWindow.setFullScreen(true);

    // Update single-monitor state
    state.isSingleMonitor = false;

    // Persist the new assignment
    persistBounds();
  }

  function onDisplayAdded(handler: (display: Electron.Display) => void): void {
    displayAddedHandlers.push(handler);
    ensureScreenListeners();
  }

  function onDisplayRemoved(
    handler: (display: Electron.Display) => void
  ): void {
    displayRemovedHandlers.push(handler);
    ensureScreenListeners();
  }

  function getControlPanelWindow(): BrowserWindow | null {
    return state.controlPanelWindow;
  }

  function getScoreboardWindow(): BrowserWindow | null {
    return state.scoreboardWindow;
  }

  function getShotClockWindow(): BrowserWindow | null {
    return state.shotClockWindow;
  }

  function getStatsControlWindow(): BrowserWindow | null {
    return state.statsControlWindow;
  }

  function openStatsControl(displayId?: number): void {
    if (state.statsControlWindow && !state.statsControlWindow.isDestroyed()) {
      state.statsControlWindow.focus();
      return;
    }

    const preloadPath = join(__dirname, '../preload/index.js');
    const displays = screen.getAllDisplays();
    
    // Choose display: requested display, or secondary monitor, or primary
    let targetDisplay = displays[0];
    if (typeof displayId === 'number') {
      const match = displays.find((d) => d.id === displayId);
      if (match) targetDisplay = match;
    } else if (displays.length >= 2) {
      // Prefer a display not already holding the scoreboard display if 3+ monitors exist
      const sbBounds = state.scoreboardWindow && !state.scoreboardWindow.isDestroyed() ? state.scoreboardWindow.getBounds() : null;
      const sbDisplay = sbBounds ? getDisplayForBounds(sbBounds) : null;
      const unusedDisplay = displays.find((d) => d.id !== displays[0].id && (!sbDisplay || d.id !== sbDisplay.id));
      targetDisplay = unusedDisplay ?? displays[1];
    }
    
    state.statsControlWindow = new BrowserWindow({
      x: targetDisplay.workArea.x,
      y: targetDisplay.workArea.y,
      width: targetDisplay.workArea.width,
      height: targetDisplay.workArea.height,
      minWidth: 1024,
      minHeight: 650,
      frame: true,
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath,
        sandbox: false,
      },
      title: 'Player Stats Control Panel (Monitor 2)',
      backgroundColor: '#1a1a2e',
    });

    state.statsControlWindow.removeMenu();
    state.statsControlWindow.maximize();
    loadRenderer(state.statsControlWindow, 'statsControl');
    
    state.statsControlWindow.on('closed', () => {
      state.statsControlWindow = null;
    });
  }

  function assignStatsControlToDisplay(displayId: number): void {
    if (!state.statsControlWindow || state.statsControlWindow.isDestroyed()) {
      return;
    }
    const displays = screen.getAllDisplays();
    const target = displays.find((d) => d.id === displayId);
    if (!target) return;

    state.statsControlWindow.setBounds({
      x: target.workArea.x,
      y: target.workArea.y,
      width: target.workArea.width,
      height: target.workArea.height,
    });
    state.statsControlWindow.maximize();
  }

  function openShotClock(): void {
    if (state.shotClockWindow && !state.shotClockWindow.isDestroyed()) {
      state.shotClockWindow.focus();
      return;
    }

    const preloadPath = join(__dirname, '../preload/index.js');
    
    // Get all displays and find the 3rd one (index 2)
    const displays = screen.getAllDisplays();
    const targetDisplay = displays.length >= 3 ? displays[2] : displays[0]; // 3rd monitor or fallback to primary
    
    // Open shot clock fullscreen on 3rd display
    state.shotClockWindow = new BrowserWindow({
      x: targetDisplay.bounds.x,
      y: targetDisplay.bounds.y,
      width: targetDisplay.bounds.width,
      height: targetDisplay.bounds.height,
      frame: false,
      fullscreen: true,
      webPreferences: {
        preload: preloadPath,
        sandbox: false,
      },
      title: 'Shot Clock TV',
      backgroundColor: '#000000',
      // Not always-on-top: it blocked Alt+Tab when the shot clock opened on the
      // same monitor as the control panel (single/dual-monitor setups).
      alwaysOnTop: false,
      skipTaskbar: false,
    });

    const scWin = state.shotClockWindow;
    // Esc = leave fullscreen (becomes a normal resizable window), F11 = toggle fullscreen
    scWin.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'Escape' && scWin.isFullScreen()) {
        scWin.setFullScreen(false);
        if (!targetDisplay || displays.length < 3) {
          scWin.setBounds({ x: targetDisplay.bounds.x + 80, y: targetDisplay.bounds.y + 80, width: 640, height: 360 });
        }
        event.preventDefault();
      } else if (input.key === 'F11') {
        scWin.setFullScreen(!scWin.isFullScreen());
        event.preventDefault();
      }
    });

    loadRenderer(state.shotClockWindow, 'shotclock');
    
    state.shotClockWindow.on('closed', () => {
      state.shotClockWindow = null;
    });
  }

  function dispose(): void {
    stopHeartbeat();
    persistBounds();
  }

  // Return the public interface with a getter for isSingleMonitor so it
  // reflects the live state rather than a snapshot
  const manager: WindowManager = {
    createWindows,
    openScoreboard,
    openShotClock,
    openStatsControl,
    assignStatsControlToDisplay,
    getAvailableDisplays,
    assignScoreboardToDisplay,
    onDisplayAdded,
    onDisplayRemoved,
    getControlPanelWindow,
    getScoreboardWindow,
    getShotClockWindow,
    getStatsControlWindow,
    get isSingleMonitor() {
      return state.isSingleMonitor;
    },
    dispose
  };

  return manager;
}
