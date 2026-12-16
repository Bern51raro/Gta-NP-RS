import { defineConfig } from 'vite';

// base './' para funcionar em qualquer subpasta (GitHub Pages, Cloudflare Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
  },
});
