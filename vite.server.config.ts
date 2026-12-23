import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: 'src/server/index.ts',
    outDir: 'dist-plataforma/server',
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'node24',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'index.js' } },
  },
});
