import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.VAC_WEB_PORT || '18619';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../dist/web/public',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': `http://127.0.0.1:${apiPort}`,
      '/ws': {
        target: `ws://127.0.0.1:${apiPort}`,
        ws: true,
      },
    },
  },
});
