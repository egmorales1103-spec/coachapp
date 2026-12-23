import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const compressWithBrotli = promisify(brotliCompress);
const compressWithGzip = promisify(gzip);

const ENTRY_PATH = '/index.html';
const MIN_COMPRESSIBLE_BYTES = 1024;
const BROTLI_QUALITY = 9;
const HASHED_ASSET = /^\/assets\/.+-(?=[\w-]*[A-Z0-9_])[\w-]{8}\.\w+$/;
const APP_ROUTE = /^(?:\/|(?:\/[\w-]+)+\/?)$/;
const RESERVED_ROUTE = /^\/(?:assets|api)(?:\/|$)/;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.ktx2': 'image/ktx2',
};

type Encoding = 'br' | 'gzip';

interface StaticFile {
  contents: Buffer;
  type: string;
  tag: string;
  isImmutable: boolean;
  encoded: Map<Encoding, Promise<Buffer>>;
}

export interface StaticReply {
  status: number;
  headers: OutgoingHttpHeaders;
  contents: Buffer | null;
}

export interface StaticFiles {
  isBuilt: boolean;
  find(rawPath: string): StaticFile | null;
  reply(file: StaticFile, request: IncomingMessage): Promise<StaticReply>;
}

function loadFolder(folder: string, prefix: string, files: Map<string, StaticFile>): void {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(folder, entry.name);
    const url = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) loadFolder(path, url, files);
    const type = CONTENT_TYPES[extname(entry.name).toLowerCase()];
    if (!entry.isFile() || type === undefined) continue;
    const contents = readFileSync(path);
    files.set(url, {
      contents,
      type,
      tag: createHash('sha256').update(contents).digest('base64url').slice(0, 22),
      isImmutable: HASHED_ASSET.test(url),
      encoded: new Map(),
    });
  }
}

function decodePath(rawPath: string): string | null {
  try {
    return decodeURIComponent(rawPath);
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
}

const isAppRoute = (path: string): boolean => APP_ROUTE.test(path) && !RESERVED_ROUTE.test(path);

function chooseEncoding(file: StaticFile, header: string): Encoding | null {
  const isText = file.type.endsWith('charset=utf-8');
  if (!isText || file.contents.length < MIN_COMPRESSIBLE_BYTES) return null;
  const accepted = new Set(
    header
      .toLowerCase()
      .split(',')
      .map((part) => part.trim().split(/\s*;\s*q\s*=\s*/))
      .filter(([, quality]) => quality === undefined || Number(quality) > 0)
      .map(([name]) => name),
  );
  if (accepted.has('br')) return 'br';
  return accepted.has('gzip') ? 'gzip' : null;
}

function encode(file: StaticFile, encoding: Encoding): Promise<Buffer> {
  const ready = file.encoded.get(encoding);
  if (ready) return ready;
  const encoded =
    encoding === 'br'
      ? compressWithBrotli(file.contents, {
          params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
        })
      : compressWithGzip(file.contents);
  file.encoded.set(encoding, encoded);
  return encoded;
}

const hasTag = (header: string, tag: string): boolean =>
  header.split(',').some((candidate) => {
    const value = candidate.trim().replace(/^W\//, '');
    return value === '*' || value === tag;
  });

export function loadStaticFiles(folder: string): StaticFiles {
  const files = new Map<string, StaticFile>();
  if (existsSync(folder)) loadFolder(folder, '', files);

  return {
    isBuilt: files.has(ENTRY_PATH),
    find: (rawPath) => {
      const path = decodePath(rawPath);
      if (path === null) return null;
      return files.get(path) ?? (isAppRoute(path) ? (files.get(ENTRY_PATH) ?? null) : null);
    },
    reply: async (file, request) => {
      const encoding = chooseEncoding(file, String(request.headers['accept-encoding'] ?? ''));
      const tag = `"${file.tag}${encoding ? `-${encoding}` : ''}"`;
      const headers: OutgoingHttpHeaders = {
        ETag: tag,
        'Cache-Control': file.isImmutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        Vary: 'Accept-Encoding',
      };
      if (hasTag(request.headers['if-none-match'] ?? '', tag)) {
        return { status: 304, headers, contents: null };
      }
      const contents = encoding ? await encode(file, encoding) : file.contents;
      return {
        status: 200,
        headers: {
          ...headers,
          'Content-Type': file.type,
          'Content-Length': contents.length,
          ...(encoding ? { 'Content-Encoding': encoding } : {}),
        },
        contents,
      };
    },
  };
}
