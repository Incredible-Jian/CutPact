import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self' blob:",
  "media-src 'self' blob:",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    {
      name: 'static-browser-policy',
      apply: 'build',
      transformIndexHtml() {
        return mode === 'showcase'
          ? [
              {
                tag: 'meta',
                attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
                injectTo: 'head-prepend',
              },
              { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
            ]
          : []
      },
    },
  ],
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8793', changeOrigin: false } } },
  worker: { format: mode === 'portable' ? 'iife' : 'es' },
  build: {
    sourcemap: false,
    assetsInlineLimit: 2048,
    rollupOptions:
      mode === 'portable'
        ? {
            input: fileURLToPath(new URL('./portable.html', import.meta.url)),
            output: { inlineDynamicImports: true },
          }
        : {},
  },
}))
