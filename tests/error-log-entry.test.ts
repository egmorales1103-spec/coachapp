import Database from 'better-sqlite3-multiple-ciphers';
import { describe, expect, it } from 'vitest';
import { VerifiedCopyError } from '../src/main/backup/verified-copy';
import { goneProcessError, toLogEntry, uncaughtInterfaceError } from '../src/main/error-log/entry';
import { KeyFileError } from '../src/main/security/key-file';

const AT = new Date('2026-12-17T21:04:05.120Z');

const entryOf = (error?: unknown) =>
  toLogEntry({ at: AT, version: '0.1.0', area: 'charges:pay', problem: 'payment-failed', error });

const SECRETS = [
  'Mariana Quesada',
  'MARIANA',
  '88887777',
  '8888-7777',
  '25000',
  'egarcia',
  'Users',
  'clave-muy-secreta',
  'ABCD-EFGH-JKLM-NPQR-STUV',
];
const LEAK = `Mariana Quesada 8888-7777 25000 C:\\Users\\egarcia\\datos.db clave-muy-secreta ABCD-EFGH-JKLM-NPQR-STUV`;

function expectNoSecrets(error: unknown): void {
  const text = JSON.stringify(entryOf(error));
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

function fullDiskError(): unknown {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE notes (body TEXT)');
    db.pragma('max_page_count = 2');
    db.prepare('INSERT INTO notes VALUES (?)').run('x'.repeat(100_000));
  } catch (error) {
    return error;
  } finally {
    db.close();
  }
  throw new Error('La base no se llenó');
}

describe('caso normal', () => {
  it('un disco lleno real de SQLite deja su código y el lugar sin carpeta', () => {
    const entry = entryOf(fullDiskError());
    expect(entry).toMatchObject({
      at: '2026-12-17T21:04:05.120Z',
      version: '0.1.0',
      area: 'charges:pay',
      problem: 'payment-failed',
      name: 'SqliteError',
      code: 'SQLITE_FULL',
    });
    expect(entry.place).toMatch(/^error-log-entry\.test\.ts:\d+:\d+$/);
  });

  it('toma el código de la causa antes que el tipo propio', () => {
    const cause = Object.assign(new Error('sin espacio'), { code: 'ENOSPC' });
    expect(entryOf(new VerifiedCopyError('copy-failed', { cause }))).toMatchObject({
      name: 'VerifiedCopyError',
      code: 'ENOSPC',
    });
  });

  it('sin código técnico usa el tipo del error propio', () => {
    expect(entryOf(new KeyFileError('key-file-damaged'))).toMatchObject({
      name: 'KeyFileError',
      code: 'key-file-damaged',
    });
  });

  it('toma el código del primer error de un grupo', () => {
    const inner = Object.assign(new Error('bloqueado'), { code: 'EBUSY' });
    expect(entryOf(new AggregateError([inner], 'varios')).code).toBe('EBUSY');
  });
});

describe('dato inválido: nada personal llega a la entrada', () => {
  it.each([
    ['mensaje', new Error(LEAK)],
    ['name', Object.assign(new Error('x'), { name: LEAK })],
    ['code', Object.assign(new Error('x'), { code: LEAK })],
    ['code en mayúsculas', Object.assign(new Error('x'), { code: 'MARIANA' })],
    ['kind', Object.assign(new Error('x'), { kind: LEAK })],
    ['path', Object.assign(new Error('x'), { path: LEAK, dest: LEAK, syscall: LEAK })],
    ['cause', new Error('x', { cause: Object.assign(new Error(LEAK), { code: LEAK }) })],
    ['cause de texto', new Error('x', { cause: LEAK })],
    ['pila sin marcos', Object.assign(new Error('x'), { stack: LEAK })],
    [
      'pila con carpeta de usuario',
      Object.assign(new Error('x'), {
        stack: 'Error: x\n    at run (C:\\Users\\egarcia\\Mariana Quesada\\index.js:12:5)',
      }),
    ],
    [
      'archivo con espacios',
      Object.assign(new Error('x'), {
        stack: 'Error: x\n    at C:\\Users\\egarcia\\Mariana Quesada.js:12:5',
      }),
    ],
    ['texto lanzado', LEAK],
    ['objeto lanzado', { message: LEAK, name: LEAK, detail: LEAK }],
  ])('en %s', (_property, error) => {
    expectNoSecrets(error);
  });

  it('un mensaje con saltos de línea que imita un marco no altera el lugar', () => {
    const error = new Error('falló\n    at C:\\x\\Mariana.js:1:1\n    at Quesada.js:2:2');
    const entry = entryOf(error);
    expect(entry.place).toMatch(/^error-log-entry\.test\.ts:\d+:\d+$/);
    expect(JSON.stringify(entry)).not.toContain('\n');
  });

  it('si la pila no coincide con el mensaje no toma ningún lugar', () => {
    const error = new Error('at Mariana.js:1:1');
    expect(error.stack).toContain('Mariana');
    error.message = 'otro';
    expect(entryOf(error).place).toBeNull();
  });

  it.each([
    ['texto', 'algo'],
    ['null', null],
    ['undefined', undefined],
    [
      'propiedades que lanzan',
      new Proxy(
        {},
        {
          get: () => {
            throw new Error('no');
          },
        },
      ),
    ],
  ])('lanzar %s se registra como Error', (_kind, thrown) => {
    expect(entryOf(thrown)).toMatchObject({ name: 'Error', code: null, place: null });
  });

  it('una causa circular termina', () => {
    const error = new Error('vuelta') as Error & { cause?: unknown };
    error.cause = error;
    expect(entryOf(error)).toMatchObject({ name: 'Error', code: null });
  });
});

describe('interfaz y procesos', () => {
  const message = {
    level: 'error',
    message: 'Uncaught Error: Mariana Quesada',
    lineNumber: 40,
    sourceId: 'file:///C:/Users/egarcia/app.asar/out/renderer/assets/index-Ab_1.js',
  };

  it('de un error no atrapado de la interfaz guarda solo archivo y línea', () => {
    const error = uncaughtInterfaceError(message);
    expect(entryOf(error).place).toBe('index-Ab_1.js:40:0');
    expectNoSecrets(error);
  });

  it('ignora lo que no es un error no atrapado', () => {
    expect(uncaughtInterfaceError({ ...message, message: 'aviso de consola' })).toBeNull();
    expect(uncaughtInterfaceError({ ...message, level: 'warning' })).toBeNull();
  });

  it('un proceso caído deja motivo y código de salida', () => {
    expect(entryOf(goneProcessError('launch-failed', -1)).code).toBe(
      'ERR_PROCESS_LAUNCH_FAILED_EXIT_4294967295',
    );
  });
});
