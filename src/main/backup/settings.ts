import { readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { logError } from '../error-log/error-log';

export const BACKUP_SETTINGS_FILE = 'respaldo.json';
const SETTINGS_VERSION = 1;

export const isNetworkPath = (path: string): boolean =>
  path.startsWith('\\\\') || path.startsWith('//');

const isUsableFolder = (folder: unknown): folder is string =>
  typeof folder === 'string' &&
  isAbsolute(folder) &&
  !folder.includes('\0') &&
  !isNetworkPath(folder);

export function realPathOf(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    return null;
  }
}

export function isInside(folder: string, container: string): boolean {
  const path = relative(container, folder);
  return path === '' || (path.split(sep)[0] !== '..' && !isAbsolute(path));
}

function resolveWithMissingTail(path: string): string {
  const missingSegments: string[] = [];
  let current = path;
  for (;;) {
    const resolved = realPathOf(current);
    if (resolved !== null) return join(resolved, ...missingSegments.reverse());
    const parent = dirname(current);
    if (parent === current) return path;
    missingSegments.push(basename(current));
    current = parent;
  }
}

export const isInsideDataFolder = (folder: string, dataFolder: string): boolean =>
  isInside(resolveWithMissingTail(folder), resolveWithMissingTail(dataFolder));

export function readBackupFolder(settingsPath: string, dataFolder: string): string | null {
  let stored: unknown;
  try {
    stored = JSON.parse(readFileSync(settingsPath, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logError('backup', 'settings-read-failed', error);
    }
    return null;
  }
  if (typeof stored !== 'object' || stored === null) return null;
  const { version, folder } = stored as { version?: unknown; folder?: unknown };
  if (version !== SETTINGS_VERSION || !isUsableFolder(folder)) return null;
  return isInsideDataFolder(folder, dataFolder) ? null : folder;
}

export function saveBackupFolder(settingsPath: string, folder: string): void {
  if (!isUsableFolder(folder)) {
    throw new TypeError('La carpeta de respaldo debe ser una ruta completa.');
  }
  const temporaryPath = `${settingsPath}.parcial`;
  try {
    writeFileSync(temporaryPath, JSON.stringify({ version: SETTINGS_VERSION, folder }), {
      flush: true,
    });
    renameSync(temporaryPath, settingsPath);
  } catch (error) {
    rmSync(temporaryPath, { force: true });
    throw error;
  }
}
