import { defineConfig } from 'vite';

export default defineConfig({
  // Chemins relatifs : indispensable pour que le build fonctionne dans la WebView Capacitor.
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    host: true,
    port: 5173,
  },
});
