import { isAbsolute, join, relative } from 'node:path';
import { DATA_FOLDER } from '../shared/app-config';

export const DATA_FOLDER_VARIABLE = 'COACHDESK_CARPETA_DATOS';

export interface DataFolderSource {
  appDataPath: string;
  isPackaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
}

export function resolveDataFolder({ appDataPath, isPackaged, env }: DataFolderSource): string {
  const installedFolder = join(appDataPath, DATA_FOLDER);
  if (isPackaged) return installedFolder;
  const chosen = env[DATA_FOLDER_VARIABLE];
  const isUsable = chosen && isAbsolute(chosen) && relative(installedFolder, chosen) !== '';
  return isUsable ? chosen : join(appDataPath, `${DATA_FOLDER}-dev`);
}
