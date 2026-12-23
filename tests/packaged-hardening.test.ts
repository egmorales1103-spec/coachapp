import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import config from '../electron-builder.config';
import { isDebuggingLaunch } from '../src/main/security/debug-launch';

const electron = vi.hoisted(() => ({
  appData: '',
  argv: [] as string[],
  exitCodes: [] as number[],
  windows: [] as Array<{ webPreferences?: Record<string, unknown> }>,
  locks: 0,
}));

vi.mock('electron', () => {
  class FakeWindow {
    constructor(options: { webPreferences?: Record<string, unknown> }) {
      electron.windows.push(options);
    }
    webContents = { setWindowOpenHandler: () => undefined, on: () => undefined, send: () => {} };
    on = () => undefined;
    loadFile = async () => undefined;
    loadURL = async () => undefined;
    isDestroyed = () => false;
  }
  return {
    app: {
      isPackaged: true,
      commandLine: { hasSwitch: () => false },
      getVersion: () => '0.0.0',
      getPath: () => electron.appData,
      setPath: () => undefined,
      setName: () => undefined,
      setAppUserModelId: () => undefined,
      requestSingleInstanceLock: () => {
        electron.locks += 1;
        return true;
      },
      whenReady: () => Promise.resolve(),
      on: () => undefined,
      quit: () => undefined,
      exit: (code: number) => electron.exitCodes.push(code),
    },
    BrowserWindow: FakeWindow,
    dialog: { showErrorBox: () => undefined },
    ipcMain: { handle: () => undefined },
    powerMonitor: { on: () => undefined },
    shell: {},
  };
});

const launch = (argument: string, isPackaged = true) =>
  isDebuggingLaunch({
    isPackaged,
    argv: ['CoachDesk.exe', argument],
    hasSwitch: () => false,
  });

describe('parámetros que abren la depuración', () => {
  it.each([
    '--remote-debugging-port=9333',
    '--remote-debugging-port',
    '--remote-debugging-port=0',
    '--REMOTE-DEBUGGING-PORT=9333',
    '--Remote-Debugging-Port=9333',
    '-remote-debugging-port=9333',
    '/remote-debugging-port=9333',
    '  --remote-debugging-port=9333 ',
    '--remote-debugging-pipe',
    '--remote-debugging-pipe=cbor',
    '/Remote-Debugging-Pipe',
    '--gpu-launcher=malware.exe',
    '--gpu-launcher',
    '-gpu-launcher=malware.exe',
    '/GPU-Launcher=malware.exe',
    '  --gpu-launcher=malware.exe ',
    '--renderer-cmd-prefix=malware.exe',
    '-renderer-cmd-prefix=malware.exe',
    '/Renderer-Cmd-Prefix=malware.exe',
    '--utility-cmd-prefix=malware.exe',
    '-utility-cmd-prefix=malware.exe',
    '/Utility-Cmd-Prefix=malware.exe',
    '--browser-subprocess-path=malware.exe',
    '-browser-subprocess-path=malware.exe',
    '/Browser-Subprocess-Path=malware.exe',
    '--no-sandbox',
    '-no-sandbox',
    '/No-Sandbox',
    '--NO-SANDBOX',
  ])('rechaza %j en la app instalada', (argument) => {
    expect(launch(argument)).toBe(true);
  });

  it.each([
    '--disable-gpu',
    '--inicio=rapido',
    'remote-debugging-port=9333',
    'C:\\datos\\remote-debugging-port',
    '--remote-debugging-portal',
    '--x-remote-debugging-port=1',
    'C:\\datos\\gpu-launcher\\app.exe',
    '--carpeta=C:\\datos\\gpu-launcher',
    '--no-sandboxed',
    '',
  ])('deja abrir con %j', (argument) => {
    expect(launch(argument)).toBe(false);
  });

  it('en desarrollo no rechaza nada', () => {
    expect(launch('--remote-debugging-port=9333', false)).toBe(false);
  });

  it('rechaza lo que Chromium reconoce aunque el texto no coincida', () => {
    const hasSwitch = (name: string) => name === 'remote-debugging-pipe';

    expect(isDebuggingLaunch({ isPackaged: true, argv: [], hasSwitch })).toBe(true);
  });
});

describe('arrancar la app instalada', () => {
  const originalArgv = process.argv;
  const dataFolder = () => join(electron.appData, 'coachapp');
  const logPath = () => join(dataFolder(), 'errores.log');

  async function start(...extra: string[]) {
    process.argv = ['CoachDesk.exe', ...extra];
    await import('../src/main/index');
    await new Promise((resolve) => setImmediate(resolve));
  }

  beforeEach(() => {
    vi.resetModules();
    electron.appData = mkdtempSync(join(tmpdir(), 'coachdesk-instalada-'));
    electron.exitCodes = [];
    electron.windows = [];
    electron.locks = 0;
  });

  afterEach(() => {
    process.argv = originalArgv;
    rmSync(electron.appData, { recursive: true, force: true });
  });

  it('abre sin herramientas de desarrollo y con el aislamiento activo', async () => {
    await start('--disable-gpu');

    expect(electron.exitCodes).toEqual([]);
    expect(electron.windows).toHaveLength(1);
    expect(electron.windows[0]?.webPreferences).toMatchObject({
      devTools: false,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    });
  });

  it('con un parámetro de depuración se cierra sin ventana ni datos y lo registra', async () => {
    await start('--remote-debugging-port=9333', 'C:\\Users\\egarcia\\secreto.txt');

    expect(electron.exitCodes).toEqual([1]);
    expect(electron.windows).toEqual([]);
    expect(electron.locks).toBe(0);
    expect(existsSync(join(dataFolder(), 'datos.db'))).toBe(false);
    const written = readFileSync(logPath(), 'utf8');
    expect(JSON.parse(written)).toMatchObject({ area: 'startup', problem: 'debugging-switch' });
    for (const secret of ['9333', 'remote', 'egarcia', 'secreto', 'CoachDesk.exe']) {
      expect(written).not.toContain(secret);
    }
  });

  it('si no se puede escribir el registro, se cierra igual', async () => {
    mkdirSync(logPath(), { recursive: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await start('--remote-debugging-pipe');

    expect(electron.exitCodes).toEqual([1]);
    expect(electron.windows).toEqual([]);
    warn.mockRestore();
  });
});

describe('configuración del instalador', () => {
  it('cierra las puertas de depuración del ejecutable', () => {
    expect(config.electronFuses).toEqual({
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
    });
  });

  it('desinstalar nunca borra los datos del coach', () => {
    expect(config.nsis?.deleteAppDataOnUninstall).toBe(false);
  });
});
