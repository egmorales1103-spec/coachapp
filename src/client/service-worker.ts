const worker = globalThis as unknown as ServiceWorkerGlobalScope;

interface PrecacheManifest {
  version: string;
  urls: string[];
  deferred: string[];
  models: string[];
}

const { version, urls, deferred, models }: PrecacheManifest = JSON.parse('__CLIENT_PRECACHE__');
const CACHE_PREFIX = 'coachdesk-cliente-';
const SHELL_CACHE = `${CACHE_PREFIX}${version}`;
const MODEL_CACHE = 'coachdesk-modelos-3d';
const MODEL_URLS = new Set(models);
const SHELL_URL = '/';
const API_PREFIX = '/api/';
const HASHED_PREFIX = '/assets/';
const ACTIVATE_MESSAGE = 'activate-update';

async function precacheShell(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })));
}

async function precacheDeferred(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(
    deferred.map(async (url) => {
      const saved = await caches.match(url);
      if (saved) await cache.put(url, saved);
      else await cache.add(new Request(url, { cache: 'reload' }));
    }),
  );
}

const precacheDeferredIfPossible = (): Promise<void> =>
  precacheDeferred().catch((error: unknown) => {
    console.warn('El motor 3D no quedó guardado; se guardará al abrir el cuerpo', error);
  });

async function removeOldCaches(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)),
  );
}

async function removeOldModels(): Promise<void> {
  if (!(await caches.has(MODEL_CACHE))) return;
  const cache = await caches.open(MODEL_CACHE);
  const saved = await cache.keys();
  await Promise.all(
    saved
      .filter(({ url }) => !MODEL_URLS.has(new URL(url).pathname))
      .map((request) => cache.delete(request)),
  );
}

async function answerNavigation(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  return (await cache.match(SHELL_URL)) ?? fetch(request);
}

const isStorable = (response: Response): boolean =>
  response.status === 200 &&
  response.type === 'basic' &&
  !response.headers.get('content-type')?.includes('text/html');

async function answerAsset(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const response = await fetch(request);
  if (new URL(request.url).pathname.startsWith(HASHED_PREFIX) && isStorable(response)) {
    await cache.put(request.url, response.clone());
  }
  return response;
}

async function saveModel(request: Request, response: Response): Promise<void> {
  try {
    const cache = await caches.open(MODEL_CACHE);
    await cache.put(request.url, response);
  } catch (error) {
    console.warn('No quedó espacio para guardar el modelo 3D', error);
  }
}

async function answerModel(event: FetchEvent): Promise<Response> {
  const { request } = event;
  const cache = await caches.open(MODEL_CACHE);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  const response = await fetch(request);
  if (isStorable(response)) event.waitUntil(saveModel(request, response.clone()));
  return response;
}

worker.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(precacheDeferredIfPossible));
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([removeOldCaches(), removeOldModels()]).then(() => worker.clients.claim()),
  );
});

worker.addEventListener('message', (event) => {
  if (event.data === ACTIVATE_MESSAGE) event.waitUntil(worker.skipWaiting());
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== worker.location.origin) return;
  if (url.pathname.startsWith(API_PREFIX)) return;
  if (request.headers.has('range')) return;
  if (MODEL_URLS.has(url.pathname)) {
    event.respondWith(answerModel(event));
    return;
  }
  event.respondWith(request.mode === 'navigate' ? answerNavigation(request) : answerAsset(request));
});
