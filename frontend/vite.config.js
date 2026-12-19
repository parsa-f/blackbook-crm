import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const VAZIRMATN_WEIGHTS = [
  { file: 'Vazirmatn-Light.woff2', weight: 300 },
  { file: 'Vazirmatn-Regular.woff2', weight: 400 },
  { file: 'Vazirmatn-Medium.woff2', weight: 500 },
  { file: 'Vazirmatn-SemiBold.woff2', weight: 600 },
  { file: 'Vazirmatn-Bold.woff2', weight: 700 },
  { file: 'Vazirmatn-ExtraBold.woff2', weight: 800 },
  { file: 'Vazirmatn-Black.woff2', weight: 900 },
]

function buildVazirmatnCss() {
  return (
    VAZIRMATN_WEIGHTS.map(
      ({ file, weight }) =>
        `@font-face{font-family:"Vazirmatn";src:url("/fonts/${file}") format("woff2");font-weight:${weight};font-style:normal;font-display:swap;}`
    ).join('\n') + '\n'
  )
}

function bundleVazirmatnFonts() {
  const sourceDir = path.resolve(__dirname, 'node_modules/vazirmatn/fonts/webfonts')
  let outDir = path.resolve(__dirname, 'dist')

  return {
    name: 'bundle-vazirmatn-fonts',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir || 'dist')
    },
    configureServer(server) {
      server.middlewares.use('/fonts', (req, res, next) => {
        const reqPath = (req.url || '').split('?')[0]
        if (reqPath === '/vazirmatn.css') {
          res.setHeader('Content-Type', 'text/css; charset=utf-8')
          res.end(buildVazirmatnCss())
          return
        }
        const match = VAZIRMATN_WEIGHTS.find((w) => `/${w.file}` === reqPath)
        if (match) {
          const filePath = path.join(sourceDir, match.file)
          if (fs.existsSync(filePath)) {
            res.setHeader('Content-Type', 'font/woff2')
            fs.createReadStream(filePath).pipe(res)
            return
          }
        }
        next()
      })
    },
    closeBundle() {
      const targetDir = path.join(outDir, 'fonts')
      fs.mkdirSync(targetDir, { recursive: true })
      for (const { file } of VAZIRMATN_WEIGHTS) {
        const src = path.join(sourceDir, file)
        if (!fs.existsSync(src)) {
          throw new Error(`Missing Vazirmatn webfont: ${src}`)
        }
        fs.copyFileSync(src, path.join(targetDir, file))
      }
      fs.writeFileSync(path.join(targetDir, 'vazirmatn.css'), buildVazirmatnCss(), 'utf8')
    },
  }
}

export default defineConfig({
  plugins: [react(), bundleVazirmatnFonts()],
  build: {
    // Transpile modern JS (optional chaining ?., nullish coalescing ??, etc.)
    // via built-in esbuild for older Android System WebView (Android 7/8/9/10)
    // without extra plugin dependencies that break npm ci lockfile sync.
    target: ['chrome64', 'safari12', 'es2018'],
    cssTarget: ['chrome64', 'safari12'],
  },
  server: {
    port: 5173,
    host: true,
  },
})
