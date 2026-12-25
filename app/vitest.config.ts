import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'], setupFiles: ['test/setup/locale.ts'],
    // many tests write a library or start a program, which takes several times as long on Windows
    ...(process.platform === 'win32' ? { testTimeout: 60_000, hookTimeout: 30_000 } : {}),
  },
})
