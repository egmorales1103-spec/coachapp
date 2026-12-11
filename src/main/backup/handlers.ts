import { realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { BackupStatus } from '../../shared/backup';
import { fail, ok, type Result } from '../../shared/result';
import type { IsoDate } from '../../shared/rules/date';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { readToday } from '../handler-input';
import { latestDailyBackupResult, runDailyBackupAndKeepResult } from './daily';
import { listFileNames } from './folder';
import { parseCopyName } from './rules';
import { isNetworkPath, readBackupFolder, saveBackupFolder } from './settings';

export interface BackupContext {
  db: AppDatabase;
  settingsPath: string;
  dataFolder: string;
  isDevelopment: boolean;
  usesFictitiousData: boolean;
  pickFolder: () => Promise<string | null>;
  today?: () => string;
}

const FOLDER_NOT_CHOSEN = 'No se eligió ninguna carpeta. Se sigue usando la anterior.';
const FOLDER_NOT_WRITABLE =
  'No se puede guardar en esa carpeta. Elegí otra y revisá que no sea de solo lectura ni esté protegida.';
const FOLDER_IS_DATA_FOLDER =
  'Esa es la carpeta donde la app guarda sus datos. Elegí otra, de preferencia en una memoria USB o en una carpeta sincronizada.';
const FOLDER_IS_NETWORK =
  'Las carpetas de red todavía no se pueden usar. Elegí una carpeta de esta computadora, una memoria USB o una carpeta sincronizada.';
const SETTINGS_SAVE_FAILED =
  'No se pudo guardar la carpeta elegida. Revisá que el disco tenga espacio y probá de nuevo.';
const STATUS_FAILED =
  'No se pudo leer el estado del respaldo. Probá de nuevo; si sigue pasando, avisá al soporte.';

function newestBackupDate(folder: string | null, today: IsoDate): IsoDate | null {
  if (folder === null) return null;
  try {
    const dates = listFileNames(folder).flatMap((name) => {
      const copy = parseCopyName(name);
      return copy?.kind === 'daily' && copy.date <= today ? [copy.date] : [];
    });
    return dates.sort().at(-1) ?? null;
  } catch {
    return null;
  }
}

function readStatus(context: BackupContext): Result<BackupStatus> {
  const today = readToday(context.today ?? localToday);
  if (!today.ok) return today;
  const folder = readBackupFolder(context.settingsPath);
  return ok({
    folder,
    lastBackupOn: newestBackupDate(folder, today.value),
    lastAttempt: latestDailyBackupResult(),
    today: today.value,
  });
}

export function getBackupStatusHandler(context: BackupContext): Result<BackupStatus> {
  try {
    return readStatus(context);
  } catch {
    return fail('status-failed', STATUS_FAILED);
  }
}

export function runBackupNowHandler(context: BackupContext): Result<BackupStatus> {
  runDailyBackupAndKeepResult(context.db, context);
  return getBackupStatusHandler(context);
}

function isInside(folder: string, container: string): boolean {
  const path = relative(container, folder);
  return path === '' || (path.split(sep)[0] !== '..' && !isAbsolute(path));
}

function canWriteInside(folder: string): boolean {
  const probe = join(folder, `.coachdesk-prueba-${process.pid}-${Date.now()}`);
  try {
    writeFileSync(probe, 'prueba', { flag: 'wx' });
    rmSync(probe);
    return true;
  } catch {
    rmSync(probe, { force: true });
    return false;
  }
}

function realPathOf(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export async function chooseBackupFolderHandler(
  context: BackupContext,
): Promise<Result<BackupStatus>> {
  const picked = await context.pickFolder();
  if (picked === null) return fail('folder-not-chosen', FOLDER_NOT_CHOSEN);
  if (isNetworkPath(picked)) return fail('folder-is-network', FOLDER_IS_NETWORK);
  const folder = realPathOf(picked);
  if (folder !== null && isNetworkPath(folder)) return fail('folder-is-network', FOLDER_IS_NETWORK);
  if (folder === null || !isDirectory(folder))
    return fail('folder-not-writable', FOLDER_NOT_WRITABLE);
  if (isInside(folder, realPathOf(context.dataFolder) ?? context.dataFolder)) {
    return fail('folder-is-data-folder', FOLDER_IS_DATA_FOLDER);
  }
  if (!canWriteInside(folder)) return fail('folder-not-writable', FOLDER_NOT_WRITABLE);
  try {
    saveBackupFolder(context.settingsPath, folder);
  } catch {
    return fail('settings-save-failed', SETTINGS_SAVE_FAILED);
  }
  return runBackupNowHandler(context);
}
