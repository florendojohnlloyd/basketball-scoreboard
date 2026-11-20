import * as fc from 'fast-check'
import { vi } from 'vitest'

// The app shows its own in-page dialogs (uiConfirm/uiAlert/uiPrompt) instead of the browser's
// window.confirm/alert/prompt. In tests, route them back to the window functions so a test can
// answer a dialog with vi.spyOn(window, 'confirm').mockReturnValue(true|false).
vi.mock('./src/renderer/shared/uiDialog', () => ({
  uiConfirm: async (message: string) => (typeof window !== 'undefined' ? !!window.confirm(message) : false),
  uiAlert: async (message: string) => { if (typeof window !== 'undefined') window.alert?.(message) },
  uiPrompt: async (message: string, defaultValue = '') => (typeof window !== 'undefined' ? window.prompt(message, defaultValue) : null),
}))

declare const process: any

if (typeof (globalThis as any).process !== 'undefined' && (globalThis as any).process?.env?.CI) {
  fc.configureGlobal({ seed: 42 })
}

if (typeof window !== 'undefined') {
  if (!window.ResizeObserver) {
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any
  }
  if (!(window as any).electron) {
    (window as any).electron = {
      ipcRenderer: {
        on: () => {},
        send: () => {},
        invoke: async () => ({}),
        removeListener: () => {},
        removeAllListeners: () => {},
      },
    }
  } else if (!(window as any).electron.ipcRenderer?.removeAllListeners) {
    (window as any).electron.ipcRenderer.removeAllListeners = () => {}
  }
}
