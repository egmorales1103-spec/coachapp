import { rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DailyBackupResult } from '../../shared/backup';
import { parseIsoDate } from '../../shared/rules/date';
import {
  type ChargeGenerationReport,
  generateChargesAndKeepReport,
} from '../charge-generation/generate';
import { localToday } from '../clock';
import type { DatabaseKey } from '../db/database-key';
import type { AppDatabase } from '../db/open';
import { logError } from '../error-log/error-log';
import { listFileNames, removeSurplusCopies } from './folder';
import { DAILY_BACKUPS_KEPT, dailyBackupName, needsDailyBackup } from './rules';
import { readBackupFolder } from './settings';
import { toCopyProtection, writeVerifiedCopy } from './verified-copy';

const BACKUP_FAILED: DailyBackupResult = {
  outcome: 'backup-failed',
  message:
    'No se pudo guardar la copia de respaldo de hoy. Revisá que haya espacio en el disco, que tengas permisos para escribir en la carpeta y que el archivo no esté abierto en otro programa. Las copias anteriores se conservan.',
};

const NO_FOLDER: DailyBackupResult = {
  outcome: 'no-folder',
  message: 'Todavía no elegiste una carpeta para las copias de respaldo.',
};

const FOLDER_MISSING: DailyBackupResult = {
  outcome: 'folder-missing',
  message:
    'No se encuentra la carpeta de las copias de respaldo. Si es una memoria USB, conectala; se vuelve a intentar al abrir la app.',
};

export interface DailyBackupOptions {
  settingsPath: string;
  dataFolder: string;
  today: string;
  isDevelopment: boolean;
  key?: DatabaseKey;
  keyFilePath?: string;
}

function isExistingFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function pruneDailyBackups(folder: string, newName: string, isDevelopment: boolean): boolean {
  try {
    removeSurplusCopies(folder, 'daily', {
      keep: DAILY_BACKUPS_KEPT,
      keepName: newName,
      isDevelopment,
    });
    return true;
  } catch (error) {
    logError('backup', 'prune-failed', error);
    return false;
  }
}

export function runDailyBackup(
  db: AppDatabase,
  { settingsPath, dataFolder, today, isDevelopment, key, keyFilePath }: DailyBackupOptions,
): DailyBackupResult {
  const folder = readBackupFolder(settingsPath, dataFolder);
  if (folder === null) return NO_FOLDER;
  if (!isExistingFolder(folder)) return FOLDER_MISSING;

  const date = parseIsoDate(today);
  if (!date.ok) {
    logError('backup', 'backup-failed');
    return BACKUP_FAILED;
  }
  const name = dailyBackupName(date.value);
  try {
    const names = listFileNames(folder);
    if (!needsDailyBackup(names, date.value)) return { outcome: 'already-today' };
    const leftover = `${name}.parcial`;
    if (names.includes(leftover)) rmSync(join(folder, leftover));
    writeVerifiedCopy(db, join(folder, name), toCopyProtection(key, keyFilePath));
  } catch (error) {
    logError('backup', 'backup-failed', error);
    return BACKUP_FAILED;
  }
  return {
    outcome: 'created',
    pruneFailed: !pruneDailyBackups(folder, name, isDevelopment),
  };
}

export interface StartupBackupOptions {
  settingsPath: string;
  dataFolder: string;
  isDevelopment: boolean;
  usesFictitiousData: boolean;
  today?: () => string;
  key?: DatabaseKey;
  keyFilePath?: string;
}

let latestResult: DailyBackupResult | null = null;

export const latestDailyBackupResult = (): DailyBackupResult | null => latestResult;

export function runDailyBackupAndKeepResult(
  db: AppDatabase,
  {
    settingsPath,
    dataFolder,
    isDevelopment,
    usesFictitiousData,
    today = localToday,
    key,
    keyFilePath,
  }: StartupBackupOptions,
): DailyBackupResult {
  latestResult = usesFictitiousData
    ? { outcome: 'disabled-fictitious' }
    : runDailyBackup(db, {
        settingsPath,
        dataFolder,
        today: today(),
        isDevelopment,
        key,
        keyFilePath,
      });
  return latestResult;
}

export function backUpThenGenerateCharges(
  db: AppDatabase,
  options: StartupBackupOptions,
): ChargeGenerationReport {
  runDailyBackupAndKeepResult(db, options);
  const report = generateChargesAndKeepReport(db, options.today);
  if (report.outcome === 'failed') {
    logError('day-watcher', report.problem?.code ?? 'generation-failed', {
      code: report.errorCode,
    });
  }
  return report;
}
