import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { DEFAULT_SERVER_URL, SERVER_URL_VARIABLE } from './src/shared/platform/feature';

const PROJECT_ROOT = import.meta.dirname;
const CLIENT_ROOT = join(PROJECT_ROOT, 'src', 'client');
const PUBLIC_ROOT = join(CLIENT_ROOT, 'public');
const WORKER_NAME = 'service-worker';
const PRECACHE_PLACEHOLDER = '__CLIENT_PRECACHE__';
const PRECACHED_ASSET = /\.(?:js|css|woff2)$/;
const MAX_PRECACHED_BYTES = 300_000;
const DEVELOPMENT_PORT = 4320;

const listFiles = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

function precacheServiceWorker(): Plugin {
  return {
    name: 'client-precache',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const worker = Object.values(bundle).find(
        (output) => output.type === 'chunk' && output.name === WORKER_NAME,
      );
      if (worker?.type !== 'chunk') throw new Error('Falta el service worker en la compilación');
      const hash = createHash('sha256').update(worker.code);
      const urls = ['/'];
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output === worker) continue;
        const content = output.type === 'chunk' ? output.code : output.source;
        hash.update(fileName).update(content);
        if (PRECACHED_ASSET.test(fileName) && content.length <= MAX_PRECACHED_BYTES) {
          urls.push(`/${fileName}`);
        }
      }
      for (const file of listFiles(PUBLIC_ROOT)) {
        hash.update(readFileSync(file));
        urls.push(`/${relative(PUBLIC_ROOT, file).split(sep).join('/')}`);
      }
      const manifest = JSON.stringify({ version: hash.digest('hex').slice(0, 16), urls });
      const code = worker.code.replace(
        new RegExp(`(["'\`])${PRECACHE_PLACEHOLDER}\\1`),
        () => JSON.stringify(manifest),
      );
      if (code === worker.code) throw new Error('El service worker no recibió su lista de archivos');
      worker.code = code;
    },
  };
}

function fictitiousServer(): Plugin {
  return {
    name: 'client-fictitious-server',
    apply: 'serve',
    async configureServer(server) {
      const { createFakePlatform } = await import('./tests/support/fake-client-platform');
      const platform = createFakePlatform();
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith('/api/')) {
          next();
          return;
        }
        platform.handle(request, response).catch(next);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isFictitious = mode === 'ficticio';
  return {
    root: CLIENT_ROOT,
    publicDir: PUBLIC_ROOT,
    plugins: [react(), precacheServiceWorker(), ...(isFictitious ? [fictitiousServer()] : [])],
    server: {
      host: '127.0.0.1',
      port: DEVELOPMENT_PORT,
      strictPort: true,
      fs: { allow: [PROJECT_ROOT] },
      proxy: isFictitious
        ? undefined
        : { '/api': process.env[SERVER_URL_VARIABLE] ?? DEFAULT_SERVER_URL },
    },
    build: {
      outDir: join(PROJECT_ROOT, 'dist-plataforma', 'client'),
      emptyOutDir: true,
      target: 'es2022',
      rolldownOptions: {
        input: {
          index: join(CLIENT_ROOT, 'index.html'),
          [WORKER_NAME]: join(CLIENT_ROOT, `${WORKER_NAME}.ts`),
        },
        output: {
          entryFileNames: ({ name }) =>
            name === WORKER_NAME ? `${WORKER_NAME}.js` : 'assets/[name]-[hash].js',
        },
      },
    },
  };
});
