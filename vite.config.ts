import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// In development the app (port 5173) talks to the Serumah server (port 3000, `npm run server`).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': 'http://localhost:3000', '/tiles': 'http://localhost:3000' } },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.mjs'] },
})
