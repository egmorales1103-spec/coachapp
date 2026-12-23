import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createContactHandler,
  getContactHandler,
  listContactsHandler,
  updateContactHandler,
} from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { isDuplicatePhoneError } from '../src/shared/contact';
import { type LockHolder, type LockMode, startLockHolder } from './support/lock-holder';
import { openTestDatabase } from './support/test-database';

const TODAY = '2027-03-10';
const LOCK_MODES: LockMode[] = ['IMMEDIATE', 'EXCLUSIVE'];
const CONTACT_SAVE_FAILED_MESSAGE =
  'No se pudo guardar el contacto. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.';
const today = () => TODAY;

let folder: string;
let databasePath: string;
let opened: Database.Database[];
let lockHolders: LockHolder[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());

const openOnDisk = (): AppDatabase => track(openDatabase(databasePath));

const countContacts = (db: Database.Database) =>
  db.prepare('SELECT COUNT(*) FROM contacts').pluck().get();

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-handlers-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
  lockHolders = [];
});

afterEach(async () => {
  await Promise.all(lockHolders.map((holder) => holder.stop()));
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('contacts:create', () => {
  it('crea a Ana Pérez como lead con la fecha de hoy', () => {
    const result = createContactHandler(open(), { name: 'Ana Pérez' }, today);
    expect(result).toEqual({
      ok: true,
      value: {
        id: 1,
        name: 'Ana Pérez',
        stage: 'lead',
        created_on: TODAY,
        phone: null,
        origin: null,
      },
    });
  });

  it('quita los espacios de los bordes del nombre', () => {
    const result = createContactHandler(open(), { name: '  Ana  ' }, today);
    expect(result.ok && result.value.name).toBe('Ana');
  });

  it.each([
    ['vacío', { name: '' }],
    ['solo espacios', { name: '   ' }],
    ['solo marcas invisibles', { name: '͏️' }],
    ['null', { name: null }],
    ['número', { name: 5 }],
    ['objeto sin name', {}],
    ['entrada null', null],
    ['entrada número', 7],
    ['entrada texto', 'Ana'],
    ['entrada indefinida', undefined],
  ])('rechaza %s y no inserta nada', (_label, input) => {
    const db = open();
    const result = createContactHandler(db, input, today);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toMatch(/^(name-|contact-not-object)/);
    expect(countContacts(db)).toBe(0);
  });

  it('ignora los campos extra: nace como lead con id nuevo', () => {
    const db = open();
    const result = createContactHandler(
      db,
      { name: 'Ana', stage: 'cliente', id: 99, created_on: '1999-01-01' },
      today,
    );
    expect(result).toEqual({
      ok: true,
      value: { id: 1, name: 'Ana', stage: 'lead', created_on: TODAY, phone: null, origin: null },
    });
    expect(countContacts(db)).toBe(1);
  });

  it('con la base de solo lectura devuelve un error sin ruta ni nombre y la tabla no cambia', () => {
    openOnDisk().close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = createContactHandler(readOnly, { name: 'Secreta Gómez' }, today);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    const text = JSON.stringify(result);
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'contact-save-failed',
          message:
            'No se pudo guardar el contacto. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
        },
      ],
    });
    expect(text).not.toContain('Secreta');
    expect(text).not.toContain(folder);
    expect(countContacts(readOnly)).toBe(0);
  });

  it.each(LOCK_MODES)(
    'con otra conexión en BEGIN %s devuelve el mensaje de siempre y no inserta',
    (mode) => {
      const db = openOnDisk();
      const other = new Database(databasePath);
      opened.push(other);
      other.exec(`BEGIN ${mode}`);
      const result = createContactHandler(db, { name: 'Ana' }, today);
      other.exec('ROLLBACK');
      expect(result).toEqual({
        ok: false,
        errors: [
          {
            code: 'contact-save-failed',
            message: CONTACT_SAVE_FAILED_MESSAGE,
          },
        ],
      });
      expect(countContacts(db)).toBe(0);
    },
  );

  it('un escritor externo que suelta el archivo a los 50 ms no impide crear el contacto', async () => {
    const db = openOnDisk();
    const holder = startLockHolder(databasePath, 'IMMEDIATE', 50);
    lockHolders.push(holder);
    await holder.locked;
    const result = createContactHandler(db, { name: 'Ana' }, today);
    expect(await holder.exitCode).toBe(0);
    expect(result.ok).toBe(true);
    expect(countContacts(db)).toBe(1);
  });

  it('si el reloj falla devuelve el error genérico y no inserta', () => {
    const db = open();
    const result = createContactHandler(db, { name: 'Ana' }, () => {
      throw new Error(`fallo en ${folder}`);
    });
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(countContacts(db)).toBe(0);
  });

  it('si leer el nombre lanza devuelve el error genérico sin filtrar el mensaje', () => {
    const consoleSpy = vi.spyOn(console, 'error');
    const db = open();
    const hostileInput = {
      get name(): string {
        throw new Error('boom Ana');
      },
    };
    const result = createContactHandler(db, hostileInput, today);
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    const text = JSON.stringify(result);
    expect(text).not.toContain('boom');
    expect(text).not.toContain('Ana');
    expect(consoleSpy).not.toHaveBeenCalled();
    expect(countContacts(db)).toBe(0);
  });

  it('no escribe nada en la consola', () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const db = open();
    createContactHandler(db, { name: 'Ana' }, today);
    createContactHandler(db, { name: '' }, today);
    db.close();
    createContactHandler(db, { name: 'Ana' }, today);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('contacts:list', () => {
  it('con la base vacía devuelve ok y lista vacía', () => {
    expect(listContactsHandler(open())).toEqual({ ok: true, value: [] });
  });

  it('devuelve el contacto creado y sigue ahí al reabrir la base', () => {
    const db = openOnDisk();
    createContactHandler(db, { name: 'Ana Pérez' }, today);
    db.close();
    expect(listContactsHandler(openOnDisk())).toEqual({
      ok: true,
      value: [
        { id: 1, name: 'Ana Pérez', stage: 'lead', created_on: TODAY, phone: null, origin: null },
      ],
    });
  });

  it('devuelve los contactos ordenados por nombre', () => {
    const db = open();
    for (const name of ['Zoe', 'ana', 'Beto']) createContactHandler(db, { name }, today);
    const result = listContactsHandler(db);
    expect(result.ok && result.value.map((contact) => contact.name)).toEqual([
      'ana',
      'Beto',
      'Zoe',
    ]);
  });

  it('ante un error inesperado devuelve un Result genérico y no lanza', () => {
    const db = openOnDisk();
    createContactHandler(db, { name: 'Secreta Gómez' }, today);
    db.close();
    const result = listContactsHandler(db);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toBe('contact-list-failed');
    const text = JSON.stringify(result);
    expect(text).not.toContain('Secreta');
    expect(text).not.toContain(folder);
  });
});

const PHONE = '+50688888888';

const create = (db: AppDatabase, input: Record<string, unknown>) =>
  createContactHandler(db, { name: 'Ana Pérez', ...input }, today);

const createdId = (db: AppDatabase, input: Record<string, unknown> = {}) => {
  const result = create(db, input);
  if (!result.ok) throw new Error('no se creó el contacto de prueba');
  return result.value.id;
};

const rowsOf = (db: Database.Database) => db.prepare('SELECT * FROM contacts ORDER BY id').all();

const duplicateIdOf = (result: { ok: boolean; errors?: { code: string; message: string }[] }) => {
  const error = result.ok ? undefined : result.errors?.[0];
  return error !== undefined && isDuplicatePhoneError(error) ? error.existingContactId : null;
};

const failWritesWithDiskFull = (db: AppDatabase) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (/^\s*(INSERT|UPDATE)/i.test(sql)) {
      throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
    }
    return originalPrepare(sql);
  });
};

describe('contacts:create con teléfono y origen', () => {
  it.each([
    ['8888-8888', PHONE],
    ['+1 555 123 4567', '+15551234567'],
    [undefined, null],
    ['', null],
  ])('el teléfono %j se guarda como %j', (phone, stored) => {
    const db = open();
    const result = create(db, { phone });
    expect(result.ok && result.value.phone).toBe(stored);
    expect(db.prepare('SELECT phone FROM contacts').pluck().get()).toBe(stored);
  });

  it('guarda el origen válido', () => {
    const result = create(open(), { origin: 'instagram' });
    expect(result.ok && result.value.origin).toBe('instagram');
  });

  it.each([
    ['teléfono con letras', { phone: '8888-88AB' }, 'phone-'],
    ['teléfono de 7 dígitos', { phone: '8888888' }, 'phone-'],
    ['origen fuera de la lista', { origin: 'radio' }, 'origin-'],
  ])('rechaza %s y no guarda', (_label, input, codePrefix) => {
    const db = open();
    expect(errorCodeOf(create(db, input))).toMatch(new RegExp(`^${codePrefix}`));
    expect(countContacts(db)).toBe(0);
  });

  it('con teléfono repetido avisa con el id del primero y no guarda', () => {
    const db = open();
    const firstId = createdId(db, { phone: '8888 8888' });
    createdId(db, { phone: PHONE, confirmDuplicate: true });
    const result = create(db, { name: 'Beto', phone: '(8888) 8888' });
    expect(errorCodeOf(result)).toBe('duplicate-phone');
    expect(duplicateIdOf(result)).toBe(firstId);
    expect(countContacts(db)).toBe(2);
  });

  it('crear dos veces seguidas el mismo contacto: la segunda recibe el aviso', () => {
    const db = open();
    const first = create(db, { phone: '8888-8888' });
    const second = create(db, { phone: '8888-8888' });
    expect(first.ok).toBe(true);
    expect(errorCodeOf(second)).toBe('duplicate-phone');
    expect(countContacts(db)).toBe(1);
  });

  it('con confirmDuplicate true guarda el teléfono repetido', () => {
    const db = open();
    createdId(db, { phone: PHONE });
    expect(create(db, { phone: PHONE, confirmDuplicate: true }).ok).toBe(true);
    expect(countContacts(db)).toBe(2);
  });

  it.each([['true'], [1], [{}]])('confirmDuplicate %j no salta el aviso', (confirmDuplicate) => {
    const db = open();
    createdId(db, { phone: PHONE });
    expect(errorCodeOf(create(db, { phone: PHONE, confirmDuplicate }))).toBe('duplicate-phone');
    expect(countContacts(db)).toBe(1);
  });

  it('con el disco lleno devuelve error claro y no guarda', () => {
    const db = openOnDisk();
    failWritesWithDiskFull(db);
    expect(errorCodeOf(create(db, { phone: PHONE }))).toBe('contact-save-failed');
    vi.restoreAllMocks();
    expect(countContacts(db)).toBe(0);
  });
});

describe('contacts:update', () => {
  it('editar el nombre mantiene etapa, fecha de creación e historial', () => {
    const db = open();
    const id = createdId(db, { phone: PHONE, origin: 'gimnasio' });
    db.prepare("UPDATE contacts SET stage = 'contactado' WHERE id = ?").run(id);
    db.prepare(
      "INSERT INTO contact_stage_changes (contact_id, from_stage, to_stage, changed_on) VALUES (?, 'lead', 'contactado', ?)",
    ).run(id, TODAY);
    const historyBefore = db.prepare('SELECT * FROM contact_stage_changes').all();
    const result = updateContactHandler(db, {
      id,
      name: 'Ana María',
      phone: PHONE,
      origin: 'gimnasio',
      stage: 'cliente',
      created_on: '1999-01-01',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        id,
        name: 'Ana María',
        stage: 'contactado',
        created_on: TODAY,
        phone: PHONE,
        origin: 'gimnasio',
      },
    });
    expect(historyBefore).toHaveLength(1);
    expect(db.prepare('SELECT * FROM contact_stage_changes').all()).toEqual(historyBefore);
  });

  it('teléfono y origen ausentes o vacíos borran esos datos', () => {
    const db = open();
    const id = createdId(db, { phone: PHONE, origin: 'tiktok' });
    const result = updateContactHandler(db, { id, name: 'Ana', phone: '' });
    expect(result.ok && [result.value.phone, result.value.origin]).toEqual([null, null]);
  });

  it.each([
    ['teléfono inválido', { phone: '12' }],
    ['origen inválido', { origin: 'radio' }],
    ['nombre vacío', { name: ' ' }],
  ])('con %s no cambia nada', (_label, change) => {
    const db = open();
    const id = createdId(db, { phone: PHONE });
    const before = rowsOf(db);
    expect(updateContactHandler(db, { id, name: 'Beto', ...change }).ok).toBe(false);
    expect(rowsOf(db)).toEqual(before);
  });

  it('con un id que no existe devuelve contact-not-found', () => {
    expect(updateContactHandler(open(), { id: 42, name: 'Ana' })).toEqual({
      ok: false,
      errors: [{ code: 'contact-not-found', message: 'No se encontró el contacto.' }],
    });
  });

  it.each([[1.5], [-1], [0], ['1'], [Number.NaN], [undefined], [2 ** 53]])(
    'con id %j devuelve error de validación al editar y al pedir',
    (id) => {
      const db = open();
      createdId(db);
      const before = rowsOf(db);
      expect(errorCodeOf(updateContactHandler(db, { id, name: 'Beto' }))).toBe(
        'contact-id-invalid',
      );
      expect(errorCodeOf(getContactHandler(db, { id }))).toBe('contact-id-invalid');
      expect(rowsOf(db)).toEqual(before);
    },
  );

  it('con el teléfono de otro contacto avisa sin cambios, y con confirmación guarda', () => {
    const db = open();
    const firstId = createdId(db, { phone: PHONE });
    const secondId = createdId(db, { name: 'Beto' });
    const before = rowsOf(db);
    const result = updateContactHandler(db, { id: secondId, name: 'Beto', phone: '8888-8888' });
    expect(duplicateIdOf(result)).toBe(firstId);
    expect(rowsOf(db)).toEqual(before);
    const confirmed = updateContactHandler(db, {
      id: secondId,
      name: 'Beto',
      phone: '8888-8888',
      confirmDuplicate: true,
    });
    expect(confirmed.ok && confirmed.value.phone).toBe(PHONE);
  });

  it('sin cambiar un teléfono ya compartido no vuelve a avisar', () => {
    const db = open();
    createdId(db, { phone: PHONE });
    const secondId = createdId(db, { name: 'Beto', phone: PHONE, confirmDuplicate: true });
    const result = updateContactHandler(db, { id: secondId, name: 'Beto Mora', phone: PHONE });
    expect(result.ok && result.value.name).toBe('Beto Mora');
  });

  it('su propio teléfono escrito distinto no avisa', () => {
    const db = open();
    const id = createdId(db, { phone: PHONE });
    const result = updateContactHandler(db, { id, name: 'Ana', phone: '8888 8888' });
    expect(result.ok && result.value.phone).toBe(PHONE);
  });

  it('con el disco lleno devuelve error claro y el contacto queda igual', () => {
    const db = openOnDisk();
    const id = createdId(db, { phone: PHONE });
    const before = rowsOf(db);
    failWritesWithDiskFull(db);
    expect(errorCodeOf(updateContactHandler(db, { id, name: 'Beto' }))).toBe('contact-save-failed');
    vi.restoreAllMocks();
    expect(rowsOf(db)).toEqual(before);
  });

  it('con la base de solo lectura devuelve error claro y el contacto queda igual', () => {
    const id = createdId(openOnDisk(), { phone: PHONE });
    opened[0]?.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const before = rowsOf(readOnly);
    const result = updateContactHandler(readOnly, { id, name: 'Beto' });
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    expect(rowsOf(readOnly)).toEqual(before);
  });

  it.each(LOCK_MODES)(
    'con otra conexión en BEGIN %s devuelve el mensaje de siempre y el contacto queda igual',
    (mode) => {
      const db = openOnDisk();
      const id = createdId(db, { phone: PHONE });
      const before = rowsOf(db);
      const other = new Database(databasePath);
      opened.push(other);
      other.exec(`BEGIN ${mode}`);
      const result = updateContactHandler(db, { id, name: 'Beto' });
      other.exec('ROLLBACK');
      expect(result).toEqual({
        ok: false,
        errors: [{ code: 'contact-save-failed', message: CONTACT_SAVE_FAILED_MESSAGE }],
      });
      expect(rowsOf(db)).toEqual(before);
    },
  );
});

describe('contacts:get', () => {
  it('devuelve el contacto por id', () => {
    const db = open();
    const id = createdId(db, { phone: PHONE, origin: 'referido' });
    const result = getContactHandler(db, { id });
    expect(result.ok && [result.value.name, result.value.phone, result.value.origin]).toEqual([
      'Ana Pérez',
      PHONE,
      'referido',
    ]);
  });

  it('con un id que no existe devuelve contact-not-found', () => {
    expect(errorCodeOf(getContactHandler(open(), { id: 7 }))).toBe('contact-not-found');
  });
});

describe('canales de contacto con propiedades heredadas', () => {
  const inheriting = (inherited: object, own: object = {}) =>
    Object.assign(Object.create(inherited), own);

  it('contacts:create rechaza un nombre heredado igual que uno ausente y no inserta', () => {
    const db = open();
    const inherited = inheriting({ name: 'Ana Pérez', phone: PHONE, origin: 'instagram' });
    expect(createContactHandler(db, inherited, today)).toEqual(createContactHandler(db, {}, today));
    expect(countContacts(db)).toBe(0);
  });

  it('contacts:create ignora teléfono y origen heredados', () => {
    const result = createContactHandler(
      open(),
      inheriting({ phone: PHONE, origin: 'instagram' }, { name: 'Ana' }),
      today,
    );
    expect(result.ok && [result.value.phone, result.value.origin]).toEqual([null, null]);
  });

  it('contacts:update rechaza id o nombre heredados y no cambia nada', () => {
    const db = open();
    const id = createdId(db);
    const before = rowsOf(db);
    expect(errorCodeOf(updateContactHandler(db, inheriting({ id, name: 'Beto' })))).toBe(
      'contact-id-invalid',
    );
    expect(updateContactHandler(db, inheriting({ name: 'Beto' }, { id }))).toEqual(
      updateContactHandler(db, { id }),
    );
    expect(rowsOf(db)).toEqual(before);
  });

  it('contacts:get rechaza un id heredado', () => {
    const db = open();
    const id = createdId(db);
    expect(errorCodeOf(getContactHandler(db, inheriting({ id })))).toBe('contact-id-invalid');
  });

  it('un confirmDuplicate heredado no salta el aviso al crear ni al editar', () => {
    const db = open();
    const firstId = createdId(db, { phone: PHONE });
    const secondId = createdId(db, { name: 'Beto' });
    const before = rowsOf(db);
    const confirmation = { confirmDuplicate: true };
    const created = createContactHandler(
      db,
      inheriting(confirmation, { name: 'Caro', phone: PHONE }),
      today,
    );
    expect(duplicateIdOf(created)).toBe(firstId);
    const updated = updateContactHandler(
      db,
      inheriting(confirmation, { id: secondId, name: 'Beto', phone: PHONE }),
    );
    expect(duplicateIdOf(updated)).toBe(firstId);
    expect(rowsOf(db)).toEqual(before);
  });
});

describe('mensajes de los canales de contacto', () => {
  it('ningún mensaje contiene el teléfono ni el nombre', () => {
    const db = openOnDisk();
    const id = createdId(db, { name: 'Secreta Gómez', phone: PHONE });
    const results = [
      create(db, { name: 'Secreta Gómez', phone: '8888-8888' }),
      create(db, { name: 'Secreta Gómez', phone: '8888-88AB' }),
      updateContactHandler(db, { id: id + 1, name: 'Secreta Gómez', phone: PHONE }),
      updateContactHandler(db, { id, name: 'Secreta Gómez', origin: 'Secreta' }),
    ];
    failWritesWithDiskFull(db);
    results.push(updateContactHandler(db, { id, name: 'Secreta Gómez', phone: '8888 8889' }));
    for (const result of results) {
      expect(result.ok).toBe(false);
      const text = JSON.stringify(result);
      for (const secret of ['Secreta', '8888', folder]) expect(text).not.toContain(secret);
    }
  });
});
