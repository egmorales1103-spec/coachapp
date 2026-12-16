import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';
import {
  chooseRestoreFileHandler,
  createCopyTokens,
  listRestoreCopiesHandler,
  type RestoreContext,
  restoreCopyHandler,
  TOKEN_LIFETIME_MS,
} from '../src/main/restore/handlers';
import type { RestoreCandidateView } from '../src/shared/restore';
import type { Result } from '../src/shared/result';

const TODAY = '2026-12-11';
const FORBIDDEN_IN_VIEW = /[A-Za-z]:\\|coachdesk-restaurar|datos\.db|\.bak|respaldo-2026/;

let root: string;
let dataFolder: string;
let backupFolder: string;
let dataFile: string;
let opened: AppDatabase[];
let calls: { restarts: number; watcherStops: number; notices: string[] };

function openData(): AppDatabase {
  const db = openDatabase(dataFile);
  opened.push(db);
  return db;
}

function contextFor(db: AppDatabase, overrides: Partial<RestoreContext> = {}): RestoreContext {
  return {
    db,
    settingsPath: join(dataFolder, 'respaldo.json'),
    dataFolder,
    isDevelopment: false,
    usesFictitiousData: false,
    tokens: createCopyTokens(),
    pickFile: async () => null,
    showFailureNotice: async (message) => {
      calls.notices.push(message);
    },
    stopDayWatcher: () => {
      calls.watcherStops += 1;
    },
    restartApp: () => {
      calls.restarts += 1;
    },
    today: () => TODAY,
    ...overrides,
  };
}

function writeBackupSettings(): void {
  writeFileSync(
    join(dataFolder, 'respaldo.json'),
    JSON.stringify({ version: 1, folder: backupFolder }),
  );
}

function valueOfOk<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Se esperaba un resultado correcto: ${JSON.stringify(result)}`);
  return result.value;
}

function errorCodeOf(result: Result<unknown>): string | undefined {
  return result.ok ? undefined : result.errors[0]?.code;
}

function setUp(): { db: AppDatabase; context: RestoreContext; copy: RestoreCandidateView } {
  const db = openData();
  loadFictitiousData(db, () => TODAY);
  db.prepare('VACUUM INTO ?').run(join(backupFolder, 'coachapp-respaldo-2026-12-10.db'));
  db.prepare("UPDATE contacts SET name = 'Cambiado después de la copia'").run();
  writeBackupSettings();
  const context = contextFor(db);
  const [copy] = valueOfOk(listRestoreCopiesHandler(context));
  if (copy === undefined) throw new Error('No apareció la copia diaria');
  return { db, context, copy };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-restaurar-canales-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
  dataFile = join(dataFolder, 'datos.db');
  opened = [];
  calls = { restarts: 0, watcherStops: 0, notices: [] };
});

afterEach(() => {
  for (const db of opened) if (db.open) db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('listRestoreCopies', () => {
  it('entrega tokens opacos y nunca rutas ni nombres de archivo', () => {
    const { db, context } = setUp();
    db.prepare('VACUUM INTO ?').run(join(dataFolder, 'datos.db.antes-de-restaurar-2026-12-09.bak'));

    const copies = valueOfOk(listRestoreCopiesHandler(context));

    expect(copies.map((copy) => copy.kind).sort()).toEqual(['daily', 'pre-restore']);
    expect(JSON.stringify(copies)).not.toMatch(FORBIDDEN_IN_VIEW);
    for (const copy of copies) {
      expect(Object.keys(copy).sort()).toEqual(
        [
          'chargeCount',
          'contactCount',
          'date',
          'id',
          'kind',
          'problem',
          'protection',
          'schemaVersion',
        ].sort(),
      );
      expect(copy.id).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it('da una lista vacía si no hay copias ni carpeta elegida', () => {
    const db = openData();

    expect(valueOfOk(listRestoreCopiesHandler(contextFor(db)))).toEqual([]);
  });

  it('invalida los tokens de una lista anterior al pedir otra', () => {
    const { context, copy } = setUp();

    listRestoreCopiesHandler(context);

    expect(context.tokens.pathOf(copy.id)).toBeNull();
  });
});

describe('chooseRestoreFile', () => {
  it('describe la copia elegida con un token y sin ruta', async () => {
    const { db, context } = setUp();
    const external = join(root, 'copia-de-la-usb.bak');
    db.prepare('VACUUM INTO ?').run(external);

    const view = valueOfOk(
      await chooseRestoreFileHandler({ ...context, pickFile: async () => external }),
    );

    expect(view).toMatchObject({ kind: 'external', date: null, problem: null });
    expect(view.contactCount).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toMatch(/copia-de-la-usb|coachdesk-restaurar/);
    expect(context.tokens.pathOf(view.id)).toBe(external);
  });

  it('devuelve un error neutro, sin token, si se cancela el diálogo', async () => {
    const { context } = setUp();

    const result = await chooseRestoreFileHandler(context);

    expect(errorCodeOf(result)).toBe('restore-file-not-chosen');
  });

  it('marca como no legible un archivo que no es una copia', async () => {
    const { context } = setUp();
    const notACopy = join(root, 'notas.txt');
    writeFileSync(notACopy, 'esto no es una base de datos');

    const view = valueOfOk(
      await chooseRestoreFileHandler({ ...context, pickFile: async () => notACopy }),
    );

    expect(view.problem).toBe('unreadable');
  });

  it('marca como demasiado grande una copia externa sobre el tope y no la restaura', async () => {
    const { db, context } = setUp();
    const external = join(root, 'grande.bak');
    db.prepare('VACUUM INTO ?').run(external);
    const size = statSync(external).size;
    const small = { ...context, engineOverrides: { maxInspectableBytes: size - 1 } };
    const view = valueOfOk(
      await chooseRestoreFileHandler({ ...small, pickFile: async () => external }),
    );

    const result = await restoreCopyHandler(small, { id: view.id });

    expect(view).toMatchObject({ problem: 'too-large', schemaVersion: null });
    expect(errorCodeOf(result)).toBe('restore-copy-too-large');
    expect(JSON.stringify(result)).not.toMatch(/grande\.bak|[A-Za-z]:\\\\/);
    expect(calls.restarts).toBe(0);
  });

  it('responde con un error con código si el diálogo falla', async () => {
    const { context } = setUp();
    const broken = () => Promise.reject(new Error('sin ventana'));

    const result = await chooseRestoreFileHandler({ ...context, pickFile: broken });

    expect(errorCodeOf(result)).toBe('restore-failed');
  });

  it('no se puede con datos ficticios', async () => {
    const { context } = setUp();

    const result = await chooseRestoreFileHandler({ ...context, usesFictitiousData: true });

    expect(errorCodeOf(result)).toBe('restore-disabled-fictitious');
  });
});

describe('restoreCopy: entrada y token', () => {
  it.each([
    ['sin campo', {}],
    ['nulo', null],
    ['texto suelto', 'abc'],
    ['id numérico', { id: 7 }],
    ['id vacío', { id: '' }],
    ['id enorme', { id: 'a'.repeat(5000) }],
    ['id heredado', Object.create({ id: 'x' })],
    ['id con ruta', { id: 'C:\\Windows\\System32\\config.db' }],
    ['id desconocido', { id: '00000000-0000-4000-8000-000000000000' }],
    ['id con forma vieja', { id: 'backup:coachapp-respaldo-2026-12-10.db' }],
  ])('rechaza %s sin tocar nada', async (_label, input) => {
    const { context, db } = setUp();
    const before = readdirSync(dataFolder).sort();

    const result = await restoreCopyHandler(context, input);

    expect(errorCodeOf(result)).toBe('restore-id-invalid');
    expect(JSON.stringify(result)).not.toMatch(/[A-Za-z]:\\\\|datos\.db/);
    expect(db.open).toBe(true);
    expect(calls).toEqual({ restarts: 0, watcherStops: 0, notices: [] });
    expect(readdirSync(dataFolder).sort()).toEqual(before);
  });

  it('rechaza un token vencido', async () => {
    let now = 1_000;
    const { db } = setUp();
    const context = contextFor(db, { tokens: createCopyTokens(() => now) });
    const [copy] = valueOfOk(listRestoreCopiesHandler(context));
    now += TOKEN_LIFETIME_MS + 1;

    const result = await restoreCopyHandler(context, { id: copy?.id });

    expect(errorCodeOf(result)).toBe('restore-id-invalid');
    expect(calls.restarts).toBe(0);
  });

  it('no se puede con datos ficticios', async () => {
    const { context, copy } = setUp();

    const result = await restoreCopyHandler(
      { ...context, usesFictitiousData: true },
      { id: copy.id },
    );

    expect(errorCodeOf(result)).toBe('restore-disabled-fictitious');
    expect(calls.restarts).toBe(0);
  });
});

describe('restoreCopy: éxito', () => {
  it('reemplaza los datos, detiene el vigilante y pide reiniciar una sola vez', async () => {
    const { db, context, copy } = setUp();

    const result = await restoreCopyHandler(context, { id: copy.id });

    expect(valueOfOk(result)).toEqual({ restarting: true });
    expect(JSON.stringify(result)).not.toMatch(FORBIDDEN_IN_VIEW);
    expect(db.open).toBe(false);
    expect(calls).toEqual({ restarts: 1, watcherStops: 1, notices: [] });
    const restored = new Database(dataFile, { readonly: true });
    try {
      const names = restored.prepare<[], string>('SELECT name FROM contacts').pluck().all();
      expect(names).not.toContain('Cambiado después de la copia');
    } finally {
      restored.close();
    }
    expect(
      readdirSync(dataFolder).some((name) => name.startsWith('datos.db.antes-de-restaurar-')),
    ).toBe(true);
  });

  it('usa el token de una copia elegida con el diálogo', async () => {
    const { db, context } = setUp();
    const external = join(root, 'usb.bak');
    db.prepare('VACUUM INTO ?').run(external);
    const view = valueOfOk(
      await chooseRestoreFileHandler({ ...context, pickFile: async () => external }),
    );

    const result = await restoreCopyHandler(context, { id: view.id });

    expect(valueOfOk(result)).toEqual({ restarting: true });
    expect(calls.restarts).toBe(1);
  });

  it('una segunda llamada después del éxito no reinicia otra vez', async () => {
    const { context, copy } = setUp();
    await restoreCopyHandler(context, { id: copy.id });

    const second = await restoreCopyHandler(context, { id: copy.id });

    expect(errorCodeOf(second)).toBe('restore-in-progress');
    expect(calls.restarts).toBe(1);
  });
});

describe('restoreCopy: fallos', () => {
  it('con la base abierta devuelve el error sin reiniciar ni avisar con un cuadro', async () => {
    const { db, context, copy } = setUp();
    const noSpace = { freeBytesIn: () => 0 };

    const result = await restoreCopyHandler(
      { ...context, engineOverrides: noSpace },
      { id: copy.id },
    );

    expect(errorCodeOf(result)).toBe('restore-not-enough-space');
    expect(db.open).toBe(true);
    expect(calls).toEqual({ restarts: 0, watcherStops: 0, notices: [] });
  });

  it('con una copia más nueva que la app no cambia nada', async () => {
    const { db, context, copy } = setUp();

    const result = await restoreCopyHandler(
      { ...context, engineOverrides: { appSchemaVersion: 1 } },
      { id: copy.id },
    );

    expect(errorCodeOf(result)).toBe('restore-copy-newer-version');
    expect(db.open).toBe(true);
    expect(calls.restarts).toBe(0);
  });

  it('con una copia dañada elegida con el diálogo no cambia nada', async () => {
    const { db, context } = setUp();
    const damaged = join(root, 'dañada.bak');
    writeFileSync(damaged, 'no es sqlite');
    const view = valueOfOk(
      await chooseRestoreFileHandler({ ...context, pickFile: async () => damaged }),
    );

    const result = await restoreCopyHandler(context, { id: view.id });

    expect(errorCodeOf(result)).toBe('restore-copy-invalid');
    expect(db.open).toBe(true);
    expect(calls.restarts).toBe(0);
  });

  it('si el reemplazo falla con la base cerrada avisa con un cuadro y reinicia con los datos viejos', async () => {
    const { db, context, copy } = setUp();
    writeFileSync(`${dataFile}-wal`, 'registro pendiente');

    const result = await restoreCopyHandler(context, { id: copy.id });

    expect(errorCodeOf(result)).toBe('restore-replace-failed');
    expect(db.open).toBe(false);
    expect(calls.watcherStops).toBe(1);
    expect(calls.restarts).toBe(1);
    expect(calls.notices).toHaveLength(1);
    expect(calls.notices[0]).not.toMatch(FORBIDDEN_IN_VIEW);
  });

  it('reinicia aunque el cuadro de aviso falle', async () => {
    const { context, copy } = setUp();
    writeFileSync(`${dataFile}-wal`, 'registro pendiente');
    const brokenNotice = () => Promise.reject(new Error('sin ventana'));

    await expect(
      restoreCopyHandler({ ...context, showFailureNotice: brokenNotice }, { id: copy.id }),
    ).rejects.toThrow('sin ventana');

    expect(calls.restarts).toBe(1);
  });

  it('con la fecha del equipo inválida no toca nada', async () => {
    const { db, context, copy } = setUp();

    const result = await restoreCopyHandler({ ...context, today: () => 'ayer' }, { id: copy.id });

    expect(errorCodeOf(result)).toBe('restore-failed');
    expect(db.open).toBe(true);
    expect(calls.restarts).toBe(0);
  });
});

describe('cierre de una base ya cerrada', () => {
  it('cerrar dos veces no falla, como hace will-quit tras restaurar', () => {
    const db = openData();
    db.close();

    expect(() => db.close()).not.toThrow();
  });
});
