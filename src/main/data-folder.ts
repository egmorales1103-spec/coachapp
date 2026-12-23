import { isAbsolute, join } from 'node:path';
import { DATA_FOLDER } from '../shared/app-config';

export const DATA_FOLDER_VARIABLE = 'COACHDESK_CARPETA_DATOS';

export interface DataFolderSource {
  appDataPath: string;
  isPackaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
}

export function resolveDataFolder({ appDataPath, isPackaged, env }: DataFolderSource): string {
  if (isPackaged) return join(appDataPath, DATA_FOLDER);
  const chosen = env[DATA_FOLDER_VARIABLE];
  return chosen && isAbsolute(chosen) ? chosen : join(appDataPath, `${DATA_FOLDER}-dev`);
}
