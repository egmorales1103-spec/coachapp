import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { StartupState } from '../../shared/security';
import { isPlainSqliteFile } from '../db/file-header';
import { KEY_FILE_NAME } from './key-file';

export interface DataPaths {
  data: string;
  keyFile: string;
  encrypting: string;
}

export function dataPathsIn(folder: string): DataPaths {
  const data = join(folder, 'datos.db');
  return { data, keyFile: join(folder, KEY_FILE_NAME), encrypting: `${data}.cifrando` };
}

export function readStartupState(folder: string): StartupState {
  const paths = dataPathsIn(folder);
  const hasKeyFile = existsSync(paths.keyFile);
  const hasData = existsSync(paths.data) && statSync(paths.data).size > 0;
  const isPlain = hasData && isPlainSqliteFile(paths.data);
  if (hasKeyFile) return { status: 'unlock', encryptionPending: isPlain };
  if (!hasData) return { status: 'create', encryptionPending: false };
  return { status: isPlain ? 'protect-existing' : 'missing-key-file', encryptionPending: false };
}
