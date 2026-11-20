/// <reference types="vite/client" />

declare module '*.mp3' {
  const src: string
  export default src
}

declare module '*.mp4' {
  const src: string
  export default src
}

/**
 * Type declarations for the contextBridge API exposed by the preload script.
 * Matches the shape defined in src/preload/index.ts.
 */
interface ElectronIpcRenderer {
  send(channel: string, ...args: unknown[]): void
  /** Subscribes to a channel; returns a function that removes the listener (see preload). */
  on(channel: string, listener: (...args: unknown[]) => void): () => void
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
  removeAllListeners(channel: string): void
  removeListener?(channel: string, listener: (...args: unknown[]) => void): void
}

declare global {
  interface Window {
    electron: {
      ipcRenderer: ElectronIpcRenderer
      openExternal?: (url: string) => Promise<unknown>
    }
  }
}

export {}
