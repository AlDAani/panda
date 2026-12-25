import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'], setupFiles: ['test/setup/locale.ts'],
    // many tests write a library or start a program, which takes several times as long on Windows
    ...(process.platform === 'win32' ? { testTimeout: 60_000, hookTimeout: 30_000 } : {}),
    // a log that is read there and nowhere else: what the app writes only where a test failed, and at the end what failed
    ...(process.env.GITHUB_ACTIONS ? { silent: 'passed-only' as const, reporters: ['default', './test/setup/failures.ts'] } : {}),
  },
})
