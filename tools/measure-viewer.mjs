import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = join(import.meta.dirname, '..', 'test-results', 'visor-lab');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
};
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:";
const SECONDS = 4;
const SCREENS = [
  { name: 'escritorio 1366x768', width: 1366, height: 768, ratio: 1, cpu: 1 },
  { name: 'escritorio 1920x1080', width: 1920, height: 1080, ratio: 1.25, cpu: 1 },
  { name: 'celular emulado 390x844', width: 390, height: 844, ratio: 3, cpu: 4 },
];
const PAGES = [
  { name: 'cuerpo', query: '' },
  { name: 'ejercicio', query: '?ejercicio=sentadilla-barra' },
];

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const file = normalize(join(ROOT, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(ROOT) || !existsSync(file)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-length': statSync(file).size,
    'content-security-policy': POLICY,
  });
  createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = `http://127.0.0.1:${server.address().port}/`;

const summarize = (frames) => {
  const ordered = [...frames].sort((first, second) => first - second);
  const total = frames.reduce((sum, frame) => sum + frame, 0);
  const at = (share) => Number(ordered[Math.floor((ordered.length - 1) * share)].toFixed(1));
  return { promedio: Number((total / frames.length).toFixed(1)), p95: at(0.95), peor: at(1) };
};

async function measure(browser, screen, page) {
  const isPhone = screen.width < 600;
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    deviceScaleFactor: screen.ratio,
    isMobile: isPhone,
    hasTouch: isPhone,
  });
  const tab = await context.newPage();
  const problems = [];
  tab.on('pageerror', (error) => problems.push(error.message));
  tab.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('404'))
      problems.push(message.text());
  });
  const session = await context.newCDPSession(tab);
  await session.send('Emulation.setCPUThrottlingRate', { rate: screen.cpu });
  await tab.goto(address + page.query);
  await tab.waitForSelector('[data-ready=true]', { timeout: 60_000 });
  const firstFrame = await tab.evaluate(() => Math.round(performance.now()));
  const downloaded = await tab.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .reduce((sum, { encodedBodySize }) => sum + encodedBodySize, 0),
  );
  await tab.waitForTimeout(1500);
  const resting = await tab.evaluate(
    () =>
      new Promise((resolve) => {
        const before = window.readStage().frames;
        setTimeout(() => resolve(window.readStage().frames - before), 1000);
      }),
  );
  const frames = await tab.evaluate(
    ({ seconds, isTurning }) =>
      new Promise((resolve) => {
        const host = document.querySelector('canvas').parentElement;
        const { left, top, width, height } = host.getBoundingClientRect();
        const send = (type, x) =>
          host.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 1,
              pointerType: 'mouse',
              clientX: x,
              clientY: top + height / 2,
              bubbles: true,
            }),
          );
        host.setPointerCapture = () => undefined;
        const times = [];
        const start = performance.now();
        let last = start;
        if (isTurning) send('pointerdown', left + width / 2);
        const tick = (now) => {
          if (now > last) times.push(now - last);
          last = now;
          if (isTurning)
            send('pointermove', left + width / 2 + Math.sin((now - start) / 500) * width * 0.4);
          if (now - start < seconds * 1000) requestAnimationFrame(tick);
          else {
            if (isTurning) send('pointerup', left + width / 2);
            resolve(times.slice(5));
          }
        };
        requestAnimationFrame(tick);
      }),
    { seconds: SECONDS, isTurning: page.name === 'cuerpo' },
  );
  const stage = await tab.evaluate(() => window.readStage());
  const { usedSize } = await session.send('Runtime.getHeapUsage');
  await context.close();
  return {
    pantalla: screen.name,
    vista: page.name,
    msPorCuadro: summarize(frames),
    cuadrosEnReposo: resting,
    primerCuadroMs: firstFrame,
    descargadoMB: Number((downloaded / 1e6).toFixed(2)),
    memoriaJsMB: Math.round(usedSize / 1e6),
    ...stage,
    problems,
  };
}

const FLAGS = ['--use-angle=d3d11', '--ignore-gpu-blocklist'];
const MODES = [
  { name: 'con sincronía vertical', flags: FLAGS },
  { name: 'sin límite', flags: [...FLAGS, '--disable-gpu-vsync', '--disable-frame-rate-limit'] },
];
try {
  for (const mode of MODES) {
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: !process.argv.includes('--ventana'),
      args: mode.flags,
    });
    try {
      for (const screen of SCREENS) {
        for (const page of PAGES) {
          console.log(
            JSON.stringify({ modo: mode.name, ...(await measure(browser, screen, page)) }),
          );
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
