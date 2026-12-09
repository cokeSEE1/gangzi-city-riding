import { defineConfig } from 'vite';

export default defineConfig({
  css: {
    postcss: {}
  },
  server: {
    port: 5174,
    host: true,
    open: true
  }
});
