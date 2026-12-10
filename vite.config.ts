import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
// @ts-expect-error plain ESM shared with the build scripts
import { loadBrand, renderBrand } from './scripts/brand.mjs'

// The company and product names live in brand/brand.json. The app's page and the static pages in public/ carry {{appName}}-style
// placeholders; this fills them in while developing, and scripts/finish-build.mjs does the same for the built files.
const here = fileURLToPath(new URL('.', import.meta.url))
function brandHtml(): Plugin {
  return {
    name: 'brand-html',
    transformIndexHtml: (html) => renderBrand(html, loadBrand()),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = (req.url || '').split('?')[0].match(/^\/(about|privacy|landing|system)(\.html)?$/)
        if (!page) return next()
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.end(renderBrand(readFileSync(`${here}public/${page[1]}.html`, 'utf8'), loadBrand()))
      })
    },
  }
}

// In development the API runs separately (npm run dev:api) and Vite forwards /api to it.
// Harmonic's slot previews are pages of their own (preview/carbon.html, preview/shadcn.html), each a real bundle of one design system's
// components, shown in a sandboxed frame. Tailwind only touches the shadcn preview's stylesheet, the one that imports it; `@/` is the
// shadcn starter's sources, pinned in vendor/design-rules by rules:sync (the app itself imports by relative path).
export default defineConfig({
  plugins: [react(), tailwindcss(), brandHtml()],
  resolve: { alias: { '@': fileURLToPath(new URL('./vendor/design-rules/starters/shadcn/src', import.meta.url)) } },
  build: {
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        carbon: fileURLToPath(new URL('./preview/carbon.html', import.meta.url)),
        shadcn: fileURLToPath(new URL('./preview/shadcn.html', import.meta.url)),
      },
    },
  },
  server: { proxy: { '/api': `http://localhost:${process.env.API_PORT || 8787}` } },
})
