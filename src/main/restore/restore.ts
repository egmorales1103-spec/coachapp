import { copyFileSync, existsSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { RestoreErrorCode, RestoreResult } from '../../shared/restore';
import { parseIsoDate } from '../../shared/rules/date';
import { listFileNames, removeSurplusCopies } from '../backup/folder';
import { FOLDER_COPIES_KEPT, nextPreRestoreSequence, preRestoreCopyName } from '../backup/rules';
import { realPathOf } from '../backup/settings';
import { toCopyProtection, writeVerifiedCopy } from '../backup/verified-copy';
import type { DatabaseKey } from '../db/database-key';
import { exportToEncryptedFile } from '../db/encrypted-export';
import type { AppDatabase } from '../db/open';
import { logError } from '../error-log/error-log';
import { encryptPlainCopy } from './encrypt-plain-copy';
import {
  type CopyInspection,
  type CopyProblem,
  type EncryptedInspection,
  inspectCopy,
  inspectEncryptedCopy,
  probeCopy,
  withCheckingCopy,
} from './inspect';

const SPACE_MULTIPLIER = 3;

const MESSAGES: Record<RestoreErrorCode, string> = {
  'restore-copy-not-found':
    'No se encuentra la copia elegida. Si está en una memoria USB, conectala.',
  'restore-copy-invalid':
    'La copia elegida está dañada o no es una copia de tus datos. No se cambió nada.',
  'restore-copy-newer-version':
    'La copia elegida es de una versión más nueva de la app. Actualizá la app antes de restaurarla. No se cambió nada.',
  'restore-copy-unreadable':
    'No se pudo leer la copia elegida. Revisá que no esté abierta en otro programa. No se cambió nada.',
  'restore-copy-too-large':
    'La copia elegida es demasiado grande para comprobarla desde la app. No se cambió nada.',
  'restore-not-enough-space':
    'No hay espacio libre suficiente en el disco para restaurar. Liberá espacio e intentá de nuevo. No se cambió nada.',
  'restore-pre-copy-failed':
    'No se pudo guardar una copia de tus datos actuales antes de restaurar, así que no se cambió nada.',
  'restore-replace-failed':
    'No se pudo reemplazar el archivo de datos. Tus datos de antes siguen intactos; la app se reinicia con ellos.',
  'restore-in-progress': 'Ya hay una restauración en curso.',
  'restore-disabled-fictitious': 'Con datos ficticios no se puede restaurar.',
  'restore-copy-needs-secret':
    'La copia elegida es de otra contraseña. Escribí la contraseña o el código de recuperación de ese día para abrirla. No se cambió nada.',
  'restore-copy-missing-key-file':
    'A la copia elegida le falta su archivo de clave (termina en .clave) y no se puede abrir. No se cambió nada.',
  'restore-wrong-secret':
    'La contraseña o el código de recuperación no abren esa copia. No se cambió nada.',
  'restore-too-many-attempts':
    'Hubo demasiados intentos seguidos. Esperá antes de volver a probar.',
  'restore-failed': 'No se pudo restaurar la copia. Tus datos de antes siguen intactos.',
};

export const PROBLEM_CODES: Record<CopyProblem, RestoreErrorCode> = {
  missing: 'restore-copy-not-found',
  invalid: 'restore-copy-invalid',
  unreadable: 'restore-copy-unreadable',
  'too-large': 'restore-copy-too-large',
  'newer-version': 'restore-copy-newer-version',
};

export const restoreFailureMessage = (code: RestoreErrorCode): string => MESSAGES[code];

export interface RestoreOptions {
  copyPath: string;
  dataFilePath: string;
  today: string;
  isDevelopment: boolean;
  usesFictitiousData: boolean;
  appSchemaVersion?: number;
  maxInspectableBytes?: number;
  freeBytesIn?: (folder: string) => number;
  key?: DatabaseKey;
  keyFilePath?: string;
  copyKey?: DatabaseKey;
}

type SourceDecision =
  | { ok: true; recipherFrom: DatabaseKey | null | undefined }
  | { ok: false; code: RestoreErrorCode };

function decideFrom(
  inspection: CopyInspection | EncryptedInspection,
  recipherFrom: DatabaseKey | null | undefined,
): SourceDecision {
  if (inspection.ok) return { ok: true, recipherFrom };
  return {
    ok: false,
    code:
      inspection.problem === 'wrong-key'
        ? 'restore-copy-invalid'
        : PROBLEM_CODES[inspection.problem],
  };
}

function decideSource(options: RestoreOptions, dataFolder: string): SourceDecision {
  const { copyPath, appSchemaVersion, maxInspectableBytes, key, copyKey } = options;
  if (key === undefined) {
    return decideFrom(inspectCopy(copyPath, appSchemaVersion, maxInspectableBytes), undefined);
  }
  const probed = probeCopy(copyPath, {
    key,
    dataFolder,
    appSchemaVersion,
    maxInspectableBytes,
  });
  if (probed.inspection !== null) {
    return decideFrom(probed.inspection, probed.protection === 'unencrypted' ? null : undefined);
  }
  if (copyKey === undefined) {
    return {
      ok: false,
      code:
        probed.protection === 'needs-secret'
          ? 'restore-copy-needs-secret'
          : 'restore-copy-missing-key-file',
    };
  }
  return decideFrom(
    inspectEncryptedCopy(copyPath, copyKey, dataFolder, appSchemaVersion, maxInspectableBytes),
    copyKey,
  );
}

const busyDatabases = new WeakSet<AppDatabase>();

const failure = (code: RestoreErrorCode, databaseClosed = false): RestoreResult => ({
  ok: false,
  code,
  message: MESSAGES[code],
  databaseClosed,
});

function freeBytesOf(folder: string): number {
  const { bavail, bsize } = statfsSync(folder);
  return bavail * bsize;
}

function isSameFile(first: string, second: string): boolean {
  const firstReal = realPathOf(first);
  const secondReal = realPathOf(second);
  return (
    firstReal !== null &&
    secondReal !== null &&
    firstReal.toLowerCase() === secondReal.toLowerCase()
  );
}

function databaseSizeOf(db: AppDatabase): number {
  const pages = db.pragma('page_count', { simple: true }) as number;
  const pageSize = db.pragma('page_size', { simple: true }) as number;
  return pages * pageSize;
}

function removeStaleSidecars(dataFilePath: string): boolean {
  const walPath = `${dataFilePath}-wal`;
  if (existsSync(walPath) && statSync(walPath).size > 0) return false;
  rmSync(walPath, { force: true });
  rmSync(`${dataFilePath}-shm`, { force: true });
  return true;
}

function removeStagingFiles(stagingPath: string): void {
  for (const suffix of ['', '-journal', '-wal', '-shm'])
    rmSync(`${stagingPath}${suffix}`, { force: true });
}

function stageCopy(
  options: RestoreOptions,
  recipherFrom: DatabaseKey | null | undefined,
  stagingPath: string,
  dataFolder: string,
): void {
  const { copyPath, key } = options;
  if (key === undefined || recipherFrom === undefined) {
    copyFileSync(copyPath, stagingPath);
    return;
  }
  if (recipherFrom === null) {
    encryptPlainCopy(copyPath, stagingPath, key);
    return;
  }
  withCheckingCopy(copyPath, dataFolder, (checkingPath) =>
    exportToEncryptedFile(checkingPath, recipherFrom, stagingPath, key),
  );
}

function inspectStaged(
  options: RestoreOptions,
  stagingPath: string,
  dataFolder: string,
): EncryptedInspection {
  const { key, appSchemaVersion, maxInspectableBytes } = options;
  return key === undefined
    ? inspectCopy(stagingPath, appSchemaVersion, maxInspectableBytes)
    : inspectEncryptedCopy(stagingPath, key, dataFolder, appSchemaVersion, maxInspectableBytes);
}

function pruneOldPreRestoreCopies(folder: string, keepName: string, isDevelopment: boolean): void {
  try {
    removeSurplusCopies(folder, 'pre-restore', {
      keep: FOLDER_COPIES_KEPT,
      keepName,
      isDevelopment,
    });
  } catch (error) {
    logError('restore', 'prerestore-prune-failed', error);
  }
}

export function restoreFromCopy(db: AppDatabase, options: RestoreOptions): RestoreResult {
  if (options.usesFictitiousData) return failure('restore-disabled-fictitious');
  if (busyDatabases.has(db)) return failure('restore-in-progress');
  busyDatabases.add(db);
  let databaseClosed = false;
  try {
    return runRestore(db, options, () => {
      databaseClosed = true;
    });
  } catch (error) {
    logError('restore:run', 'restore-failed', error);
    return failure('restore-failed', databaseClosed);
  } finally {
    if (db.open) busyDatabases.delete(db);
  }
}

function runRestore(
  db: AppDatabase,
  options: RestoreOptions,
  markClosed: () => void,
): RestoreResult {
  const { copyPath, dataFilePath, today, isDevelopment } = options;
  const dataFolder = dirname(dataFilePath);
  const stagingPath = `${dataFilePath}.restaurando`;
  const date = parseIsoDate(today);
  if (!date.ok) {
    logError('restore:run', 'restore-date-invalid');
    return failure('restore-failed');
  }

  if (!isSameFile(db.name, dataFilePath)) {
    logError('restore:run', 'restore-data-file-mismatch');
    return failure('restore-failed');
  }
  if (isSameFile(copyPath, dataFilePath) || isSameFile(copyPath, stagingPath)) {
    return failure('restore-copy-invalid');
  }
  const source = decideSource(options, dataFolder);
  if (!source.ok) return failure(source.code);

  const freeBytesIn = options.freeBytesIn ?? freeBytesOf;
  const neededBytes = Math.max(databaseSizeOf(db), statSync(copyPath).size) * SPACE_MULTIPLIER;
  if (freeBytesIn(dataFolder) < neededBytes) {
    logError('restore:run', 'restore-not-enough-space');
    return failure('restore-not-enough-space');
  }

  const preCopyName = preRestoreCopyName(
    date.value,
    nextPreRestoreSequence(listFileNames(dataFolder), date.value),
  );
  try {
    writeVerifiedCopy(
      db,
      join(dataFolder, preCopyName),
      toCopyProtection(options.key, options.keyFilePath),
    );
  } catch (error) {
    logError('restore:run', 'restore-pre-copy-failed', error);
    return failure('restore-pre-copy-failed');
  }

  removeStagingFiles(stagingPath);
  try {
    stageCopy(options, source.recipherFrom, stagingPath, dataFolder);
    const staged = inspectStaged(options, stagingPath, dataFolder);
    if (!staged.ok) {
      const code =
        staged.problem === 'newer-version' ? 'restore-copy-newer-version' : 'restore-copy-invalid';
      logError('restore:run', code);
      removeStagingFiles(stagingPath);
      return failure(code);
    }
  } catch (error) {
    logError('restore:run', 'restore-failed', error);
    removeStagingFiles(stagingPath);
    return failure('restore-failed');
  }

  db.close();
  markClosed();
  try {
    if (!removeStaleSidecars(dataFilePath)) throw new Error('El registro de la base no está vacío');
    renameSync(stagingPath, dataFilePath);
  } catch (error) {
    logError('restore:run', 'restore-replace-failed', error);
    removeStagingFiles(stagingPath);
    return failure('restore-replace-failed', true);
  }

  pruneOldPreRestoreCopies(dataFolder, preCopyName, isDevelopment);
  return {
    ok: true,
    restoredFrom: basename(copyPath),
    preRestoreCopy: preCopyName,
    databaseClosed: true,
  };
}
