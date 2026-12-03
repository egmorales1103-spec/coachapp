import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  completeFollowUpHandler,
  listFollowUpsForContactHandler,
  setNextFollowUpHandler,
} from '../src/main/follow-ups/handlers';
import { FOLLOW_UP_NOTE_MAX_LENGTH } from '../src/shared/rules';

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

const open = (): AppDatabase => {
  const db = openDatabase(databasePath);
  opened.push(db);
  return db;
};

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
    const db = open();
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
    const db = open();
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
    const db = open();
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
    const db = open();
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
