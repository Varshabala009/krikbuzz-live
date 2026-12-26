/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run dev -w @krikbuzz/web` serves the app on 5173 and forwards the API and the
// WebSocket to the server on 3000 (`npm run start:local`), so the page and the API share
// one origin, exactly as in production where the server serves the built files itself.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
  test: { include: ['test/**/*.test.{ts,tsx}'] },
});
