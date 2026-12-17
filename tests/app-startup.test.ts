import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({
  appData: '',
  contentsHandlers: new Map<string, (...args: unknown[]) => void>(),
}));

vi.mock('electron', () => {
  class FakeWindow {
    webContents = {
      setWindowOpenHandler: () => undefined,
      on: (event: string, handler: (...args: unknown[]) => void) => {
        electron.contentsHandlers.set(event, handler);
      },
      send: () => {},
    };
    on = () => undefined;
    loadFile = async () => undefined;
    loadURL = async () => undefined;
    isDestroyed = () => false;
  }
  return {
    app: {
      isPackaged: false,
      getVersion: () => '0.0.0',
      getPath: () => electron.appData,
      setPath: () => undefined,
      setName: () => undefined,
      setAppUserModelId: () => undefined,
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      on: () => undefined,
      quit: () => undefined,
      exit: () => undefined,
    },
    BrowserWindow: FakeWindow,
    dialog: { showErrorBox: () => undefined },
    ipcMain: { handle: () => undefined },
    powerMonitor: { on: () => undefined },
    shell: {},
  };
});

beforeEach(() => {
  electron.appData = mkdtempSync(join(tmpdir(), 'coachdesk-arranque-'));
});

afterEach(() => {
  rmSync(electron.appData, { recursive: true, force: true });
});

describe('arrancar la app', () => {
  it('borra la carpeta de comprobación que quedó de un corte', async () => {
    const dataFolder = join(electron.appData, 'coachapp-dev');
    const leftover = join(dataFolder, 'comprobando', 'abandonada');
    mkdirSync(leftover, { recursive: true });
    writeFileSync(join(leftover, 'copia.db'), 'datos de un intento cortado');

    await import('../src/main/index');

    await vi.waitFor(() => expect(existsSync(join(dataFolder, 'comprobando'))).toBe(false));
  });

  it('una falla del preload queda registrada sin mensaje ni rutas', async () => {
    vi.resetModules();
    electron.contentsHandlers.clear();
    await import('../src/main/index');
    await vi.waitFor(() => expect(electron.contentsHandlers.has('console-message')).toBe(true));

    const failure = new TypeError('Mariana Quesada 8888-7777');
    failure.stack = `TypeError: ${failure.message}\n    at C:\\Users\\egarcia\\out\\preload\\index.cjs:12:5`;
    electron.contentsHandlers.get('preload-error')?.({}, 'C:\\Users\\egarcia\\index.cjs', failure);

    const written = readFileSync(join(electron.appData, 'coachapp-dev', 'errores.log'), 'utf8');
    expect(JSON.parse(written)).toMatchObject({
      area: 'window',
      problem: 'preload-error',
      name: 'TypeError',
      place: 'index.cjs:12:5',
    });
    for (const secret of ['Mariana', '8888', 'egarcia']) expect(written).not.toContain(secret);
  });
});
