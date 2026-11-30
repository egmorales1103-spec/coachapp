import { existsSync, renameSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import type { AppDatabase } from './open';

export type PremigrationCopyErrorKind = 'copy-failed' | 'copy-invalid';

/** El mensaje va en español y sin rutas: se puede mostrar tal cual. */
export class PremigrationCopyError extends Error {
  constructor(
    readonly kind: PremigrationCopyErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PremigrationCopyError';
  }
}

const MAX_NAME_ATTEMPTS = 100;

/** Fecha local AAAA-MM-DD: es la que el coach ve en su calendario. */
function formatLocalDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Nombre que todavía no existe. Nunca se reutiliza ni se pisa una copia anterior:
 * si ya hay una del mismo día y versión (p. ej. una migración que falló y se reintentó),
 * se agrega -2, -3… Tampoco se usa un nombre cuyo archivo temporal quedó de un corte de luz.
 */
function pickFreeCopyPath(filePath: string, fromVersion: number, now: Date): string {
  const base = `${filePath}.desde-v${fromVersion}-${formatLocalDate(now)}`;
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const candidate = attempt === 1 ? `${base}.bak` : `${base}-${attempt}.bak`;
    if (!existsSync(candidate) && !existsSync(`${candidate}.parcial`)) return candidate;
  }
  throw new PremigrationCopyError(
    'copy-failed',
    'No se pudo guardar la copia de seguridad porque ya hay demasiadas copias del mismo día. No se cambió nada; avisá al soporte.',
  );
}

/** Abre la copia aparte y comprueba que sirve: íntegra y en la misma versión que el origen. */
function assertCopyIsUsable(copyPath: string, expectedVersion: number): void {
  let copy: Database.Database | undefined;
  try {
    copy = new Database(copyPath, { readonly: true, fileMustExist: true });
    const integrity = copy.pragma('integrity_check', { simple: true });
    const version = copy.pragma('user_version', { simple: true });
    if (integrity !== 'ok' || version !== expectedVersion) {
      throw new Error('La copia no coincide con el original');
    }
  } catch (cause) {
    throw new PremigrationCopyError(
      'copy-invalid',
      'La copia de seguridad que se hace antes de actualizar tus datos no pasó la comprobación, así que no se cambió nada. Si el problema sigue, avisá al soporte.',
      { cause },
    );
  } finally {
    // Cerrar siempre: abierta, Windows bloquea el archivo y no se podría renombrar.
    copy?.close();
  }
}

/** Borra solo el archivo temporal que esta misma llamada creó; nunca una copia terminada. */
function discardPartialCopy(partialPath: string): void {
  try {
    rmSync(partialPath, { force: true });
  } catch {
    // Se prioriza el error original (disco lleno, bloqueo…), que es el que explica el fallo.
    // Si el temporal queda, no se confunde con una copia: termina en «.parcial» y nunca se usa.
  }
}

/**
 * Guarda, junto al archivo de datos, una copia consistente con `VACUUM INTO` (ADR 0002)
 * y comprueba que sirve. Se escribe primero con la extensión «.parcial» y solo se
 * renombra a «.bak» cuando pasó la comprobación: un «.bak» siempre es una copia completa.
 * Si algo falla lanza PremigrationCopyError y no deja ninguna copia a medias.
 */
export function createPremigrationCopy(
  db: AppDatabase,
  filePath: string,
  fromVersion: number,
  now: Date = new Date(),
): void {
  const copyPath = pickFreeCopyPath(filePath, fromVersion, now);
  const partialPath = `${copyPath}.parcial`;
  try {
    // El destino va como parámetro, nunca concatenado en el SQL.
    db.prepare('VACUUM INTO ?').run(partialPath);
    assertCopyIsUsable(partialPath, fromVersion);
    renameSync(partialPath, copyPath);
  } catch (error) {
    discardPartialCopy(partialPath);
    if (error instanceof PremigrationCopyError) throw error;
    throw new PremigrationCopyError(
      'copy-failed',
      'No se pudo guardar la copia de seguridad que se hace antes de actualizar tus datos, así que no se cambió nada. Revisá que el disco tenga espacio, que la carpeta no sea de solo lectura y que el archivo no esté abierto en otro programa.',
      { cause: error },
    );
  }
}
