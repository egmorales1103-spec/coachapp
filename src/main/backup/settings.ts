import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

export const BACKUP_SETTINGS_FILE = 'respaldo.json';
const SETTINGS_VERSION = 1;

export const isNetworkPath = (path: string): boolean =>
  path.startsWith('\\\\') || path.startsWith('//');

const isUsableFolder = (folder: unknown): folder is string =>
  typeof folder === 'string' &&
  isAbsolute(folder) &&
  !folder.includes('\0') &&
  !isNetworkPath(folder);

export function readBackupFolder(settingsPath: string): string | null {
  let stored: unknown;
  try {
    stored = JSON.parse(readFileSync(settingsPath, 'utf8'));
  } catch {
    return null;
  }
  if (typeof stored !== 'object' || stored === null) return null;
  const { version, folder } = stored as { version?: unknown; folder?: unknown };
  return version === SETTINGS_VERSION && isUsableFolder(folder) ? folder : null;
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
