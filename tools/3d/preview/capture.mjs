import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.wasm': 'application/wasm',
};

const server = createServer((request, response) => {
  const path = normalize(join(root, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)));
  if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
  createReadStream(path).pipe(response);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/tools/3d/preview/index.html`;

if (process.argv[2] === '--serve') {
  console.log(address);
} else {
  const shots = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const browser = await chromium.launch({
    channel: process.env.PREVIEW_CHANNEL ?? 'chrome',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1280 } });
    page.on('pageerror', (error) => console.error('page', error.message));
    page.on('console', (message) => message.type() === 'error' && console.error('console', message.text()));
    await page.goto(address);
    await page.waitForFunction(() => window.studioReady);
    for (const shot of shots) {
      const info = await page.evaluate((options) => window.shoot(options), shot);
      const file = resolve(shot.out);
      mkdirSync(dirname(file), { recursive: true });
      const jpeg = file.endsWith('.jpg');
      await page.locator('canvas').screenshot({ path: file, ...(jpeg ? { type: 'jpeg', quality: 86 } : {}) });
      console.log(shot.out, info.calls, info.triangles);
    }
  } finally {
    await browser.close();
    server.close();
  }
}
