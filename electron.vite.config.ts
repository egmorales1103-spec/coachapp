import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { thirdPartyLicenses } from './tools/licenses/third-party-licenses';

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: {
        // Con sandbox activo, Electron solo admite un preload CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), thirdPartyLicenses(import.meta.dirname)],
  },
});
