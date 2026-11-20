import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts')
        },
        external: ['electron-log', 'electron-updater']
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    // 3D models (the login screen's athletes, made in Blender)
    assetsInclude: ['**/*.glb'],
    resolve: {
      extensions: ['.tsx', '.ts', '.jsx', '.js', '.json'],
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    build: {
      // Monitor 2 is also served to phones/tablets over the LAN (Remote Monitor 2), so the
      // renderer bundle must run in mobile browsers too — not only Electron's Chromium.
      target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'],
      cssTarget: ['chrome87', 'safari14', 'firefox78', 'edge88'],
      assetsInlineLimit: 0,
      rollupOptions: {
        input: {
          controlPanel: resolve(__dirname, 'src/renderer/controlPanel/index.html'),
          scoreboard: resolve(__dirname, 'src/renderer/scoreboard/index.html'),
          shotclock: resolve(__dirname, 'src/renderer/shotclock/index.html'),
          statsControl: resolve(__dirname, 'src/renderer/statsControl/index.html'),
          // 2-player volleyball for a phone / tablet (served by main/volleyLinkServer.ts)
          volleyGuest: resolve(__dirname, 'src/renderer/volleyGuest/index.html')
        }
      }
    },
    plugins: [react()]
  }
})
