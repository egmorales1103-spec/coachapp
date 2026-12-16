import { KeyFileError } from '../security/key-file';
import { WrongKeyOrCorruptError } from './database-key';
import { MigrationError } from './migrate';
import { PremigrationCopyError } from './premigration-copy';

const FILE_PROBLEM_CODES = ['SQLITE_BUSY', 'SQLITE_LOCKED', 'SQLITE_READONLY', 'SQLITE_FULL'];

function errorCode(error: unknown): string | undefined {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    return errorCode(error.cause);
  }
  return undefined;
}

export function describeStartupError(error: unknown): string {
  if (error instanceof PremigrationCopyError) return error.message;
  if (error instanceof KeyFileError && error.kind === 'key-file-missing') {
    return 'Falta el archivo de clave de tus datos (datos.db.clave), así que no se pueden abrir. No se modificó nada.';
  }
  const code = errorCode(error);
  if (code && FILE_PROBLEM_CODES.some((known) => code.startsWith(known))) {
    return 'No se pudo escribir en el archivo de datos. Revisá que no esté abierto en otro programa, que no sea de solo lectura y que el disco tenga espacio. El archivo no se modificó.';
  }
  if (error instanceof MigrationError || error instanceof WrongKeyOrCorruptError)
    return error.message;
  return 'No se pudo abrir el archivo de datos. Si el problema sigue, avisá al soporte; el archivo no se modificó.';
}
