import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { thirdPartyLicenses } from './tools/licenses/third-party-licenses';

const PROJECT_ROOT = import.meta.dirname;

export default defineConfig({
  root: join(PROJECT_ROOT, 'tools', 'visor-lab'),
  plugins: [react(), thirdPartyLicenses(PROJECT_ROOT)],
  server: { host: '127.0.0.1', port: 4330, strictPort: true, fs: { allow: [PROJECT_ROOT] } },
  build: {
    outDir: join(PROJECT_ROOT, 'test-results', 'visor-lab'),
    emptyOutDir: true,
    target: 'es2022',
  },
});
