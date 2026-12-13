import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  completeFollowUpHandler,
  listFollowUpsForContactHandler,
  setNextFollowUpHandler,
} from '../src/main/follow-ups/handlers';
import { FOLLOW_UP_NOTE_MAX_LENGTH } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const TODAY = '2027-03-10';
const YESTERDAY = '2027-03-09';
const today = () => TODAY;

const SAVE_FAILED = {
  ok: false,
  errors: [
    {
      code: 'follow-up-save-failed',
      message:
        'No se pudo guardar el seguimiento. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
    },
  ],
};

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());

const openOnDisk = (): AppDatabase => track(openDatabase(databasePath));

const createContact = (db: AppDatabase, name = 'Ana Pérez'): number => {
  const result = createContactHandler(db, { name }, today);
  if (!result.ok) throw new Error('no se pudo crear el contacto de prueba');
  return result.value.id;
};

const moveToStage = (db: AppDatabase, contactId: number, stage: string) =>
  db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, contactId);

const followUpRows = (db: Database.Database) =>
  db.prepare('SELECT id, contact_id, due_on, note, done_on FROM follow_ups ORDER BY id').all();

const pendingCount = (db: Database.Database, contactId: number) =>
  db
    .prepare('SELECT COUNT(*) FROM follow_ups WHERE contact_id = ? AND done_on IS NULL')
    .pluck()
    .get(contactId);

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

const failInsertsWithDiskFull = (db: AppDatabase) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (/^\s*INSERT/i.test(sql)) {
      throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
    }
    return originalPrepare(sql);
  });
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-follow-ups-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('followUps:setNext', () => {
  it('fija un seguimiento con fecha y nota y queda pendiente', () => {
    const db = open();
    const contactId = createContact(db);
    const result = setNextFollowUpHandler(
      db,
      { contactId, dueOn: '2027-03-15', note: 'Llamar' },
      today,
    );
    expect(result).toEqual({
      ok: true,
      value: {
        pending: {
          id: 1,
          contact_id: contactId,
          due_on: '2027-03-15',
          note: 'Llamar',
          done_on: null,
          overdue: false,
        },
        done: [],
      },
    });
  });

  it('fija un seguimiento sin fecha', () => {
    const db = open();
    const contactId = createContact(db);
    const result = setNextFollowUpHandler(db, { contactId, note: 'Escribir' }, today);
    expect(result.ok && result.value.pending?.due_on).toBeNull();
  });

  it('fijar otro reemplaza al pendiente, sin dejar dos ni marcarlo como hecho', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-15', note: 'Llamar' }, today);
    const result = setNextFollowUpHandler(
      db,
      { contactId, dueOn: '2027-03-20', note: 'Mejor escribir' },
      today,
    );
    expect(result.ok && result.value.pending).toMatchObject({
      id: 1,
      due_on: '2027-03-20',
      note: 'Mejor escribir',
    });
    expect(result.ok && result.value.done).toEqual([]);
    expect(followUpRows(db)).toHaveLength(1);
    expect(pendingCount(db, contactId)).toBe(1);
  });

  it('reemplazar con un seguimiento sin fecha borra la fecha anterior', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-15', note: 'Llamar' }, today);
    const result = setNextFollowUpHandler(db, { contactId, note: 'Cuando pueda' }, today);
    expect(result.ok && result.value.pending?.due_on).toBeNull();
  });

  it('el pendiente de un contacto no reemplaza al de otro', () => {
    const db = open();
    const ana = createContact(db, 'Ana');
    const beto = createContact(db, 'Beto');
    setNextFollowUpHandler(db, { contactId: ana, note: 'Ana' }, today);
    setNextFollowUpHandler(db, { contactId: beto, note: 'Beto' }, today);
    expect(pendingCount(db, ana)).toBe(1);
    expect(pendingCount(db, beto)).toBe(1);
  });

  it('acepta una fecha pasada y queda atrasado de inmediato', () => {
    const db = open();
    const contactId = createContact(db);
    const result = setNextFollowUpHandler(
      db,
      { contactId, dueOn: YESTERDAY, note: 'Anotado tarde' },
      today,
    );
    expect(result.ok && result.value.pending?.overdue).toBe(true);
  });

  it.each([
    ['inexistente', '2026-02-30'],
    ['mal escrita', '30/11/2026'],
  ])('rechaza la fecha %s con mensaje claro y no guarda nada', (_label, dueOn) => {
    const db = open();
    const contactId = createContact(db);
    const result = setNextFollowUpHandler(db, { contactId, dueOn, note: 'Llamar' }, today);
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-date-invalid',
          message:
            'La fecha del seguimiento no es válida. Usá el formato AAAA-MM-DD con un día que exista.',
        },
      ],
    });
    expect(followUpRows(db)).toEqual([]);
  });

  it('rechaza una nota más larga que el máximo de T-10 y no guarda nada', () => {
    const db = open();
    const contactId = createContact(db);
    const result = setNextFollowUpHandler(
      db,
      { contactId, note: 'a'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH + 1) },
      today,
    );
    expect(errorCodeOf(result)).toBe('follow-up-note-too-long');
    expect(followUpRows(db)).toEqual([]);
  });

  it('un nuevo intento inválido no cambia el pendiente existente', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-15', note: 'Llamar' }, today);
    const before = followUpRows(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-02-30', note: 'Otra' }, today);
    expect(followUpRows(db)).toEqual(before);
  });

  it.each([
    ['inexistente', 99, 'contact-not-found'],
    ['cero', 0, 'contact-id-invalid'],
    ['texto', '1', 'contact-id-invalid'],
    ['decimal', 1.5, 'contact-id-invalid'],
    ['faltante', undefined, 'contact-id-invalid'],
  ])('con un contacto %s devuelve ok: false', (_label, contactId, code) => {
    const db = open();
    createContact(db);
    const result = setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    expect(errorCodeOf(result)).toBe(code);
    expect(followUpRows(db)).toEqual([]);
  });

  it('con la base de solo lectura devuelve un mensaje claro y nada cambia', () => {
    const db = openOnDisk();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    db.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const before = followUpRows(readOnly);
    const result = setNextFollowUpHandler(
      readOnly,
      { contactId, dueOn: '2027-04-01', note: 'Secreta nota' },
      today,
    );
    expect(result).toEqual(SAVE_FAILED);
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(followUpRows(readOnly)).toEqual(before);
  });

  it('con el disco lleno devuelve un mensaje claro y nada cambia', () => {
    const db = openOnDisk();
    const contactId = createContact(db);
    failInsertsWithDiskFull(db);
    const result = setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    expect(result).toEqual(SAVE_FAILED);
    vi.restoreAllMocks();
    expect(followUpRows(db)).toEqual([]);
  });
});

describe('followUps:complete', () => {
  it('marca el pendiente como hecho con la fecha de hoy', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-15', note: 'Llamar' }, today);
    const result = completeFollowUpHandler(db, { contactId }, today);
    expect(result).toEqual({
      ok: true,
      value: {
        pending: null,
        done: [
          {
            id: 1,
            contact_id: contactId,
            due_on: '2027-03-15',
            note: 'Llamar',
            done_on: TODAY,
          },
        ],
      },
    });
    expect(pendingCount(db, contactId)).toBe(0);
  });

  it('completar y fijar el siguiente deja exactamente uno pendiente', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-09', note: 'Llamar' }, today);
    const result = completeFollowUpHandler(
      db,
      { contactId, next: { dueOn: '2027-03-17', note: 'Enviar precios' } },
      today,
    );
    expect(result.ok && result.value.pending).toMatchObject({
      id: 2,
      due_on: '2027-03-17',
      note: 'Enviar precios',
      done_on: null,
      overdue: false,
    });
    expect(result.ok && result.value.done.map((followUp) => followUp.id)).toEqual([1]);
    expect(pendingCount(db, contactId)).toBe(1);
    expect(followUpRows(db)).toHaveLength(2);
  });

  it('acepta next: null como completar sin siguiente', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const result = completeFollowUpHandler(db, { contactId, next: null }, today);
    expect(result.ok && result.value.pending).toBeNull();
  });

  it('sin pendiente devuelve ok: false con mensaje claro', () => {
    const db = open();
    const contactId = createContact(db);
    const result = completeFollowUpHandler(db, { contactId }, today);
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-no-pending',
          message: 'Este contacto no tiene un seguimiento pendiente para completar.',
        },
      ],
    });
  });

  it('completar dos veces no marca nada más', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    completeFollowUpHandler(db, { contactId }, today);
    const before = followUpRows(db);
    const second = completeFollowUpHandler(db, { contactId }, () => '2027-03-11');
    expect(errorCodeOf(second)).toBe('follow-up-no-pending');
    expect(followUpRows(db)).toEqual(before);
  });

  it('un contacto que no existe devuelve ok: false con mensaje claro', () => {
    const db = open();
    const result = completeFollowUpHandler(db, { contactId: 42 }, today);
    expect(result).toEqual({
      ok: false,
      errors: [{ code: 'contact-not-found', message: 'No se encontró el contacto.' }],
    });
  });

  it('si el siguiente es inválido, el pendiente no queda como hecho', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const before = followUpRows(db);
    const result = completeFollowUpHandler(
      db,
      { contactId, next: { dueOn: '2026-02-30', note: 'Otra' } },
      today,
    );
    expect(errorCodeOf(result)).toBe('follow-up-date-invalid');
    expect(followUpRows(db)).toEqual(before);
  });

  it('si falla fijar el siguiente, el pendiente tampoco queda como hecho', () => {
    const db = openOnDisk();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: '2027-03-15', note: 'Llamar' }, today);
    const before = followUpRows(db);
    failInsertsWithDiskFull(db);
    const result = completeFollowUpHandler(
      db,
      { contactId, next: { dueOn: '2027-03-20', note: 'Enviar precios' } },
      today,
    );
    expect(result).toEqual(SAVE_FAILED);
    vi.restoreAllMocks();
    expect(followUpRows(db)).toEqual(before);
    expect(pendingCount(db, contactId)).toBe(1);
  });

  it('con la base de solo lectura devuelve un mensaje claro y nada cambia', () => {
    const db = openOnDisk();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    db.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const before = followUpRows(readOnly);
    const result = completeFollowUpHandler(readOnly, { contactId }, today);
    expect(result).toEqual(SAVE_FAILED);
    expect(followUpRows(readOnly)).toEqual(before);
  });

  it('si el reloj da una fecha inválida no marca nada', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const before = followUpRows(db);
    const result = completeFollowUpHandler(db, { contactId }, () => '1970-01-01');
    expect(errorCodeOf(result)).toBe('clock-invalid');
    expect(followUpRows(db)).toEqual(before);
  });
});

describe('followUps:listForContact', () => {
  it('devuelve el pendiente y los hechos del más reciente al más viejo', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Primero' }, today);
    completeFollowUpHandler(db, { contactId, next: { note: 'Segundo' } }, () => '2027-03-01');
    completeFollowUpHandler(db, { contactId, next: { note: 'Tercero' } }, () => '2027-03-05');
    completeFollowUpHandler(db, { contactId, next: { note: 'Cuarto' } }, () => '2027-03-05');
    const result = listFollowUpsForContactHandler(db, { contactId }, today);
    expect(result.ok && result.value.pending?.note).toBe('Cuarto');
    expect(result.ok && result.value.done.map((followUp) => followUp.note)).toEqual([
      'Tercero',
      'Segundo',
      'Primero',
    ]);
  });

  it('sin seguimientos devuelve lista vacía', () => {
    const db = open();
    const contactId = createContact(db);
    expect(listFollowUpsForContactHandler(db, { contactId }, today)).toEqual({
      ok: true,
      value: { pending: null, done: [] },
    });
  });

  it('no mezcla los seguimientos de otro contacto', () => {
    const db = open();
    const ana = createContact(db, 'Ana');
    const beto = createContact(db, 'Beto');
    setNextFollowUpHandler(db, { contactId: beto, note: 'Beto' }, today);
    expect(listFollowUpsForContactHandler(db, { contactId: ana }, today)).toEqual({
      ok: true,
      value: { pending: null, done: [] },
    });
  });

  it.each([
    ['negociando', true],
    ['ex_cliente', true],
    ['perdido', false],
  ])('con fecha de ayer y etapa %s, atrasado es %s', (stage, overdue) => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: YESTERDAY, note: 'Llamar' }, today);
    moveToStage(db, contactId, stage);
    const result = listFollowUpsForContactHandler(db, { contactId }, today);
    expect(result.ok && result.value.pending?.overdue).toBe(overdue);
  });

  it('con fecha de hoy no está atrasado', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, dueOn: TODAY, note: 'Llamar' }, today);
    const result = listFollowUpsForContactHandler(db, { contactId }, today);
    expect(result.ok && result.value.pending?.overdue).toBe(false);
  });

  it('un contacto que no existe devuelve ok: false', () => {
    const db = open();
    expect(errorCodeOf(listFollowUpsForContactHandler(db, { contactId: 7 }, today))).toBe(
      'contact-not-found',
    );
  });

  it('si la base falla al leer devuelve un mensaje claro', () => {
    const db = open();
    const contactId = createContact(db);
    db.close();
    expect(listFollowUpsForContactHandler(db, { contactId }, today)).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-load-failed',
          message: 'No se pudieron cargar los seguimientos. Intentá de nuevo.',
        },
      ],
    });
  });
});

describe('nunca dos pendientes', () => {
  it('setNext repetido muchas veces deja uno solo, con el último valor', () => {
    const db = open();
    const contactId = createContact(db);
    for (let attempt = 1; attempt <= 20; attempt++) {
      const result = setNextFollowUpHandler(db, { contactId, note: `Nota ${attempt}` }, today);
      expect(result.ok).toBe(true);
    }
    expect(followUpRows(db)).toEqual([
      expect.objectContaining({ id: 1, note: 'Nota 20', done_on: null }),
    ]);
  });

  it('setNext idéntico dos veces da el mismo resultado y no duplica', () => {
    const db = open();
    const contactId = createContact(db);
    const input = { contactId, dueOn: '2027-03-15', note: 'Llamar' };
    const first = setNextFollowUpHandler(db, input, today);
    expect(setNextFollowUpHandler(db, input, today)).toEqual(first);
    expect(followUpRows(db)).toHaveLength(1);
  });

  it('completar y fijar el siguiente varias veces deja siempre uno pendiente', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Inicio' }, today);
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = completeFollowUpHandler(
        db,
        { contactId, next: { dueOn: '2027-03-15', note: 'Siguiente' } },
        today,
      );
      expect(result.ok).toBe(true);
      expect(pendingCount(db, contactId)).toBe(1);
    }
    expect(followUpRows(db)).toHaveLength(6);
  });

  it('dos conexiones a la misma base no logran dos pendientes', () => {
    const first = openOnDisk();
    const second = openOnDisk();
    const contactId = createContact(first);
    setNextFollowUpHandler(first, { contactId, note: 'Uno' }, today);
    setNextFollowUpHandler(second, { contactId, note: 'Dos' }, today);
    completeFollowUpHandler(first, { contactId, next: { note: 'Tres' } }, today);
    setNextFollowUpHandler(second, { contactId, note: 'Cuatro' }, today);
    expect(pendingCount(first, contactId)).toBe(1);
  });

  it.each([
    ['objeto vacío', {}],
    ['arreglo', []],
    ['texto', 'Llamar'],
    ['cero', 0],
    ['falso', false],
    ['nota vacía', { note: '' }],
    ['fecha inexistente', { note: 'Llamar', dueOn: '2027-02-30' }],
  ])('completar con un siguiente inválido (%s) no marca nada', (_label, next) => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const before = followUpRows(db);
    expect(completeFollowUpHandler(db, { contactId, next }, today).ok).toBe(false);
    expect(followUpRows(db)).toEqual(before);
  });

  it('si la base rechaza el siguiente con un trigger, el pendiente no queda hecho', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    db.exec(
      "CREATE TRIGGER block_follow_up_insert BEFORE INSERT ON follow_ups BEGIN SELECT RAISE(ABORT, 'falla'); END",
    );
    const before = followUpRows(db);
    const result = completeFollowUpHandler(db, { contactId, next: { note: 'Otra' } }, today);
    expect(result).toEqual(SAVE_FAILED);
    expect(followUpRows(db)).toEqual(before);
  });
});

describe('identificadores raros', () => {
  it.each([
    ['texto', '1'],
    ['negativo', -1],
    ['null', null],
    ['arreglo', [1]],
    ['NaN', Number.NaN],
    ['infinito', Number.POSITIVE_INFINITY],
    ['más allá del entero seguro', 2 ** 60],
  ])('contactId %s se rechaza en los tres canales', (_label, contactId) => {
    const db = open();
    createContact(db);
    expect(errorCodeOf(setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today))).toBe(
      'contact-id-invalid',
    );
    expect(errorCodeOf(completeFollowUpHandler(db, { contactId }, today))).toBe(
      'contact-id-invalid',
    );
    expect(errorCodeOf(listFollowUpsForContactHandler(db, { contactId }, today))).toBe(
      'contact-id-invalid',
    );
    expect(followUpRows(db)).toEqual([]);
  });

  it.each([null, undefined, 1, 'Llamar', []])(
    'la entrada %j se rechaza en setNext y complete',
    (input) => {
      const db = open();
      expect(errorCodeOf(setNextFollowUpHandler(db, input, today))).toBe('contact-id-invalid');
      expect(errorCodeOf(completeFollowUpHandler(db, input, today))).toBe('contact-id-invalid');
    },
  );

  it('rechaza un contactId heredado por prototipo y no guarda nada', () => {
    const db = open();
    const contactId = createContact(db);
    const inherited = Object.create({ contactId, note: 'Heredada' });
    expect(errorCodeOf(setNextFollowUpHandler(db, inherited, today))).toBe('contact-id-invalid');
    expect(errorCodeOf(completeFollowUpHandler(db, inherited, today))).toBe('contact-id-invalid');
    expect(errorCodeOf(listFollowUpsForContactHandler(db, inherited, today))).toBe(
      'contact-id-invalid',
    );
    expect(followUpRows(db)).toEqual([]);
  });

  it('ignora un siguiente heredado por prototipo al completar', () => {
    const db = open();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const input = Object.assign(Object.create({ next: { note: 'Heredado' } }), { contactId });
    const result = completeFollowUpHandler(db, input, today);
    expect(result.ok && result.value.pending).toBeNull();
  });
});

describe('contacto perdido por el canal', () => {
  it('se le puede fijar un seguimiento con fecha pasada y nunca sale atrasado', () => {
    const db = open();
    const contactId = createContact(db);
    moveToStage(db, contactId, 'perdido');
    const result = setNextFollowUpHandler(
      db,
      { contactId, dueOn: '2020-01-01', note: 'Volver a intentar' },
      today,
    );
    expect(result.ok && result.value.pending).toMatchObject({
      due_on: '2020-01-01',
      overdue: false,
    });
    moveToStage(db, contactId, 'ex_cliente');
    const former = listFollowUpsForContactHandler(db, { contactId }, today);
    expect(former.ok && former.value.pending?.overdue).toBe(true);
  });
});

describe('fallas reales de la base', () => {
  it('disco lleno real con max_page_count: la llamada que falla no cambia nada', () => {
    const db = openOnDisk();
    const contactId = createContact(db);
    setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
    const pages = db.pragma('page_count', { simple: true }) as number;
    db.pragma(`max_page_count = ${pages + 2}`);
    let failure: unknown = null;
    let before: unknown[] = [];
    for (let attempt = 0; attempt < 2000 && failure === null; attempt++) {
      before = followUpRows(db);
      const result = completeFollowUpHandler(
        db,
        { contactId, next: { dueOn: '2027-03-15', note: `${attempt}`.padEnd(200, 'w') } },
        today,
      );
      if (!result.ok) failure = result;
    }
    expect(failure).toEqual(SAVE_FAILED);
    expect(followUpRows(db)).toEqual(before);
    expect(pendingCount(db, contactId)).toBe(1);
  });

  it.each([['IMMEDIATE'], ['EXCLUSIVE']])(
    'archivo bloqueado con BEGIN %s al completar: mensaje claro y nada cambia',
    (mode) => {
      const db = openOnDisk();
      const contactId = createContact(db);
      setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
      const other = new Database(databasePath);
      opened.push(other);
      other.exec(`BEGIN ${mode}`);
      const result = completeFollowUpHandler(db, { contactId, next: { note: 'Otra' } }, today);
      other.exec('ROLLBACK');
      expect(result).toEqual(SAVE_FAILED);
      expect(followUpRows(db)).toEqual([
        expect.objectContaining({ note: 'Llamar', done_on: null }),
      ]);
    },
  );

  it.each([['IMMEDIATE'], ['EXCLUSIVE']])(
    'archivo bloqueado con BEGIN %s al fijar el siguiente seguimiento: mensaje claro y nada cambia',
    (mode) => {
      const db = openOnDisk();
      const contactId = createContact(db);
      const other = new Database(databasePath);
      opened.push(other);
      other.exec(`BEGIN ${mode}`);
      const result = setNextFollowUpHandler(db, { contactId, note: 'Llamar' }, today);
      other.exec('ROLLBACK');
      expect(result).toEqual(SAVE_FAILED);
      expect(followUpRows(db)).toEqual([]);
    },
  );
});
