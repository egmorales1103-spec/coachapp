import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backUpThenGenerateCharges, runDailyBackup } from '../src/main/backup/daily';
import { saveBackupFolder } from '../src/main/backup/settings';
import { createDayWatcher } from '../src/main/charge-generation/day-watcher';
import type { ChargeGenerationReport } from '../src/main/charge-generation/generate';
import { logError } from '../src/main/error-log/error-log';
import { createKeyMaterial, unlockWithPassword, writeKeyFile } from '../src/main/security/key-file';
import { openTestDatabase } from './support/test-database';

vi.mock('../src/main/error-log/error-log', { spy: true });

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

  it('una generación de cobros fallida se registra con el código del reporte', () => {
    const db = openTestDatabase();
    db.close();
    const report = backUpThenGenerateCharges(db, {
      ...backupOptions(),
      today: () => '2026-12-17',
      usesFictitiousData: true,
    });
    expect(report.outcome).toBe('failed');
    expect(calls()).toEqual([['day-watcher', 'generation-failed', { code: report.errorCode }]]);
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
