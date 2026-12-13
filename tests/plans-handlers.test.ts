import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  createPlanHandler,
  deactivatePlanHandler,
  listPlansHandler,
  reactivatePlanHandler,
  updatePlanHandler,
} from '../src/main/plans/handlers';
import { openTestDatabase } from './support/test-database';

const TODAY = '2027-03-10';
const LATER = '2027-04-02';
const today = () => TODAY;
const later = () => LATER;

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());

const openOnDisk = (): AppDatabase => track(openDatabase(databasePath));

const codeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

const plan = (name: string, amountCents = 2_500_000) => ({
  name,
  amountCents,
  currency: 'CRC',
});

const create = (db: AppDatabase, name: string, amountCents?: number) =>
  createPlanHandler(db, plan(name, amountCents), today);

const plansTable = (db: Database.Database) => db.prepare('SELECT * FROM plans ORDER BY id').all();

const failWritesWithDiskFull = (db: AppDatabase) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (/^\s*(INSERT|UPDATE)/i.test(sql)) {
      throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
    }
    return originalPrepare(sql);
  });
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-plans-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('plans:create', () => {
  it('crea «Mensual» a 2 500 000 céntimos CRC, activo y con la fecha de hoy', () => {
    expect(create(open(), '  Mensual  ')).toEqual({
      ok: true,
      value: {
        id: 1,
        name: 'Mensual',
        price_cents: 2_500_000,
        currency: 'CRC',
        created_on: TODAY,
        deactivated_on: null,
      },
    });
  });

  it('guarda el nombre precompuesto (NFC)', () => {
    const db = open();
    expect(create(db, 'a\u0301'.repeat(31)).ok).toBe(true);
    expect(db.prepare('SELECT name FROM plans').pluck().get()).toBe('\u00E1'.repeat(31));
  });

  it.each([
    ['nombre vacío', plan('')],
    ['nombre invisible', plan('\u200B\u2800')],
    ['nombre con control', plan('Men\tsual')],
    ['nombre de 61', plan('a'.repeat(61))],
    ['nombre no texto', { name: 5, amountCents: 1500, currency: 'CRC' }],
    ['precio 0', plan('Mensual', 0)],
    ['precio negativo', plan('Mensual', -1)],
    ['precio con decimales', plan('Mensual', 1.5)],
    ['precio texto', { name: 'Mensual', amountCents: '1500', currency: 'CRC' }],
    ['precio sobre el tope', plan('Mensual', Number.MAX_SAFE_INTEGER + 2)],
    ['moneda USD', { name: 'Mensual', amountCents: 1500, currency: 'USD' }],
    ['entrada null', null],
  ])('con %s devuelve error y no guarda', (_label, input) => {
    const db = open();
    expect(createPlanHandler(db, input, today).ok).toBe(false);
    expect(plansTable(db)).toEqual([]);
  });
});

describe('nombre repetido (decisión 3)', () => {
  it.each([
    ['Mensual', 'mensual'],
    ['Mensual', 'MENSUAL'],
    ['Básico', 'BÁSICO'],
    ['Básico', 'Basico'],
    ['Básico', 'Básico  '],
    ['Plan Básico', 'plan  basico'],
    ['Básico', 'Ba\u0301sico'],
  ])('«%s» existe y «%s» se rechaza, esté activo o desactivado', (existing, repeated) => {
    const db = open();
    create(db, existing);
    expect(codeOf(create(db, repeated))).toBe('duplicate-plan-name');
    deactivatePlanHandler(db, { id: 1 }, today);
    expect(codeOf(create(db, repeated))).toBe('duplicate-plan-name');
    expect(plansTable(db)).toHaveLength(1);
  });

  it('al editar, el propio plan no cuenta y otro sí', () => {
    const db = open();
    create(db, 'Mensual');
    create(db, 'Básico');
    expect(updatePlanHandler(db, { id: 1, ...plan('MENSUAL', 3_000_000) })).toMatchObject({
      ok: true,
      value: { name: 'MENSUAL', price_cents: 3_000_000 },
    });
    expect(codeOf(updatePlanHandler(db, { id: 1, ...plan('basico') }))).toBe('duplicate-plan-name');
    expect(db.prepare('SELECT name FROM plans WHERE id = 1').pluck().get()).toBe('MENSUAL');
  });

  it('si la base rechaza por UNIQUE, devuelve duplicate-plan-name y no el genérico', () => {
    const db = open();
    create(db, 'Mensual');
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) =>
      originalPrepare(sql.startsWith('SELECT name FROM plans') ? `${sql} AND 0` : sql),
    );
    expect(codeOf(create(db, 'mensual'))).toBe('duplicate-plan-name');
    expect(plansTable(db)).toHaveLength(1);
  });
});

describe('plans:update', () => {
  it('cambia el precio del plan y no el de sus membresías (D7)', () => {
    const db = open();
    create(db, 'Mensual', 2_500_000);
    db.prepare("INSERT INTO contacts (name, stage, created_on) VALUES ('Ana', 'cliente', ?)").run(
      TODAY,
    );
    db.prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (1, 1, ?, 10, 2500000, 'CRC', ?)",
    ).run(TODAY, TODAY);
    const result = updatePlanHandler(db, {
      id: 1,
      ...plan('Mensual 2027', 3_000_000),
    });
    expect(result).toMatchObject({
      ok: true,
      value: { name: 'Mensual 2027', price_cents: 3_000_000 },
    });
    expect(db.prepare('SELECT price_cents FROM memberships').pluck().all()).toEqual([2_500_000]);
  });

  it('edita un plan desactivado sin reactivarlo', () => {
    const db = open();
    create(db, 'Mensual');
    deactivatePlanHandler(db, { id: 1 }, today);
    expect(updatePlanHandler(db, { id: 1, ...plan('Mensual', 1_000) })).toMatchObject({
      ok: true,
      value: { price_cents: 1_000, deactivated_on: TODAY },
    });
  });

  it('con datos inválidos no guarda', () => {
    const db = open();
    create(db, 'Mensual');
    const before = plansTable(db);
    expect(updatePlanHandler(db, { id: 1, ...plan('', 0) }).ok).toBe(false);
    expect(plansTable(db)).toEqual(before);
  });
});

describe.each([
  ['plans:update', (db: AppDatabase, id: unknown) => updatePlanHandler(db, { id, ...plan('X') })],
  ['plans:deactivate', (db: AppDatabase, id: unknown) => deactivatePlanHandler(db, { id }, today)],
  ['plans:reactivate', (db: AppDatabase, id: unknown) => reactivatePlanHandler(db, { id })],
])('%s con un id malo', (_channel, call) => {
  it('un id que no existe da plan no encontrado', () => {
    const db = open();
    expect(codeOf(call(db, 99))).toBe('plan-not-found');
  });

  it.each([0, -1, 1.5, '1', null, undefined, Number.MAX_SAFE_INTEGER + 1])(
    'el id %j da identificador no válido',
    (id) => {
      expect(codeOf(call(open(), id))).toBe('plan-id-invalid');
    },
  );
});

describe('plans:deactivate, plans:reactivate y plans:list', () => {
  it('desactiva con la fecha de hoy, reactiva dejándola vacía y lista los activos primero', () => {
    const db = open();
    create(db, 'Básico');
    create(db, 'Anual');
    create(db, 'Mensual');
    expect(deactivatePlanHandler(db, { id: 2 }, today)).toMatchObject({
      ok: true,
      value: { id: 2, deactivated_on: TODAY },
    });
    const names = (result: ReturnType<typeof listPlansHandler>) =>
      result.ok ? result.value.map(({ name, deactivated_on }) => [name, deactivated_on]) : [];
    expect(names(listPlansHandler(db))).toEqual([
      ['Básico', null],
      ['Mensual', null],
      ['Anual', TODAY],
    ]);
    expect(reactivatePlanHandler(db, { id: 2 })).toMatchObject({
      ok: true,
      value: { deactivated_on: null },
    });
    expect(names(listPlansHandler(db))[0]).toEqual(['Anual', null]);
  });

  it('repetir desactivar conserva la fecha original y repetir reactivar no cambia nada', () => {
    const db = open();
    create(db, 'Mensual');
    deactivatePlanHandler(db, { id: 1 }, today);
    expect(deactivatePlanHandler(db, { id: 1 }, later)).toMatchObject({
      ok: true,
      value: { deactivated_on: TODAY },
    });
    reactivatePlanHandler(db, { id: 1 });
    const before = plansTable(db);
    expect(reactivatePlanHandler(db, { id: 1 })).toMatchObject({
      ok: true,
      value: { deactivated_on: null },
    });
    expect(plansTable(db)).toEqual(before);
  });
});

describe('servicio externo caído', () => {
  const SAVE_FAILED = 'plan-save-failed';

  it.each([
    ['crear', (db: AppDatabase) => create(db, 'Anual')],
    ['editar', (db: AppDatabase) => updatePlanHandler(db, { id: 1, ...plan('Otro', 9) })],
    ['desactivar', (db: AppDatabase) => deactivatePlanHandler(db, { id: 1 }, today)],
  ])('con la base de solo lectura, %s falla con mensaje claro y nada cambia', (_label, call) => {
    const writable = openOnDisk();
    create(writable, 'Mensual');
    const before = plansTable(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = call(readOnly);
    expect(codeOf(result)).toBe(SAVE_FAILED);
    expect(result.ok ? '' : result.errors[0]?.message).toContain('espacio en el disco');
    expect(plansTable(readOnly)).toEqual(before);
  });

  it('con la base de solo lectura, reactivar falla y el plan sigue desactivado', () => {
    const writable = openOnDisk();
    create(writable, 'Mensual');
    deactivatePlanHandler(writable, { id: 1 }, today);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(codeOf(reactivatePlanHandler(readOnly, { id: 1 }))).toBe(SAVE_FAILED);
    expect(plansTable(readOnly)).toMatchObject([{ deactivated_on: TODAY }]);
  });

  it('con la base de solo lectura, repetir desactivar o reactivar devuelve ok y el plan intacto (decisión 12)', () => {
    const writable = openOnDisk();
    create(writable, 'Mensual');
    create(writable, 'Anual');
    deactivatePlanHandler(writable, { id: 1 }, today);
    const before = plansTable(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(deactivatePlanHandler(readOnly, { id: 1 }, later)).toEqual({
      ok: true,
      value: before[0],
    });
    expect(reactivatePlanHandler(readOnly, { id: 2 })).toEqual({ ok: true, value: before[1] });
    expect(plansTable(readOnly)).toEqual(before);
  });

  it.each([
    ['crear', (db: AppDatabase) => create(db, 'Anual')],
    ['editar', (db: AppDatabase) => updatePlanHandler(db, { id: 1, ...plan('Otro', 9) })],
    ['desactivar', (db: AppDatabase) => deactivatePlanHandler(db, { id: 1 }, today)],
  ])('con el disco lleno, %s falla y nada cambia', (_label, call) => {
    const db = openOnDisk();
    create(db, 'Mensual');
    const before = plansTable(db);
    failWritesWithDiskFull(db);
    expect(codeOf(call(db))).toBe(SAVE_FAILED);
    vi.restoreAllMocks();
    expect(plansTable(db)).toEqual(before);
  });

  it('si la lectura falla, la lista devuelve un error claro', () => {
    const db = open();
    db.close();
    expect(codeOf(listPlansHandler(db))).toBe('plan-list-failed');
  });
});
