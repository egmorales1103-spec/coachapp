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

/**
 * Texto para el usuario cuando el arranque se frena. Nunca incluye la ruta del
 * archivo (lleva el nombre de usuario de Windows) ni el contenido de la base.
 */
export function describeStartupError(error: unknown): string {
  // Antes que el código de SQLite: la copia falla por las mismas causas (disco lleno, bloqueo)
  // y su mensaje ya dice que no se cambió nada.
  if (error instanceof PremigrationCopyError) return error.message;
  const code = errorCode(error);
  if (code && FILE_PROBLEM_CODES.some((known) => code.startsWith(known))) {
    return 'No se pudo escribir en el archivo de datos. Revisá que no esté abierto en otro programa, que no sea de solo lectura y que el disco tenga espacio. El archivo no se modificó.';
  }
  if (error instanceof MigrationError || error instanceof WrongKeyOrCorruptError)
    return error.message;
  return 'No se pudo abrir el archivo de datos. Si el problema sigue, avisá al soporte; el archivo no se modificó.';
}
