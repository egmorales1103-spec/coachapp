import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import type { FakePlatform } from './fake-client-platform';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export interface FakeServer {
  origin: string;
  close: () => Promise<void>;
}

const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && ['ENOENT', 'EISDIR'].includes(String(error.code));

async function readAsset(root: string, path: string): Promise<{ file: string; content: Buffer }> {
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep)) return readAsset(root, '/index.html');
  try {
    return { file, content: await readFile(file) };
  } catch (error) {
    if (!isMissing(error) || path.startsWith('/assets/')) throw error;
    return readAsset(root, '/index.html');
  }
}

export async function startFakeServer(root: string, platform: FakePlatform): Promise<FakeServer> {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const answer = pathname.startsWith('/api/')
      ? platform.handle(request, response)
      : readAsset(root, pathname === '/' ? '/index.html' : pathname).then(({ file, content }) => {
          const isImmutable = pathname.startsWith('/assets/');
          response.writeHead(200, {
            'content-type': MIME_TYPES[extname(file)] ?? 'application/octet-stream',
            'cache-control': isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache',
            'content-security-policy': CONTENT_SECURITY_POLICY,
          });
          response.end(content);
        });
    answer.catch((error: unknown) => {
      if (!isMissing(error)) console.error(error);
      response.writeHead(isMissing(error) ? 404 : 500);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}
