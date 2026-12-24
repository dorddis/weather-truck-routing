import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const backend = { '/api': 'http://127.0.0.1:8000' }

export default defineConfig({
  plugins: [react()],
  server: { proxy: backend },
  preview: { proxy: backend },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts', restoreMocks: true },
})
