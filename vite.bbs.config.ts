// Segunda app del repo: bbs (planes y sitios de Nita, Kitos y María).
// `npm run dev:bbs` / `npm run build:bbs` → dist-bbs/ (el proyecto de Vercel de bbs publica esa carpeta).
// Usa el mismo código de src/ y las mismas variables de entorno (.env.production en la raíz).
import { cpSync, createReadStream, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/** Las fotos de los ejercicios (public/ex de Nitakitos) también en bbs, para Entrenos. */
function exercisePhotos(): Plugin {
  const src = here('./public/ex')
  return {
    name: 'bbs-exercise-photos',
    configureServer(server) {
      server.middlewares.use('/ex', (req, res, next) => {
        const file = `${src}${decodeURIComponent((req.url ?? '').split('?')[0])}`
        if (!file.startsWith(src) || !existsSync(file)) return next()
        res.setHeader('Content-Type', 'image/webp')
        createReadStream(file).pipe(res)
      })
    },
    closeBundle() {
      cpSync(src, here('./dist-bbs/ex'), { recursive: true })
    },
  }
}

export default defineConfig({
  root: here('./bbs'),
  envDir: here('.'),
  publicDir: here('./bbs/public'),
  plugins: [react(), tailwindcss(), exercisePhotos()],
  server: { port: 5174 },
  build: {
    outDir: here('./dist-bbs'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
})
