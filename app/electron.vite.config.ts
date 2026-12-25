import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { buildNumber, version } from './scripts/version.mjs'

const define = { __PANDA_BUILD__: JSON.stringify(buildNumber()), __PANDA_VERSION__: JSON.stringify(version) }

export default defineConfig({
  main: {
    define,
    build: {
      // yauzl, yazl and zod are bundled in, so their licences go next to the bundle
      license: { fileName: 'LICENSES.txt' },
      externalizeDeps: { exclude: ['@panda/picker'] },
      rollupOptions: { input: { index: resolve('src/main/index.ts'), engine: resolve('src/engine/worker.ts'), voices: resolve('src/main/voices/worker.ts'), search: resolve('src/main/searchThread.ts'), cohere: resolve('src/main/asr/cohereWorker.ts') } },
    },
  },
  preload: {
    define,
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs' } } },
  },
  renderer: {
    root: 'src/renderer',
    define,
    // minified: every window loads this bundle, about 23% smaller (5.2 MB → 4.0 MB)
    build: { minify: 'esbuild', license: { fileName: 'LICENSES.txt' }, rollupOptions: { input: resolve('src/renderer/index.html') } },
    plugins: [
      react(),
      tailwindcss(),
      {
        // Strict CSP for shipped builds; dev needs inline scripts for hot reload.
        name: 'panda-csp',
        apply: 'build',
        transformIndexHtml: (html: string) =>
          html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' blob: panda-audio:" />`),
      },
    ],
  },
})
