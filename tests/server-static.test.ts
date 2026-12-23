import { randomBytes } from 'node:crypto';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readServerConfig } from '../src/server/config';
import { startPlatform, type TestPlatform } from './support/platform-server';

const PAGE = `<!doctype html><title>App ficticia</title>${'<p>hola</p>'.repeat(300)}`;
const SCRIPT = `console.log(${JSON.stringify('ñ'.repeat(3000))});`;
const MODEL = randomBytes(4096);

let platform: TestPlatform;

beforeAll(async () => {
  platform = await startPlatform({
    files: {
      'index.html': PAGE,
      'sw.js': SCRIPT,
      'manifest.webmanifest': '{}',
      'assets/index-Ab3dE_9x.js': SCRIPT,
      'assets/cuerpo-anatomia.glb': MODEL,
      'assets/decoder-B1c2D3e4.wasm': MODEL,
      'notas.secreto': 'privado',
      '.oculto.json': '{"privado":true}',
      '../secreto.txt': 'privado',
    },
  });
  const outside = join(platform.folder, 'afuera');
  mkdirSync(outside);
  writeFileSync(join(outside, 'enlace.txt'), 'privado');
  symlinkSync(outside, join(platform.folder, 'client', 'enlace'), 'junction');
  await platform.restart();
});

afterAll(() => platform.stop());

describe('archivos de la app', () => {
  it.each([
    ['/', 'text/html; charset=utf-8', 'no-cache'],
    ['/entrar', 'text/html; charset=utf-8', 'no-cache'],
    ['/rutinas/hoy?x=1', 'text/html; charset=utf-8', 'no-cache'],
    ['/index.html', 'text/html; charset=utf-8', 'no-cache'],
    ['/sw.js', 'text/javascript; charset=utf-8', 'no-cache'],
    ['/manifest.webmanifest', 'application/manifest+json; charset=utf-8', 'no-cache'],
    [
      '/assets/index-Ab3dE_9x.js',
      'text/javascript; charset=utf-8',
      'public, max-age=31536000, immutable',
    ],
    ['/assets/cuerpo-anatomia.glb', 'model/gltf-binary', 'no-cache'],
    ['/assets/decoder-B1c2D3e4.wasm', 'application/wasm', 'public, max-age=31536000, immutable'],
  ])('sirve %s', async (path, type, cache) => {
    const { status, headers } = await platform.call(path);
    expect([status, headers['content-type'], headers['cache-control']]).toEqual([200, type, cache]);
  });

  it.each([
    '/../secreto.txt',
    '/..%2fsecreto.txt',
    '/%2e%2e/secreto.txt',
    '/%252e%252e%252fsecreto.txt',
    '/..%5csecreto.txt',
    '/assets/../../secreto.txt',
    '//secreto.txt',
    '/C:/secreto.txt',
    '/%00',
    '/%ff',
    '/enlace/enlace.txt',
    '/notas.secreto',
    '/.oculto.json',
    '/assets/no-existe.js',
    '/assets/carpeta',
    '/plataforma.db',
    'http://otro-sitio.test/',
  ])('no entrega %s', async (path) => {
    const answer = await platform.call(path);
    expect(answer.status).toBe(404);
    expect(answer.text).not.toContain('privado');
  });

  it('comprime el texto y deja igual los modelos', async () => {
    const path = '/assets/index-Ab3dE_9x.js';
    const headers = { 'Accept-Encoding': 'gzip, br' };
    const brotli = await platform.call(path, { headers });
    expect(brotli.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(brotli.bytes).toString()).toBe(SCRIPT);
    const gzip = await platform.call(path, { headers: { 'Accept-Encoding': 'gzip, br;q=0' } });
    expect(gzip.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gzip.bytes).toString()).toBe(SCRIPT);
    const plain = await platform.call(path);
    expect([plain.headers['content-encoding'], plain.text]).toEqual([undefined, SCRIPT]);
    const model = await platform.call('/assets/cuerpo-anatomia.glb', { headers });
    expect(model.headers['content-encoding']).toBeUndefined();
    expect(model.bytes.equals(MODEL)).toBe(true);
  });

  it('responde 304 con la misma etiqueta y HEAD sin cuerpo', async () => {
    const first = await platform.call('/');
    const again = await platform.call('/', { headers: { 'If-None-Match': first.headers.etag } });
    expect([again.status, again.text]).toEqual([304, '']);
    const head = await platform.call('/', { method: 'HEAD' });
    expect([head.status, head.text, head.headers['content-length']]).toEqual([
      200,
      '',
      String(Buffer.byteLength(PAGE)),
    ]);
    expect((await platform.call('/', { method: 'POST', body: {} })).status).toBe(405);
  });

  it('informa su salud y avisa si falta construir la app', async () => {
    expect((await platform.call('/salud')).json).toEqual({ estado: 'ok' });
    const empty = await startPlatform();
    try {
      expect((await empty.call('/')).status).toBe(503);
      expect((await empty.call('/salud')).status).toBe(200);
    } finally {
      await empty.stop();
    }
  });
});

describe('encendido', () => {
  const env = {
    COACHDESK_ACCESO_CLIENTES: '1',
    COACHDESK_ENTORNO: 'desarrollo',
    COACHDESK_CLAVE_INSCRIPCION: 'x'.repeat(24),
  };

  it.each([
    ['access-disabled', { COACHDESK_ACCESO_CLIENTES: undefined }],
    ['access-disabled', { COACHDESK_ACCESO_CLIENTES: 'true' }],
    ['environment-not-allowed', { COACHDESK_ENTORNO: undefined }],
    ['environment-not-allowed', { COACHDESK_ENTORNO: 'produccion' }],
    ['enrollment-key-weak', { COACHDESK_CLAVE_INSCRIPCION: 'corta' }],
    ['origin-invalid', { COACHDESK_SERVIDOR_ORIGEN: 'http://ejemplo.test' }],
    ['origin-invalid', { COACHDESK_SERVIDOR_ORIGEN: 'https://ejemplo.test/' }],
    ['origin-invalid', { COACHDESK_SERVIDOR_ORIGEN: 'ejemplo.test' }],
    ['port-invalid', { COACHDESK_SERVIDOR_PUERTO: '70000' }],
    ['port-invalid', { COACHDESK_SERVIDOR_PUERTO: 'abc' }],
  ])('se niega con %s', (code, changes) => {
    expect(readServerConfig({ ...env, ...changes })).toMatchObject({
      ok: false,
      errors: [{ code }],
    });
  });

  it.each([
    [{ COACHDESK_SERVIDOR_ORIGEN: 'https://ejemplo.test' }, 'https://ejemplo.test'],
    [{ COACHDESK_SERVIDOR_ORIGEN: 'http://localhost:4310' }, 'http://localhost:4310'],
    [
      {
        COACHDESK_SERVIDOR_ORIGEN: 'http://192.168.1.5:4310',
        COACHDESK_SERVIDOR_RED_LOCAL_SIN_HTTPS: '1',
      },
      'http://192.168.1.5:4310',
    ],
    [{ COACHDESK_SERVIDOR_ORIGEN: '' }, null],
  ])('acepta la dirección pública de %j', (changes, publicOrigin) => {
    expect(readServerConfig({ ...env, ...changes })).toMatchObject({
      ok: true,
      value: { publicOrigin },
    });
  });

  it('escucha solo en esta computadora si no se pide otra cosa', () => {
    expect(readServerConfig(env)).toMatchObject({
      ok: true,
      value: { host: '127.0.0.1', port: 4310, allowsPlainHttp: false },
    });
  });
});
