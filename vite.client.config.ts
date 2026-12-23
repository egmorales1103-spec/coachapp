import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type Rolldown } from 'vite';
import { DEFAULT_SERVER_URL, SERVER_URL_VARIABLE } from './src/shared/platform/feature';
import { thirdPartyLicenses } from './tools/licenses/third-party-licenses';

const PROJECT_ROOT = import.meta.dirname;
const CLIENT_ROOT = join(PROJECT_ROOT, 'src', 'client');
const PUBLIC_ROOT = join(CLIENT_ROOT, 'public');
const FAKE_PLATFORM_MODULE = join(PROJECT_ROOT, 'tests', 'support', 'fake-client-platform.ts');
const WORKER_NAME = 'service-worker';
const PRECACHE_PLACEHOLDER = '__CLIENT_PRECACHE__';
const MODEL_ASSET = /\.glb$/;
const PRECACHED_ASSET = /\.(?:js|css|woff2)$/;
const MAX_DEFERRED_BYTES = 300_000;
const DEVELOPMENT_PORT = 4320;

const listFiles = (directory: string): string[] =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

type Bundle = Rolldown.OutputBundle;

function shellFiles(bundle: Bundle): ReadonlySet<string> {
  const files = new Set<string>();
  const visit = (fileName: string) => {
    const output = bundle[fileName];
    if (output?.type !== 'chunk' || files.has(fileName)) return;
    files.add(fileName);
    output.imports.forEach(visit);
  };
  for (const output of Object.values(bundle)) {
    if (output.type === 'chunk' && output.isEntry) visit(output.fileName);
  }
  return files;
}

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
      const models: string[] = [];
      const deferred: string[] = [];
      const shell = shellFiles(bundle);
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output === worker) continue;
        const content = output.type === 'chunk' ? output.code : output.source;
        hash.update(fileName).update(content);
        if (MODEL_ASSET.test(fileName)) models.push(`/${fileName}`);
        const isLight = content.length <= MAX_DEFERRED_BYTES;
        if (shell.has(fileName) || (PRECACHED_ASSET.test(fileName) && isLight)) {
          urls.push(`/${fileName}`);
        } else if (PRECACHED_ASSET.test(fileName)) {
          deferred.push(`/${fileName}`);
        }
      }
      for (const file of listFiles(PUBLIC_ROOT)) {
        hash.update(readFileSync(file));
        urls.push(`/${relative(PUBLIC_ROOT, file).split(sep).join('/')}`);
      }
      const manifest = JSON.stringify({
        version: hash.digest('hex').slice(0, 16),
        urls,
        deferred,
        models,
      });
      const code = worker.code.replace(new RegExp(`(["'\`])${PRECACHE_PLACEHOLDER}\\1`), () =>
        JSON.stringify(manifest),
      );
      if (code === worker.code)
        throw new Error('El service worker no recibió su lista de archivos');
      worker.code = code;
    },
  };
}

function fictitiousServer(): Plugin {
  return {
    name: 'client-fictitious-server',
    apply: 'serve',
    async configureServer(server) {
      const support = await server.ssrLoadModule(FAKE_PLATFORM_MODULE);
      const platform = support.createFakePlatform();
      server.middlewares.use((request, response, next) => {
        if (!request.url?.startsWith('/api/')) {
          next();
          return;
        }
        void platform.handle(request, response).catch(next);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isFictitious = mode === 'ficticio';
  return {
    root: CLIENT_ROOT,
    publicDir: PUBLIC_ROOT,
    plugins: [
      react(),
      thirdPartyLicenses(PROJECT_ROOT),
      precacheServiceWorker(),
      ...(isFictitious ? [fictitiousServer()] : []),
    ],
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
