const worker = globalThis as unknown as ServiceWorkerGlobalScope;

interface PrecacheManifest {
  version: string;
  urls: string[];
}

const { version, urls }: PrecacheManifest = JSON.parse('__CLIENT_PRECACHE__');
const CACHE_PREFIX = 'coachdesk-cliente-';
const SHELL_CACHE = `${CACHE_PREFIX}${version}`;
const SHELL_URL = '/';
const API_PREFIX = '/api/';
const HASHED_PREFIX = '/assets/';
const ACTIVATE_MESSAGE = 'activate-update';

async function precacheShell(): Promise<void> {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })));
}

async function removeOldCaches(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== SHELL_CACHE)
      .map((name) => caches.delete(name)),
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

worker.addEventListener('install', (event) => {
  event.waitUntil(precacheShell());
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(removeOldCaches().then(() => worker.clients.claim()));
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
  event.respondWith(request.mode === 'navigate' ? answerNavigation(request) : answerAsset(request));
});
