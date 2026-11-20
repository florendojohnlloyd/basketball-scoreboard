import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['src/**/*.e2e.test.{ts,tsx}', 'e2e/**'],
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer')
    }
    // Note: a `projects` (renderer=jsdom / main=node) split used to be listed here,
    // but vitest 1.6 doesn't support that option and silently ignored it.
    // Renderer tests pick jsdom via a `// @vitest-environment jsdom` file comment.
  }
})
