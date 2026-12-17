import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backUpThenGenerateCharges, runDailyBackup } from '../src/main/backup/daily';
import { saveBackupFolder } from '../src/main/backup/settings';
import { createDayWatcher } from '../src/main/charge-generation/day-watcher';
import type { ChargeGenerationReport } from '../src/main/charge-generation/generate';
import { openDatabase } from '../src/main/db/open';
import { toLogEntry } from '../src/main/error-log/entry';
import { logError } from '../src/main/error-log/error-log';
import { inspectCopy } from '../src/main/restore/inspect';
import { restoreFromCopy } from '../src/main/restore/restore';
import { createKeyMaterial, unlockWithPassword, writeKeyFile } from '../src/main/security/key-file';
import { openTestDatabase } from './support/test-database';

vi.mock('../src/main/error-log/error-log', { spy: true });

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return { ...real, readFileSync: vi.fn(real.readFileSync) };
});

let folder: string;

const calls = () => vi.mocked(logError).mock.calls;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-log-flows-'));
  vi.mocked(logError).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(folder, { recursive: true, force: true });
});

function backupOptions() {
  const settingsPath = join(folder, 'respaldo.json');
  const dataFolder = join(folder, 'datos');
  mkdirSync(dataFolder);
  return { settingsPath, dataFolder, today: '2026-12-17', isDevelopment: true };
}

describe('respaldo', () => {
  it('sin carpeta elegida o con la memoria desconectada no registra nada', () => {
    const db = openTestDatabase();
    const options = backupOptions();
    expect(runDailyBackup(db, options).outcome).toBe('no-folder');
    saveBackupFolder(options.settingsPath, join(folder, 'usb'));
    expect(runDailyBackup(db, options).outcome).toBe('folder-missing');
    db.close();
    expect(calls()).toEqual([]);
  });

  it('una copia que falla se registra con su causa', () => {
    const db = openTestDatabase();
    const options = backupOptions();
    mkdirSync(join(folder, 'copias'));
    saveBackupFolder(options.settingsPath, join(folder, 'copias'));
    db.close();
    expect(runDailyBackup(db, options).outcome).toBe('backup-failed');
    expect(calls()).toEqual([['backup', 'backup-failed', expect.any(Error)]]);
  });

  it('una generación de cobros fallida deja una sola línea con la causa técnica', () => {
    const db = openTestDatabase();
    db.close();
    const report = backUpThenGenerateCharges(db, {
      ...backupOptions(),
      today: () => '2026-12-17',
      usesFictitiousData: true,
    });
    expect(report).toMatchObject({
      outcome: 'failed',
      errorCode: 'unexpected',
      problem: { code: 'generation-failed' },
    });
    expect(report).not.toHaveProperty('cause');
    expect(calls()).toEqual([['day-watcher', 'generation-failed', expect.any(TypeError)]]);
    const [area, problem, error] = calls()[0] ?? ['startup', ''];
    const entry = toLogEntry({ at: new Date(), version: '0.0.0', area, problem, error });
    expect(entry).toMatchObject({ name: 'TypeError' });
    expect(entry.place).toMatch(/^generate\.ts:\d+:\d+$/);
  });

  it('una generación que no puede empezar deja una sola línea', () => {
    const db = openTestDatabase();
    backUpThenGenerateCharges(db, {
      ...backupOptions(),
      today: () => 'ayer',
      usesFictitiousData: true,
    });
    db.close();
    expect(calls()).toEqual([['day-watcher', 'today-invalid', undefined]]);
  });
});

describe('vigilante del día', () => {
  it('si avisar a la interfaz lanza, lo registra y sigue revisando', () => {
    vi.useFakeTimers();
    const failed: ChargeGenerationReport = {
      today: null,
      outcome: 'failed',
      lastSeenOn: null,
      generated: [],
      skipped: [],
      problem: null,
      errorCode: null,
    };
    const generate = vi.fn(() => failed);
    const watcher = createDayWatcher({
      initialReport: failed,
      generate,
      onReport: () => {
        throw new TypeError('Object has been destroyed');
      },
      intervalMs: 10,
    });
    expect(() => vi.advanceTimersByTime(20)).not.toThrow();
    watcher.stop();
    expect(generate).toHaveBeenCalledTimes(2);
    expect(calls()[0]).toEqual(['day-watcher', 'report-notice-failed', expect.any(TypeError)]);
  });
});

describe('seguridad', () => {
  const secrets = { password: 'contraseña-larga-1', recoveryCode: 'BBBB-CCCC-DDDD-FFFF-GGGG' };
  const params = { N: 2 ** 10, r: 8, p: 1 };

  it('una contraseña incorrecta no se registra', async () => {
    const { keyFile } = await createKeyMaterial(secrets, params);
    await expect(unlockWithPassword(keyFile, 'otra-contraseña')).rejects.toThrow();
    expect(calls()).toEqual([]);
  });

  it('un archivo de clave que no se puede guardar se registra con su causa', async () => {
    const { keyFile } = await createKeyMaterial(secrets, params);
    const path = join(folder, 'datos.db.clave');
    mkdirSync(path);
    writeFileSync(join(path, 'ocupado'), 'x');
    expect(() => writeKeyFile(path, keyFile)).toThrow();
    expect(calls()).toEqual([['security', 'key-file-write-failed', expect.any(Error)]]);
  });
});

describe('comprobar una copia', () => {
  function copyFile(content: string): string {
    const path = join(folder, 'copia.db');
    writeFileSync(path, content);
    return path;
  }

  it.each(['EIO', 'EMFILE', 'UNKNOWN', 'SQLITE_FULL', undefined])(
    'una falla técnica %s se registra y la copia sigue como inválida',
    (code) => {
      const path = copyFile('x');
      const failure = Object.assign(new Error('falla'), { code });
      vi.mocked(readFileSync).mockImplementationOnce(() => {
        throw failure;
      });
      expect(inspectCopy(path)).toEqual({ ok: false, problem: 'invalid' });
      expect(calls()).toEqual([['restore', 'copy-check-failed', failure]]);
    },
  );

  it('un archivo que no es una base o que no está no se registra', () => {
    expect(inspectCopy(copyFile('no es una base '.repeat(100)))).toEqual({
      ok: false,
      problem: 'invalid',
    });
    expect(inspectCopy(join(folder, 'no-existe.db'))).toEqual({ ok: false, problem: 'missing' });
    expect(calls()).toEqual([]);
  });
});

describe('restaurar con datos que no permiten empezar', () => {
  it.each([
    ['restore-date-invalid', 'ayer', true],
    ['restore-data-file-mismatch', '2026-12-17', false],
  ])('%s queda registrado', (problem, today, usesOwnFile) => {
    const db = openDatabase(join(folder, 'datos.db'));
    const result = restoreFromCopy(db, {
      copyPath: join(folder, 'copia.db'),
      dataFilePath: usesOwnFile ? db.name : join(folder, 'otro.db'),
      today,
      isDevelopment: true,
      usesFictitiousData: false,
    });
    db.close();
    expect(result).toMatchObject({ ok: false, code: 'restore-failed' });
    expect(calls()).toEqual([['restore:run', problem]]);
  });
});

describe('restaurar sin espacio', () => {
  it('queda registrado y la respuesta no cambia', () => {
    const db = openDatabase(join(folder, 'datos.db'));
    const copyPath = join(folder, 'copia.db');
    db.prepare('VACUUM INTO ?').run(copyPath);
    const result = restoreFromCopy(db, {
      copyPath,
      dataFilePath: db.name,
      today: '2026-12-17',
      isDevelopment: true,
      usesFictitiousData: false,
      freeBytesIn: () => 0,
    });
    db.close();
    expect(result).toMatchObject({
      ok: false,
      code: 'restore-not-enough-space',
      databaseClosed: false,
    });
    expect(calls()).toEqual([['restore:run', 'restore-not-enough-space']]);
  });
});
