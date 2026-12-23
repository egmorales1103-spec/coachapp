import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { thirdPartyLicenses } from '../../tools/licenses/third-party-licenses';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');
const FAKE_API = resolve(import.meta.dirname, 'fake-api.ts').replaceAll('\\', '/');
const CONTENT_SECURITY_POLICY = /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/;

const fakeApiPlugin = (): Plugin => ({
  name: 'coach-fake-api',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => ({
      html: html.replace(CONTENT_SECURITY_POLICY, ''),
      tags: [
        {
          tag: 'script',
          attrs: { type: 'module', src: `/@fs/${FAKE_API}` },
          injectTo: 'head',
        },
      ],
    }),
  },
});

export default defineConfig({
  root: resolve(PROJECT_ROOT, 'src', 'renderer'),
  cacheDir: resolve(PROJECT_ROOT, 'node_modules', '.vite-coach'),
  plugins: [react(), thirdPartyLicenses(PROJECT_ROOT), fakeApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5199,
    strictPort: true,
    fs: { allow: [PROJECT_ROOT] },
  },
});
