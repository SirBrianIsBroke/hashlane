import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'src/client',
  publicDir: 'public',
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true
  },
  server: {
    host: '127.0.0.1',
    port: 5178,
    proxy: {
      '/api': 'http://127.0.0.1:3009'
    }
  },
  test: {
    root: process.cwd()
  }
});
