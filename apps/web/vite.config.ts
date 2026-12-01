import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

const apiPort = process.env.API_PORT ?? '3001'
const webPort = Number(process.env.WEB_PORT ?? 5173)

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@figma-ai\/shared$/, replacement: path.resolve(__dirname, '../../packages/shared/src/index.ts') },
    ],
  },
  server: {
    port: webPort,
    proxy: {
      '/api': { target: `http://localhost:${apiPort}`, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
  },
})
