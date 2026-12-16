import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({
  appData: '',
  quitHandlers: [] as Array<() => void>,
}));

vi.mock('electron', () => {
  class FakeWindow {
    webContents = { setWindowOpenHandler: () => undefined, on: () => undefined, send: () => {} };
    on = () => undefined;
    loadFile = async () => undefined;
    loadURL = async () => undefined;
    isDestroyed = () => false;
  }
  return {
    app: {
      isPackaged: false,
      getPath: () => electron.appData,
      setPath: () => undefined,
      setName: () => undefined,
      setAppUserModelId: () => undefined,
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      on: (event: string, handler: () => void) => {
        if (event === 'will-quit') electron.quitHandlers.push(handler);
      },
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
  electron.quitHandlers = [];
});

afterEach(() => {
  for (const quit of electron.quitHandlers) quit();
  rmSync(electron.appData, { recursive: true, force: true });
});

describe('arrancar la app', () => {
  it('borra la carpeta de comprobación que quedó de un corte', async () => {
    const dataFolder = join(electron.appData, 'coachapp-dev');
    const leftover = join(dataFolder, 'comprobando', 'abandonada');
    mkdirSync(leftover, { recursive: true });
    writeFileSync(join(leftover, 'copia.db'), 'datos de un intento cortado');

    await import('../src/main/index');
    await vi.waitFor(() => expect(electron.quitHandlers).toHaveLength(1));

    expect(existsSync(join(dataFolder, 'comprobando'))).toBe(false);
  });
});
