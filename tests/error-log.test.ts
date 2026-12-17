import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureErrorLog,
  ERROR_LOG_FILE,
  ERROR_LOG_MAX_BYTES,
  logError,
  PREVIOUS_ERROR_LOG_FILE,
  REPEAT_WINDOW_MS,
} from '../src/main/error-log/error-log';

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return { ...real, appendFileSync: vi.fn(real.appendFileSync) };
});

let folder: string;
let clock: number;

const logPath = () => join(folder, ERROR_LOG_FILE);
const lines = () =>
  readFileSync(logPath(), 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
const configure = () => configureErrorLog({ folder, version: '0.1.0', now: () => new Date(clock) });
const fullDisk = () => Object.assign(new Error('lleno'), { code: 'ENOSPC' });
const silenceWarnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-error-log-'));
  clock = Date.parse('2026-12-17T08:00:00.000Z');
  configure();
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true, force: true });
});

describe('caso normal', () => {
  it('sin fallas no crea el archivo', () => {
    expect(existsSync(logPath())).toBe(false);
  });

  it('dos fallas distintas dejan dos líneas JSON', () => {
    logError('backup', 'backup-failed', fullDisk());
    logError('restore', 'copy-unreadable', fullDisk());
    expect(lines()).toMatchObject([
      { area: 'backup', problem: 'backup-failed', code: 'ENOSPC', repeated: 0 },
      { area: 'restore', problem: 'copy-unreadable', code: 'ENOSPC', repeated: 0 },
    ]);
  });

  it('la misma falla 60 veces en una hora deja una línea y luego cuenta 59', () => {
    const error = fullDisk();
    for (let minute = 0; minute < 60; minute += 1) {
      logError('day-watcher', 'generation-failed', error);
      clock += REPEAT_WINDOW_MS / 60;
    }
    expect(lines()).toHaveLength(1);
    logError('day-watcher', 'generation-failed', error);
    expect(lines().map((line) => line.repeated)).toEqual([0, 59]);
  });

  it('con el reloj atrasado un año sigue escribiendo una línea por hora', () => {
    const error = fullDisk();
    clock = Date.parse('2027-12-17T08:00:00.000Z');
    logError('day-watcher', 'generation-failed', error);
    clock = Date.parse('2026-12-17T08:00:00.000Z');
    for (let hour = 0; hour < 5; hour += 1) {
      logError('day-watcher', 'generation-failed', error);
      clock += REPEAT_WINDOW_MS;
    }
    expect(lines()).toHaveLength(6);
  });

  it('un atraso corto del reloj no saltea el freno y luego cuenta lo omitido', () => {
    const error = fullDisk();
    logError('day-watcher', 'generation-failed', error);
    clock -= REPEAT_WINDOW_MS / 6;
    logError('day-watcher', 'generation-failed', error);
    clock += REPEAT_WINDOW_MS * 2;
    logError('day-watcher', 'generation-failed', error);
    expect(lines().map((line) => line.repeated)).toEqual([0, 1]);
  });

  it('una línea cortada no se pega con la siguiente', () => {
    writeFileSync(logPath(), '{"at":"cortada');
    logError('backup', 'backup-failed', fullDisk());
    logError('restore', 'restore-failed', fullDisk());
    const written = readFileSync(logPath(), 'utf8').trimEnd().split('\n');
    expect(written[0]).toBe('{"at":"cortada');
    expect(written.slice(1).map((line) => JSON.parse(line).area)).toEqual(['backup', 'restore']);
  });

  it('al pasar de 512 KB rota y nunca quedan más de dos archivos', () => {
    for (let round = 0; round < 3; round += 1) {
      writeFileSync(logPath(), 'x'.repeat(ERROR_LOG_MAX_BYTES));
      configure();
      logError('backup', 'backup-failed', fullDisk());
    }
    expect(readdirSync(folder).sort()).toEqual([PREVIOUS_ERROR_LOG_FILE, ERROR_LOG_FILE]);
    expect(lines()).toHaveLength(1);
    expect(statSync(join(folder, PREVIOUS_ERROR_LOG_FILE)).size).toBe(ERROR_LOG_MAX_BYTES);
  });
});

describe('servicio externo caído', () => {
  function expectSilentFailure(): void {
    const warn = silenceWarnings();
    expect(() => logError('backup', 'backup-failed', fullDisk())).not.toThrow();
    expect(() => logError('restore', 'restore-failed', fullDisk())).not.toThrow();
    expect(warn.mock.calls).toEqual([['No se pudo escribir en el registro de errores.']]);
  }

  it('errores.log es una carpeta', () => {
    mkdirSync(logPath());
    expectSilentFailure();
  });

  it('no se puede rotar', () => {
    writeFileSync(logPath(), 'x'.repeat(ERROR_LOG_MAX_BYTES));
    mkdirSync(join(folder, PREVIOUS_ERROR_LOG_FILE, 'ocupada'), { recursive: true });
    expectSilentFailure();
    expect(statSync(logPath()).size).toBe(ERROR_LOG_MAX_BYTES);
  });

  it('errores.log es de solo lectura', () => {
    writeFileSync(logPath(), '');
    chmodSync(logPath(), 0o444);
    try {
      expectSilentFailure();
    } finally {
      chmodSync(logPath(), 0o666);
    }
  });

  it.each(['ENOSPC', 'EBUSY'])('al escribir da %s', (code) => {
    const fail = () => {
      throw Object.assign(new Error(code), { code });
    };
    vi.mocked(appendFileSync).mockImplementationOnce(fail).mockImplementationOnce(fail);
    expectSilentFailure();
  });

  it('una línea que no se pudo escribir no cuenta como escrita', () => {
    silenceWarnings();
    vi.mocked(appendFileSync).mockImplementationOnce(() => {
      throw new Error('lleno');
    });
    logError('backup', 'backup-failed', fullDisk());
    logError('backup', 'backup-failed', fullDisk());
    expect(lines()).toHaveLength(1);
  });

  it('la carpeta ya no existe', () => {
    rmSync(folder, { recursive: true, force: true });
    expectSilentFailure();
  });
});
