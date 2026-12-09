import { randomBytes } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig(({ command }) => {
  const nonce = randomBytes(18).toString('base64')
  return {
    main: {
      build: {
        lib: {
          entry: { index: 'src/main/index.ts', 'vision-worker': 'src/main/vision-worker.ts' },
        },
      },
    },
    preload: { build: { lib: { entry: 'src/preload/index.ts', formats: ['cjs'] } } },
    renderer: {
      html: command === 'serve' ? { cspNonce: nonce } : undefined,
      plugins: [
        react(),
        {
          name: 'development-csp',
          apply: 'serve',
          transformIndexHtml: html => html.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`),
        },
      ],
    },
  }
})
