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
const SAVE_BODY_MESSAGE = 'save-body';
const HASH_AND_EXTENSION = /-[\w-]{8}\.\w+$/;

async function precacheShell(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })));
}

async function saveIfMissing(cacheName: string, url: string): Promise<void> {
  const cache = await caches.open(cacheName);
  if (await cache.match(url)) return;
  const saved = await caches.match(url);
  const response = saved ?? (await fetch(new Request(url, { cache: 'reload' })));
  if (!isStorable(response)) throw new Error(`No se pudo guardar ${url}`);
  await cache.put(url, response);
}

const withoutHash = (path: string): string => path.replace(HASH_AND_EXTENSION, '');

async function renewDeferred(): Promise<void> {
  const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX));
  const saved = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
  const used = new Set(saved.flat().map(({ url }) => withoutHash(new URL(url).pathname)));
  for (const url of deferred) {
    if (used.has(withoutHash(url))) await saveIfMissing(SHELL_CACHE, url);
  }
}

async function saveBody(requested: readonly string[]): Promise<void> {
  for (const url of deferred) await saveIfMissing(SHELL_CACHE, url);
  for (const url of requested) {
    const { origin, pathname } = new URL(url);
    if (origin === worker.location.origin && MODEL_URLS.has(pathname)) {
      await saveIfMissing(MODEL_CACHE, url);
    }
  }
}

const warnUnsaved = (error: unknown): void => {
  console.warn('El cuerpo 3D no quedó guardado; se guardará al abrirlo', error);
};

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
  event.waitUntil(precacheShell().then(() => renewDeferred().catch(warnUnsaved)));
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([removeOldCaches(), removeOldModels()]).then(() => worker.clients.claim()),
  );
});

worker.addEventListener('message', (event) => {
  if (event.data === ACTIVATE_MESSAGE) event.waitUntil(worker.skipWaiting());
  if (event.data?.type === SAVE_BODY_MESSAGE) {
    event.waitUntil(saveBody(event.data.urls).catch(warnUnsaved));
  }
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
