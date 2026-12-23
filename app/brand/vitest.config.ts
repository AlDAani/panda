// Our own tests, on the code as it is built: upstream's sources with the overrides and patches on top.
// pnpm exec vitest run --config brand/vitest.config.ts
import { defineConfig } from 'vitest/config'
import { app, brandPlugin } from './brand.mjs'

export default defineConfig({ root: app, plugins: [brandPlugin('test')], test: { include: ['brand/test/**/*.test.ts'], setupFiles: ['test/setup/locale.ts'] } })
