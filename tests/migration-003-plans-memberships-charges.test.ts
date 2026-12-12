import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MigrationError } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { createContacts } from '../src/main/db/migrations/001-contacts';
import { addContactDetails } from '../src/main/db/migrations/002-contact-details';
import { addPlansMembershipsCharges } from '../src/main/db/migrations/003-plans-memberships-charges';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import type { PremigrationCopyError } from '../src/main/db/premigration-copy';
import { describeStartupError } from '../src/main/db/startup-error';
import { MAX_AMOUNT_CENTS, PLAN_NAME_MAX_LENGTH } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const VALID_DATE = '2027-01-15';
const UP_TO_TWO = [createContacts, addContactDetails];
const UP_TO_THREE = [...UP_TO_TWO, addPlansMembershipsCharges];
const NEW_TABLES_SQL =
  "SELECT name FROM sqlite_master WHERE name IN ('plans', 'memberships', 'charges')";

type Row = Record<string, unknown>;
type Inserter = (db: Database.Database, row?: Row) => number;

let folder: string;
let plansCreated: number;
let opened: AppDatabase[];

const path = () => join(folder, 'datos.db');

function track(db: AppDatabase): AppDatabase {
  opened.push(db);
  return db;
}

const open = (migrations = MIGRATIONS) => track(openTestDatabase(migrations));
const openOnDisk = (migrations = MIGRATIONS) => track(openDatabase(path(), migrations));
const inspect = (file: string) => track(new Database(file, { readonly: true }));

const version = (db: Database.Database) => db.pragma('user_version', { simple: true });
const copies = () => readdirSync(folder).filter((file) => file.endsWith('.bak'));
const backup = () => inspect(join(folder, copies()[0] ?? ''));
const count = (db: Database.Database, table: string) =>
  db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no ocurrió');
}

const expectConstraint = (fn: () => unknown) => {
  const error = catchError(fn) as { code?: string };
  expect(error.code).toMatch(/^SQLITE_CONSTRAINT/);
};

function insert(db: Database.Database, table: string, row: Row): number {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`;
  return Number(db.prepare(sql).run(...Object.values(row)).lastInsertRowid);
}

const RECORD = { currency: 'CRC', created_on: VALID_DATE };
const PLAN = { price_cents: 2500000, ...RECORD };
const MEMBERSHIP = { start_on: VALID_DATE, day_of_month: 15, price_cents: 2500000, ...RECORD };
const CHARGE = { period: '2027-01', due_on: VALID_DATE, amount_cents: 2500000, ...RECORD };

const insertContact = (db: Database.Database, name = 'Ana') =>
  insert(db, 'contacts', { name, created_on: VALID_DATE });

const insertPlan: Inserter = (db, row = {}) =>
  insert(db, 'plans', { name: `Plan ${++plansCreated}`, ...PLAN, ...row });

const insertMembership: Inserter = (db, row = {}) =>
  insert(db, 'memberships', {
    contact_id: row.contact_id ?? insertContact(db),
    plan_id: row.plan_id ?? insertPlan(db),
    ...MEMBERSHIP,
    ...row,
  });

const insertCharge: Inserter = (db, row = {}) =>
  insert(db, 'charges', {
    membership_id: row.membership_id ?? insertMembership(db),
    ...CHARGE,
    ...row,
  });

const AMOUNT_COLUMN = { plans: 'price_cents', memberships: 'price_cents', charges: 'amount_cents' };

const INSERTERS: Record<string, Inserter> = {
  plans: insertPlan,
  memberships: insertMembership,
  charges: insertCharge,
};

function seedVersionTwo(): void {
  const db = openOnDisk(UP_TO_TWO);
  const ana = insertContact(db, 'Ana');
  insertContact(db, 'Luis');
  const change = { from_stage: 'lead', to_stage: 'contactado', changed_on: '2026-11-20' };
  insert(db, 'contact_stage_changes', { contact_id: ana, ...change });
  insert(db, 'follow_ups', { contact_id: ana, due_on: '2026-12-01', note: 'Llamar' });
  db.close();
}

const snapshotVersionTwo = (db: Database.Database) =>
  ['contacts', 'contact_stage_changes', 'follow_ups'].map((table) =>
    db.prepare(`SELECT * FROM ${table} ORDER BY id`).all(),
  );

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
  plansCreated = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 3: caso normal', () => {
  it('lleva una base en versión 2 a la 3 con todo intacto y deja la copia previa en versión 2', () => {
    expect(MIGRATIONS[2]).toBe(addPlansMembershipsCharges);
    expect(addPlansMembershipsCharges.version).toBe(3);
    seedVersionTwo();
    const before = snapshotVersionTwo(inspect(path()));
    const db = openOnDisk(UP_TO_THREE);
    expect(version(db)).toBe(3);
    expect(snapshotVersionTwo(db)).toEqual(before);
    expect(db.prepare(NEW_TABLES_SQL).pluck().all()).toHaveLength(3);
    expect(copies()).toHaveLength(1);
    expect(version(backup())).toBe(2);
    expect(snapshotVersionTwo(backup())).toEqual(before);
  });

  it('guarda planes, membresías y cobros, incluido el día 31 con fecha límite 2027-02-28', () => {
    const db = open();
    insertPlan(db, { deactivated_on: '2027-03-01' });
    insertPlan(db, { name: 'a'.repeat(PLAN_NAME_MAX_LENGTH) });
    const membershipId = insertMembership(db, { plan_id: insertPlan(db) });
    insertCharge(db, { membership_id: membershipId });
    expect(db.prepare('SELECT * FROM charges').get()).toMatchObject(CHARGE);
    const dayThirtyOne = insertMembership(db, { day_of_month: 31, start_on: '2027-01-31' });
    insertCharge(db, { membership_id: dayThirtyOne, period: '2027-02', due_on: '2027-02-28' });
  });

  it('permite otro periodo de la misma membresía y el mismo periodo de otra', () => {
    const db = open();
    const first = insertMembership(db);
    const second = insertMembership(db, { contact_id: insertContact(db, 'Luis'), plan_id: 1 });
    insertCharge(db, { membership_id: first, period: '2027-01' });
    insertCharge(db, { membership_id: first, period: '2027-02' });
    insertCharge(db, { membership_id: second, period: '2027-01' });
    expect(count(db, 'charges')).toBe(3);
  });

  it.each([
    ...Object.entries(AMOUNT_COLUMN).flatMap(([table, column]) => [
      [table, column, '1500'],
      [table, column, BigInt(MAX_AMOUNT_CENTS)],
    ]),
    ['memberships', 'day_of_month', '15'],
  ] as [string, string, unknown][])('en %s guarda %s = %s como entero', (table, column, input) => {
    const db = open();
    INSERTERS[table]?.(db, { [column]: input });
    const sql = `SELECT ${column} AS value, typeof(${column}) AS type FROM ${table}`;
    expect(db.prepare(sql).get()).toEqual({ value: Number(input), type: 'integer' });
  });
});

const BAD_MONEY = [0, -100, 1500.5, '1500.5', 'abc', '', null, BigInt(MAX_AMOUNT_CENTS) + 1n];
const BAD_CURRENCY = ['USD', 'crc', '', null];
const BAD_DATE = ['2027-02-30', '2027-1-5', 'hoy'];
const MISSING_ROW = [999];
const BLANK_OR_NUL = ['', '   ', '\t', '\n', '\u00a0', '\u200b', 'Plan\u0000'];

const INVALID_VALUES = [
  ...Object.entries(AMOUNT_COLUMN).flatMap(([table, amount]) => [
    [table, amount, BAD_MONEY],
    [table, 'currency', BAD_CURRENCY],
    [table, 'created_on', BAD_DATE],
  ]),
  ['plans', 'name', [null, ...BLANK_OR_NUL, 'a'.repeat(PLAN_NAME_MAX_LENGTH + 1)]],
  ['plans', 'deactivated_on', BAD_DATE],
  ['memberships', 'contact_id', MISSING_ROW],
  ['memberships', 'plan_id', MISSING_ROW],
  ['memberships', 'start_on', BAD_DATE],
  ['memberships', 'day_of_month', [0, 32, 15.5, '15.5', 'abc', null]],
  ['charges', 'membership_id', MISSING_ROW],
  ['charges', 'period', ['2027-13', '2027-1', '2027-00', '202701', '2027-01-01', null]],
  ['charges', 'due_on', BAD_DATE],
] as [string, string, unknown[]][];

describe('migración 3: la base rechaza datos inválidos', () => {
  it('rechaza un segundo cobro de la misma membresía y periodo', () => {
    const db = open();
    const membershipId = insertMembership(db);
    insertCharge(db, { membership_id: membershipId });
    expectConstraint(() => insertCharge(db, { membership_id: membershipId, due_on: '2027-01-16' }));
    expect(count(db, 'charges')).toBe(1);
  });

  it.each(
    INVALID_VALUES.flatMap(([table, column, values]) =>
      values.map((value) => [table, column, value] as const),
    ),
  )('en %s rechaza %s = %o', (table, column, value) => {
    const db = open();
    expectConstraint(() => INSERTERS[table]?.(db, { [column]: value }));
    expect(count(db, table)).toBe(0);
  });

  it('rechaza un nombre repetido en otras mayúsculas, no si difiere en tildes (decisión 10)', () => {
    const db = open();
    insertPlan(db, { name: 'Mensual', deactivated_on: '2027-02-01' });
    expectConstraint(() => insertPlan(db, { name: 'mensual' }));
    expectConstraint(() => insertPlan(db, { name: 'MENSUAL' }));
    insertPlan(db, { name: 'Básico' });
    insertPlan(db, { name: 'BÁSICO' });
    expect(count(db, 'plans')).toBe(3);
  });

  it.each(['plans', 'memberships', 'contacts'])('no deja borrar en %s lo usado', (table) => {
    const db = open();
    insertCharge(db);
    expectConstraint(() => db.prepare(`DELETE FROM ${table} WHERE id = 1`).run());
    expect(['plans', 'memberships', 'charges'].map((name) => count(db, name))).toEqual([1, 1, 1]);
  });
});

describe('migración 3: fallas al migrar', () => {
  it('si falla después de crear plans, queda en versión 2 sin tablas nuevas y la copia abre igual', () => {
    seedVersionTwo();
    const before = snapshotVersionTwo(inspect(path()));
    const realExec = Database.prototype.exec;
    vi.spyOn(Database.prototype, 'exec').mockImplementation(function (this: AppDatabase, sql) {
      if (sql.includes('CREATE TABLE memberships')) throw new Error('falla simulada');
      return realExec.call(this, sql);
    });
    const error = catchError(() => openOnDisk());
    expect(error).toBeInstanceOf(MigrationError);
    expect(describeStartupError(error)).toMatch(/copia de seguridad/);
    const after = inspect(path());
    expect(version(after)).toBe(2);
    expect(after.prepare(NEW_TABLES_SQL).all()).toEqual([]);
    expect(snapshotVersionTwo(after)).toEqual(before);
    expect(copies()).toHaveLength(1);
    expect(version(backup())).toBe(2);
    expect(snapshotVersionTwo(backup())).toEqual(before);
  });

  it('con el disco lleno al copiar, no migra y la base sigue en versión 2 sin cambios', () => {
    seedVersionTwo();
    const original = readFileSync(path());
    const realPrepare = Database.prototype.prepare;
    vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (this: AppDatabase, sql) {
      if (!sql.startsWith('VACUUM INTO')) return realPrepare.call(this, sql);
      const diskFull = Object.assign(new Error('disco lleno'), { code: 'SQLITE_FULL' });
      return {
        run: () => {
          throw diskFull;
        },
      } as unknown as Database.Statement;
    });

    const error = catchError(() => openOnDisk());
    expect((error as PremigrationCopyError).kind).toBe('copy-failed');
    expect(describeStartupError(error)).toMatch(/no se cambió nada/);
    expect(copies()).toEqual([]);
    expect(readFileSync(path()).equals(original)).toBe(true);
    vi.restoreAllMocks();
    const after = inspect(path());
    expect(version(after)).toBe(2);
    expect(after.prepare(NEW_TABLES_SQL).all()).toEqual([]);
  });
});
