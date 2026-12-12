import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localToday } from '../src/main/clock';
import { changeContactStageHandler, createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import type { ContactStage } from '../src/shared/contact';
import { openTestDatabase } from './support/test-database';

const CREATED_ON = '2027-03-01';
const TODAY = '2027-03-10';
const today = () => TODAY;

const SAVE_FAILED_MESSAGE =
  'No se pudo cambiar la etapa. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.';

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());

const openOnDisk = (): AppDatabase => track(openDatabase(databasePath));

const createdId = (db: AppDatabase) => {
  const result = createContactHandler(db, { name: 'Ana Pérez' }, () => CREATED_ON);
  if (!result.ok) throw new Error('no se creó el contacto de prueba');
  return result.value.id;
};

const placeInStage = (db: AppDatabase, id: number, stage: ContactStage) => {
  db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, id);
};

const move = (db: AppDatabase, id: unknown, stage: unknown) =>
  changeContactStageHandler(db, { id, stage }, today);

const stageOf = (db: Database.Database, id: number) =>
  db.prepare('SELECT stage FROM contacts WHERE id = ?').pluck().get(id);

const historyOf = (db: Database.Database) =>
  db
    .prepare(
      'SELECT contact_id, from_stage, to_stage, changed_on FROM contact_stage_changes ORDER BY id',
    )
    .all();

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-stage-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('contacts:changeStage, caso normal', () => {
  it.each([
    ['lead', 'negociando'],
    ['negociando', 'lead'],
    ['contactado', 'perdido'],
  ] as const)('%s → %s cambia la etapa y guarda una fila con la fecha de hoy', (from, to) => {
    const db = open();
    const id = createdId(db);
    placeInStage(db, id, from);
    const result = move(db, id, to);
    expect(result).toEqual({
      ok: true,
      value: {
        id,
        name: 'Ana Pérez',
        stage: to,
        created_on: CREATED_ON,
        phone: null,
        origin: null,
      },
    });
    expect(stageOf(db, id)).toBe(to);
    expect(historyOf(db)).toEqual([
      { contact_id: id, from_stage: from, to_stage: to, changed_on: TODAY },
    ]);
  });

  it.each([
    ['perdido', 'contactado'],
    ['ex_cliente', 'negociando'],
  ] as const)('reingreso %s → %s conserva el historial anterior', (from, to) => {
    const db = open();
    const id = createdId(db);
    placeInStage(db, id, from);
    db.prepare(
      "INSERT INTO contact_stage_changes (contact_id, from_stage, to_stage, changed_on) VALUES (?, 'negociando', ?, '2027-03-05')",
    ).run(id, from);
    const result = move(db, id, to);
    expect(result.ok && result.value.stage).toBe(to);
    expect(historyOf(db)).toEqual([
      { contact_id: id, from_stage: 'negociando', to_stage: from, changed_on: '2027-03-05' },
      { contact_id: id, from_stage: from, to_stage: to, changed_on: TODAY },
    ]);
  });

  it('solo cambia el contacto pedido', () => {
    const db = open();
    const first = createdId(db);
    const second = createdId(db);
    expect(move(db, second, 'contactado').ok).toBe(true);
    expect(stageOf(db, first)).toBe('lead');
    expect(stageOf(db, second)).toBe('contactado');
  });

  it('sin reloj inyectado usa la fecha local del reloj de la app', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 10, 23, 30));
    const db = open();
    const id = createdId(db);
    expect(changeContactStageHandler(db, { id, stage: 'contactado' }).ok).toBe(true);
    expect(historyOf(db)).toEqual([
      { contact_id: id, from_stage: 'lead', to_stage: 'contactado', changed_on: localToday() },
    ]);
    expect(localToday()).toBe('2027-03-10');
  });
});

describe('contacts:changeStage, fecha local cerca de medianoche', () => {
  const originalTimeZone = process.env.TZ;

  afterEach(() => {
    if (originalTimeZone === undefined) Reflect.deleteProperty(process.env, 'TZ');
    else process.env.TZ = originalTimeZone;
  });

  it.each([
    ['America/Costa_Rica', '2027-04-01T05:30:00Z', '2027-03-31'],
    ['America/Costa_Rica', '2027-01-01T05:59:59Z', '2026-12-31'],
    ['America/Costa_Rica', '2027-01-01T06:00:00Z', '2027-01-01'],
    ['Asia/Tokyo', '2027-03-31T15:30:00Z', '2027-04-01'],
  ])('en %s el instante %s se guarda como %s', (timeZone, instant, expected) => {
    process.env.TZ = timeZone;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
    const db = open();
    const id = createdId(db);
    expect(changeContactStageHandler(db, { id, stage: 'negociando' }).ok).toBe(true);
    expect(historyOf(db)).toEqual([
      { contact_id: id, from_stage: 'lead', to_stage: 'negociando', changed_on: expected },
    ]);
  });
});

describe('contacts:changeStage, dato inválido o faltante', () => {
  it('lead → cliente se rechaza con el mensaje de convertir y nada cambia', () => {
    const db = open();
    const id = createdId(db);
    expect(move(db, id, 'cliente')).toEqual({
      ok: false,
      errors: [
        {
          code: 'stage-requires-conversion',
          message: 'Para pasar a cliente hay que convertirlo y crear su membresía.',
        },
      ],
    });
    expect(stageOf(db, id)).toBe('lead');
    expect(historyOf(db)).toEqual([]);
  });

  it.each([
    ['perdido', 'lead', 'stage-reentry-required'],
    ['perdido', 'cliente', 'stage-reentry-required'],
    ['cliente', 'ex_cliente', 'stage-requires-membership-closed'],
    ['cliente', 'perdido', 'stage-client-cannot-be-lost'],
    ['ex_cliente', 'perdido', 'stage-client-cannot-be-lost'],
    ['cliente', 'lead', 'stage-change-not-allowed'],
  ] as const)('%s → %s se rechaza (%s) y nada cambia', (from, to, code) => {
    const db = open();
    const id = createdId(db);
    placeInStage(db, id, from);
    expect(errorCodeOf(move(db, id, to))).toBe(code);
    expect(stageOf(db, id)).toBe(from);
    expect(historyOf(db)).toEqual([]);
  });

  it('mover a la misma etapa se rechaza sin fila en el historial', () => {
    const db = open();
    const id = createdId(db);
    expect(errorCodeOf(move(db, id, 'lead'))).toBe('stage-unchanged');
    expect(historyOf(db)).toEqual([]);
  });

  it.each([
    ['Cliente'],
    ['CONTACTADO'],
    [' contactado'],
    ['contactado '],
    ['ex cliente'],
    [''],
    [null],
    [undefined],
    [3],
    [{}],
  ])('la etapa %j se rechaza como desconocida', (stage) => {
    const db = open();
    const id = createdId(db);
    expect(move(db, id, stage)).toEqual({
      ok: false,
      errors: [{ code: 'stage-invalid', message: 'La etapa elegida no existe.' }],
    });
    expect(stageOf(db, id)).toBe('lead');
  });

  it('un id inexistente devuelve contact-not-found sin escribir', () => {
    const db = open();
    createdId(db);
    expect(move(db, 999, 'contactado')).toEqual({
      ok: false,
      errors: [{ code: 'contact-not-found', message: 'No se encontró el contacto.' }],
    });
    expect(historyOf(db)).toEqual([]);
  });

  it.each([[0], [-1], [1.5], ['1'], [null], [Number.NaN]])(
    'el id %j se rechaza como inválido',
    (id) => {
      expect(errorCodeOf(move(open(), id, 'contactado'))).toBe('contact-id-invalid');
    },
  );

  it('un id o una etapa heredados se rechazan sin escribir', () => {
    const db = open();
    const id = createdId(db);
    const withInheritedId = Object.create({ id, stage: 'contactado' });
    const withInheritedStage = Object.assign(Object.create({ stage: 'contactado' }), { id });
    expect(errorCodeOf(changeContactStageHandler(db, withInheritedId, today))).toBe(
      'contact-id-invalid',
    );
    expect(errorCodeOf(changeContactStageHandler(db, withInheritedStage, today))).toBe(
      'stage-invalid',
    );
    expect(stageOf(db, id)).toBe('lead');
    expect(historyOf(db)).toEqual([]);
  });

  it.each([[null], [undefined], ['contactado'], [7], [[1, 'contactado']]])(
    'una entrada %j que no es objeto devuelve ok: false',
    (input) => {
      const result = changeContactStageHandler(open(), input, today);
      expect(result.ok).toBe(false);
      expect(errorCodeOf(result)).toBe('contact-id-invalid');
    },
  );

  it('un ciclo largo de reingresos guarda cada cambio en orden', () => {
    const db = open();
    const id = createdId(db);
    const steps: ContactStage[] = [
      'contactado',
      'perdido',
      'negociando',
      'lead',
      'perdido',
      'contactado',
    ];
    for (const stage of steps) expect(move(db, id, stage).ok).toBe(true);
    placeInStage(db, id, 'ex_cliente');
    expect(move(db, id, 'negociando').ok).toBe(true);
    const transitions = (historyOf(db) as { from_stage: string; to_stage: string }[]).map(
      (row) => `${row.from_stage}>${row.to_stage}`,
    );
    expect(transitions).toEqual([
      'lead>contactado',
      'contactado>perdido',
      'perdido>negociando',
      'negociando>lead',
      'lead>perdido',
      'perdido>contactado',
      'ex_cliente>negociando',
    ]);
  });

  it('ignora campos extra como el motivo: el canal siempre es manual', () => {
    const db = open();
    const id = createdId(db);
    const result = changeContactStageHandler(
      db,
      { id, stage: 'cliente', reason: 'conversion' },
      today,
    );
    expect(errorCodeOf(result)).toBe('stage-requires-conversion');
    expect(stageOf(db, id)).toBe('lead');
  });

  it('al pasar a perdido el seguimiento pendiente queda como está', () => {
    const db = open();
    const id = createdId(db);
    db.prepare(
      "INSERT INTO follow_ups (contact_id, due_on, note, done_on) VALUES (?, '2027-03-12', 'Llamar', NULL)",
    ).run(id);
    const before = db.prepare('SELECT * FROM follow_ups').all();
    expect(move(db, id, 'perdido').ok).toBe(true);
    expect(db.prepare('SELECT * FROM follow_ups').all()).toEqual(before);
  });
});

describe('contacts:changeStage, servicio externo caído', () => {
  it('si falla la inserción del historial, la etapa no cambia', () => {
    const db = openOnDisk();
    const id = createdId(db);
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/^\s*INSERT INTO contact_stage_changes/i.test(sql)) {
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      }
      return originalPrepare(sql);
    });
    expect(move(db, id, 'contactado')).toEqual({
      ok: false,
      errors: [{ code: 'stage-change-failed', message: SAVE_FAILED_MESSAGE }],
    });
    vi.restoreAllMocks();
    expect(stageOf(db, id)).toBe('lead');
    expect(historyOf(db)).toEqual([]);
  });

  it('si falla la escritura del historial al ejecutarse, se deshace el cambio de etapa', () => {
    const db = open();
    const id = createdId(db);
    db.exec(
      "CREATE TRIGGER reject_history BEFORE INSERT ON contact_stage_changes BEGIN SELECT RAISE(ABORT, 'simulado'); END",
    );
    expect(errorCodeOf(move(db, id, 'negociando'))).toBe('stage-change-failed');
    expect(stageOf(db, id)).toBe('lead');
    expect(historyOf(db)).toEqual([]);
  });

  it('si falla el UPDATE de la etapa no queda historial', () => {
    const db = open();
    const id = createdId(db);
    db.exec(
      "CREATE TRIGGER reject_stage_update BEFORE UPDATE OF stage ON contacts BEGIN SELECT RAISE(ABORT, 'simulado'); END",
    );
    expect(errorCodeOf(move(db, id, 'contactado'))).toBe('stage-change-failed');
    expect(stageOf(db, id)).toBe('lead');
    expect(historyOf(db)).toEqual([]);
  });

  it.each([['2027-02-30'], ['mañana']])(
    'si el reloj devuelve la fecha inválida %j, la etapa no cambia',
    (badDate) => {
      const db = open();
      const id = createdId(db);
      const result = changeContactStageHandler(db, { id, stage: 'contactado' }, () => badDate);
      expect(errorCodeOf(result)).toBe('stage-change-failed');
      expect(stageOf(db, id)).toBe('lead');
      expect(historyOf(db)).toEqual([]);
    },
  );

  it.each([['IMMEDIATE'], ['EXCLUSIVE']])(
    'con otra conexión en BEGIN %s devuelve un mensaje claro y nada cambia',
    (mode) => {
      const db = openOnDisk();
      const id = createdId(db);
      const other = new Database(databasePath);
      opened.push(other);
      other.exec(`BEGIN ${mode}`);
      const result = move(db, id, 'contactado');
      expect(result).toEqual({
        ok: false,
        errors: [{ code: 'stage-change-failed', message: SAVE_FAILED_MESSAGE }],
      });
      other.exec('ROLLBACK');
      expect(stageOf(db, id)).toBe('lead');
      expect(historyOf(db)).toEqual([]);
    },
  );

  it('con la base de solo lectura devuelve un mensaje claro sin ruta y nada cambia', () => {
    const writable = openOnDisk();
    const id = createdId(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = changeContactStageHandler(readOnly, { id, stage: 'contactado' }, today);
    expect(result).toEqual({
      ok: false,
      errors: [{ code: 'stage-change-failed', message: SAVE_FAILED_MESSAGE }],
    });
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(JSON.stringify(result)).not.toContain('Ana');
    expect(stageOf(readOnly, id)).toBe('lead');
    expect(historyOf(readOnly)).toEqual([]);
  });

  it('si el reloj falla no cambia nada y no filtra el error', () => {
    const db = open();
    const id = createdId(db);
    const result = changeContactStageHandler(db, { id, stage: 'contactado' }, () => {
      throw new Error(`fallo en ${folder}`);
    });
    expect(errorCodeOf(result)).toBe('stage-change-failed');
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(stageOf(db, id)).toBe('lead');
  });

  it('no escribe nada en la consola', () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const db = open();
    const id = createdId(db);
    move(db, id, 'contactado');
    move(db, id, 'cliente');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
