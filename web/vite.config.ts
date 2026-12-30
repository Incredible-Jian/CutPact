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
              ...Object.entries({
                'og:type': 'website',
                'og:locale': 'zh_CN',
                'og:title': '帧契 CutPact · 发片前，把关键细节对一遍',
                'og:description':
                  '直接在浏览器里核对价签、普通话口播和片尾文案。选择本机视频，点开时间码复核，导出给剪辑师的修改清单。',
                'og:image': 'https://incredible-jian.github.io/CutPact/social.png',
                'og:image:width': '1200',
                'og:image:height': '630',
                'og:url': 'https://incredible-jian.github.io/CutPact/',
                'og:image:alt': '虚构短片中口播报 39 元，价签却写 59 元。帧契提供可回听的时间点。',
              }).map(([property, content]) => ({ tag: 'meta', attrs: { property, content } })),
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
      mode === 'portable' || mode === 'feedback'
        ? {
            input: fileURLToPath(
              new URL(mode === 'portable' ? './portable.html' : './feedback.html', import.meta.url),
            ),
            output: { inlineDynamicImports: true },
          }
        : {},
  },
}))
