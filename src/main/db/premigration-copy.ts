import { readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { toCopyProtection, VerifiedCopyError, writeVerifiedCopy } from '../backup/verified-copy';
import { localToday } from '../clock';
import type { DatabaseKey } from './database-key';
import type { AppDatabase } from './open';

export type PremigrationCopyErrorKind = 'copy-failed' | 'copy-invalid';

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

const SEQUENCE_AFTER_BASE = /^(?:-(\d+))?\.bak(?:\.parcial)?$/;

function nextCopyName(filePath: string, fromVersion: number, now: Date): string {
  const base = `${basename(filePath)}.desde-v${fromVersion}-${localToday(now)}`;
  const prefix = base.toLowerCase();
  const highest = readdirSync(dirname(filePath)).reduce((current, name) => {
    const lowerName = name.toLowerCase();
    if (!lowerName.startsWith(prefix)) return current;
    const match = SEQUENCE_AFTER_BASE.exec(lowerName.slice(prefix.length));
    return match ? Math.max(current, Number(match[1] ?? 1)) : current;
  }, 0);
  return highest === 0 ? `${base}.bak` : `${base}-${highest + 1}.bak`;
}

function describeCopyError(error: unknown): PremigrationCopyError {
  if (error instanceof VerifiedCopyError && error.kind === 'copy-invalid') {
    return new PremigrationCopyError(
      'copy-invalid',
      'La copia de seguridad que se hace antes de actualizar tus datos no pasó la comprobación, así que no se cambió nada. Si el problema sigue, avisá al soporte.',
      { cause: error },
    );
  }
  return new PremigrationCopyError(
    'copy-failed',
    'No se pudo guardar la copia de seguridad que se hace antes de actualizar tus datos, así que no se cambió nada. Revisá que el disco tenga espacio, que la carpeta no sea de solo lectura y que el archivo no esté abierto en otro programa.',
    { cause: error },
  );
}

export function createPremigrationCopy(
  db: AppDatabase,
  filePath: string,
  fromVersion: number,
  now: Date = new Date(),
  { key, keyFilePath }: { key?: DatabaseKey; keyFilePath?: string } = {},
): string {
  try {
    const copyName = nextCopyName(filePath, fromVersion, now);
    writeVerifiedCopy(db, join(dirname(filePath), copyName), toCopyProtection(key, keyFilePath));
    return copyName;
  } catch (error) {
    throw describeCopyError(error);
  }
}
