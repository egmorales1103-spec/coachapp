import type { AppDatabase } from './open';

export interface Migration {
  /** Número consecutivo desde 1; es el valor que queda en PRAGMA user_version. */
  version: number;
  /** Frase corta para el equipo; nunca se muestra al usuario. */
  description: string;
  up: (db: AppDatabase) => void;
}

export type MigrationErrorKind = 'invalid-list' | 'invalid-database' | 'newer-database' | 'failed';

/** El mensaje va en español y sin datos personales: se puede mostrar tal cual. */
export class MigrationError extends Error {
  constructor(
    readonly kind: MigrationErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

/** Revisa que las versiones sean 1, 2, 3… sin repetidas ni huecos. */
function assertNumbering(migrations: readonly Migration[]): void {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new MigrationError(
        'invalid-list',
        `Las migraciones de la aplicación están mal numeradas (se esperaba la ${index + 1} y se encontró la ${migration.version}). La aplicación no puede abrir tus datos; avisá al soporte.`,
      );
    }
  });
}

function readVersion(db: AppDatabase): number {
  return db.pragma('user_version', { simple: true }) as number;
}

export interface MigrationPlan {
  /** Versión que tiene hoy el archivo (0 si es nuevo). */
  current: number;
  /** Migraciones que faltan, en el orden en que se aplicarían. */
  pending: readonly Migration[];
}

/**
 * Revisa la lista y la versión del archivo sin modificar nada, y dice qué falta.
 * Rechaza (con el mismo error que al migrar) una lista mal numerada, una versión inválida
 * o una base más nueva que la app; así quien llama puede decidir antes de tocar el disco.
 */
export function planMigrations(db: AppDatabase, migrations: readonly Migration[]): MigrationPlan {
  assertNumbering(migrations);

  const latest = migrations.length;
  const current = readVersion(db);
  // Un valor negativo recortaría la lista desde el final (slice) y saltaría migraciones.
  if (!Number.isInteger(current) || current < 0) {
    throw new MigrationError(
      'invalid-database',
      'No se pueden abrir tus datos porque la versión guardada en el archivo no es válida. No se modificó nada; avisá al soporte.',
    );
  }
  if (current > latest) {
    throw new MigrationError(
      'newer-database',
      'Tus datos fueron guardados por una versión más nueva de la aplicación. Instalá la versión más reciente para abrirlos; no se modificó nada.',
    );
  }

  return { current, pending: migrations.slice(current) };
}

/**
 * Lleva la base a la última versión aplicando, en orden, solo las migraciones que faltan.
 * Cada una corre junto con la subida de versión en una sola transacción: si falla, no queda nada a medias.
 */
export function runMigrations(db: AppDatabase, migrations: readonly Migration[]): void {
  for (const migration of planMigrations(db, migrations).pending) {
    const apply = db.transaction(() => {
      const result: unknown = migration.up(db);
      // Una promesa no se espera dentro de la transacción: el trabajo real quedaría fuera y sin deshacer.
      if (typeof (result as { then?: unknown } | null | undefined)?.then === 'function') {
        throw new MigrationError(
          'failed',
          `La migración ${migration.version} es asíncrona y no se puede aplicar: las migraciones deben ser síncronas. El cambio se deshizo y tus datos quedaron como estaban; avisá al soporte.`,
        );
      }
      // user_version es transaccional: se deshace junto con el resto si algo falla.
      db.pragma(`user_version = ${migration.version}`);
    });
    try {
      apply();
    } catch (error) {
      if (error instanceof MigrationError) throw error;
      throw new MigrationError(
        'failed',
        `No se pudo actualizar tu base de datos a la versión ${migration.version}. El cambio se deshizo y tus datos quedaron como estaban. Si el problema sigue, avisá al soporte.`,
        { cause: error },
      );
    }
  }
}
