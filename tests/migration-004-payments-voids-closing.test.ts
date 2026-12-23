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
import { addPaymentsVoidsClosing } from '../src/main/db/migrations/004-payments-voids-closing';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import type { PremigrationCopyError } from '../src/main/db/premigration-copy';
import { describeStartupError } from '../src/main/db/startup-error';
import { VOID_REASON_MAX_LENGTH } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const UP_TO_THREE = [createContacts, addContactDetails, addPlansMembershipsCharges];
const VERSION_THREE_TABLES = [
  'contacts',
  'contact_stage_changes',
  'follow_ups',
  'plans',
  'memberships',
  'charges',
];
const NEW_COLUMNS = ['paid_on', 'voided_on', 'closed_on'];
const NEW_TABLES_SQL =
  "SELECT name FROM sqlite_master WHERE name IN ('charge_events', 'app_state', 'charges_by_paid_on', 'memberships_one_active_per_contact_plan')";

type Row = Record<string, unknown>;

let folder: string;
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
const columnsOf = (db: Database.Database, table: string) =>
  db.prepare<[string], string>('SELECT name FROM pragma_table_info(?)').pluck().all(table);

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
  return error;
};

function insert(db: Database.Database, table: string, row: Row): number {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`;
  return Number(db.prepare(sql).run(...Object.values(row)).lastInsertRowid);
}

const update = (db: Database.Database, table: string, id: number, row: Row) => {
  const assignments = Object.keys(row).map((column) => `${column} = ?`);
  db.prepare(`UPDATE ${table} SET ${assignments} WHERE id = ?`).run(...Object.values(row), id);
};

const RECORD = { currency: 'CRC', created_on: '2026-09-01' };
const MEMBERSHIP = { start_on: '2026-09-15', day_of_month: 15, price_cents: 2500000, ...RECORD };
const CHARGE = { due_on: '2026-09-15', amount_cents: 2500000, ...RECORD };
const EVENT = { kind: 'payment', occurred_on: '2026-09-20', created_on: '2026-09-20' };

const insertContact = (db: Database.Database, name: string) =>
  insert(db, 'contacts', { name, created_on: '2026-08-01' });

const insertPlan = (db: Database.Database, name: string) =>
  insert(db, 'plans', { name, price_cents: 2500000, ...RECORD });

const insertMembership = (db: Database.Database, contactId: number, planId: number, row = {}) =>
  insert(db, 'memberships', { contact_id: contactId, plan_id: planId, ...MEMBERSHIP, ...row });

const insertCharge = (db: Database.Database, membershipId: number, period: string, row = {}) =>
  insert(db, 'charges', { membership_id: membershipId, period, ...CHARGE, ...row });

const insertEvent = (db: Database.Database, chargeId: number, row: Row = {}) =>
  insert(db, 'charge_events', { charge_id: chargeId, ...EVENT, ...row });

function seedVersionThree(): void {
  const db = openOnDisk(UP_TO_THREE);
  const ana = insertContact(db, 'Ana');
  const luis = insertContact(db, 'Luis');
  insert(db, 'follow_ups', { contact_id: luis, due_on: '2026-12-01', note: 'Llamar' });
  const mensual = insertPlan(db, 'Mensual');
  const trimestral = insertPlan(db, 'Trimestral');
  const anaMensual = insertMembership(db, ana, mensual);
  insertMembership(db, ana, trimestral);
  insertMembership(db, luis, mensual);
  insertCharge(db, anaMensual, '2026-09');
  insertCharge(db, anaMensual, '2026-10', { due_on: '2026-10-15' });
  db.close();
}

const snapshotVersionThree = (db: Database.Database) =>
  VERSION_THREE_TABLES.map((table) =>
    db
      .prepare(`SELECT * FROM ${table} ORDER BY id`)
      .all()
      .map((row) =>
        Object.fromEntries(
          Object.entries(row as Row).filter(([column]) => !NEW_COLUMNS.includes(column)),
        ),
      ),
  );

function openWithCharge() {
  const db = open();
  const membershipId = insertMembership(db, insertContact(db, 'Ana'), insertPlan(db, 'Mensual'));
  const chargeId = insertCharge(db, membershipId, '2026-09');
  return { db, membershipId, chargeId };
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 4: caso normal', () => {
  it('lleva una base en versión 3 a la 4 con todo intacto y deja la copia previa en versión 3', () => {
    expect(MIGRATIONS[3]).toBe(addPaymentsVoidsClosing);
    expect(addPaymentsVoidsClosing.version).toBe(4);
    seedVersionThree();
    const before = snapshotVersionThree(inspect(path()));
    const db = openOnDisk();
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(snapshotVersionThree(db)).toEqual(before);
    expect(db.prepare('SELECT paid_on, voided_on FROM charges').all()).toEqual([
      { paid_on: null, voided_on: null },
      { paid_on: null, voided_on: null },
    ]);
    expect(db.prepare('SELECT closed_on FROM memberships').pluck().all()).toEqual([
      null,
      null,
      null,
    ]);
    expect(db.prepare('SELECT * FROM app_state').all()).toEqual([{ id: 1, last_seen_on: null }]);
    expect(count(db, 'charge_events')).toBe(0);
    expect(db.prepare(NEW_TABLES_SQL).pluck().all()).toHaveLength(4);
    expect(copies()).toHaveLength(1);
    expect(version(backup())).toBe(3);
    expect(snapshotVersionThree(backup())).toEqual(before);
  });

  it('guarda un pago, una anulación con motivo y su corrección, con el historial completo', () => {
    const { db, membershipId, chargeId } = openWithCharge();
    update(db, 'charges', chargeId, { paid_on: '2026-09-20' });
    insertEvent(db, chargeId);
    update(db, 'charges', chargeId, { paid_on: null });
    insertEvent(db, chargeId, { kind: 'payment_voided', reason: 'Pago registrado por error' });
    const otherCharge = insertCharge(db, membershipId, '2026-10', { due_on: '2026-10-15' });
    update(db, 'charges', otherCharge, { voided_on: '2026-10-02' });
    insertEvent(db, otherCharge, { kind: 'charge_voided', reason: 'Vacaciones' });
    update(db, 'charges', otherCharge, { voided_on: null });
    insertEvent(db, otherCharge, { kind: 'charge_void_undone', reason: 'x'.repeat(200) });
    expect(VOID_REASON_MAX_LENGTH).toBe(200);
    expect(db.prepare('SELECT charge_id, kind FROM charge_events ORDER BY id').all()).toEqual([
      { charge_id: chargeId, kind: 'payment' },
      { charge_id: chargeId, kind: 'payment_voided' },
      { charge_id: otherCharge, kind: 'charge_voided' },
      { charge_id: otherCharge, kind: 'charge_void_undone' },
    ]);
  });

  it('un cobro anulado sigue ocupando su periodo (D27)', () => {
    const { db, membershipId, chargeId } = openWithCharge();
    update(db, 'charges', chargeId, { voided_on: '2026-09-02' });
    expectConstraint(() => insertCharge(db, membershipId, '2026-09'));
    expect(count(db, 'charges')).toBe(1);
  });

  it('guarda el cierre de una membresía y la última apertura', () => {
    const { db, membershipId } = openWithCharge();
    update(db, 'memberships', membershipId, { closed_on: '2026-09-01' });
    update(db, 'app_state', 1, { last_seen_on: '2026-12-07' });
    expect(db.prepare('SELECT closed_on FROM memberships').pluck().get()).toBe('2026-09-01');
    expect(db.prepare('SELECT last_seen_on FROM app_state').pluck().get()).toBe('2026-12-07');
  });

  it('acepta una membresía activa y otras cerradas del mismo contacto y plan', () => {
    const { db, membershipId } = openWithCharge();
    update(db, 'memberships', membershipId, { closed_on: '2026-10-31' });
    insertMembership(db, 1, 1, { closed_on: '2026-11-30' });
    insertMembership(db, 1, 1);
    expect(count(db, 'memberships')).toBe(3);
  });
});

const BAD_DATES = ['2026-02-30', '2026-2-3', 'hoy', '', 20260920];

describe('migración 4: la base rechaza datos inválidos', () => {
  it('rechaza un cobro pagado y anulado a la vez por INSERT (D27)', () => {
    const { db, membershipId } = openWithCharge();
    const both = { paid_on: '2026-10-20', voided_on: '2026-10-20' };
    expectConstraint(() => insertCharge(db, membershipId, '2026-10', both));
    expect(count(db, 'charges')).toBe(1);
  });

  it('rechaza un cobro pagado y anulado a la vez por UPDATE (D27)', () => {
    const { db, chargeId } = openWithCharge();
    const both = { paid_on: '2026-09-20', voided_on: '2026-09-20' };
    expectConstraint(() => update(db, 'charges', chargeId, both));
    expect(db.prepare('SELECT paid_on, voided_on FROM charges').get()).toEqual({
      paid_on: null,
      voided_on: null,
    });
  });

  it.each([
    [{ paid_on: '2026-09-20' }, { voided_on: '2026-09-21' }],
    [{ voided_on: '2026-09-21' }, { paid_on: '2026-09-20' }],
  ])('rechaza un cobro con %o al que después se le pone %o (D27)', (first, second) => {
    const { db, chargeId } = openWithCharge();
    update(db, 'charges', chargeId, first);
    expectConstraint(() => update(db, 'charges', chargeId, second));
    expect(db.prepare('SELECT paid_on, voided_on FROM charges').get()).toEqual({
      paid_on: null,
      voided_on: null,
      ...first,
    });
  });

  it.each(
    (
      [
        ['charges', 'paid_on'],
        ['charges', 'voided_on'],
        ['memberships', 'closed_on'],
        ['app_state', 'last_seen_on'],
      ] as const
    ).flatMap(([table, column]) => BAD_DATES.map((value) => [table, column, value] as const)),
  )('en %s rechaza %s = %o', (table, column, value) => {
    const { db } = openWithCharge();
    expectConstraint(() => update(db, table, 1, { [column]: value }));
    expect(db.prepare(`SELECT ${column} FROM ${table}`).pluck().get()).toBeNull();
  });

  it.each(BAD_DATES)('en charge_events rechaza occurred_on = %o', (value) => {
    const { db, chargeId } = openWithCharge();
    expectConstraint(() => insertEvent(db, chargeId, { occurred_on: value }));
    expect(count(db, 'charge_events')).toBe(0);
  });

  it.each([
    ['un tipo fuera de la lista', { kind: 'refund', reason: 'Motivo' }],
    ['un tipo vacío', { kind: null }],
    ['una anulación sin motivo', { kind: 'charge_voided' }],
    ['una anulación de pago sin motivo', { kind: 'payment_voided', reason: null }],
    ['una corrección sin motivo', { kind: 'charge_void_undone' }],
    ['un motivo vacío', { kind: 'charge_voided', reason: '' }],
    ['un motivo de solo espacios', { kind: 'charge_voided', reason: '   ' }],
    ['un motivo de saltos y tabuladores', { kind: 'charge_voided', reason: '\t\n' }],
    ['un motivo de espacios invisibles', { kind: 'charge_voided', reason: ' ​' }],
    ['un motivo con NUL', { kind: 'charge_voided', reason: 'Motivo\u0000' }],
    ['un motivo binario', { kind: 'charge_voided', reason: Buffer.from('Motivo') }],
    ['un motivo largo', { kind: 'charge_voided', reason: 'x'.repeat(VOID_REASON_MAX_LENGTH + 1) }],
    ['un pago con motivo', { kind: 'payment', reason: 'No corresponde' }],
    ['un cobro que no existe', { charge_id: 999 }],
    ['sin fecha de creación', { created_on: null }],
  ])('rechaza un evento con %s', (_label, row) => {
    const { db, chargeId } = openWithCharge();
    expectConstraint(() => insertEvent(db, chargeId, row));
    expect(count(db, 'charge_events')).toBe(0);
  });

  it.each([
    ['modificar', "UPDATE charge_events SET reason = 'Otro motivo' WHERE id = 1"],
    ['borrar', 'DELETE FROM charge_events WHERE id = 1'],
  ])('no deja %s un evento', (_label, sql) => {
    const { db, chargeId } = openWithCharge();
    insertEvent(db, chargeId, { kind: 'charge_voided', reason: 'Vacaciones' });
    const error = expectConstraint(() => db.prepare(sql).run()) as Error;
    expect(error.message).toMatch(/eventos de un cobro no se/);
    expect(db.prepare('SELECT reason FROM charge_events').pluck().all()).toEqual(['Vacaciones']);
  });

  it.each(['REPLACE INTO', 'INSERT OR REPLACE INTO'])(
    'no deja reescribir un evento con %s y su id',
    (verb) => {
      const { db, chargeId } = openWithCharge();
      insertEvent(db, chargeId, { kind: 'charge_voided', reason: 'Vacaciones' });
      const original = db.prepare('SELECT * FROM charge_events').all();
      const error = expectConstraint(() =>
        db
          .prepare(
            `${verb} charge_events (id, charge_id, kind, occurred_on, reason, created_on) VALUES (1, ?, 'payment', '2026-09-20', NULL, '2026-09-20')`,
          )
          .run(chargeId),
      ) as Error;
      expect(error.message).toMatch(/eventos de un cobro no se reemplazan/);
      expect(db.prepare('SELECT * FROM charge_events').all()).toEqual(original);
    },
  );

  it.each([-1, 0])('rechaza un evento con id %i y después guarda uno normal', (id) => {
    const { db, chargeId } = openWithCharge();
    expectConstraint(() => insertEvent(db, chargeId, { id }));
    expect(count(db, 'charge_events')).toBe(0);
    insertEvent(db, chargeId);
    insertEvent(db, chargeId, { kind: 'payment_voided', reason: 'Error' });
    expect(db.prepare('SELECT id FROM charge_events ORDER BY id').pluck().all()).toEqual([1, 2]);
  });

  it('un REPLACE con id NULL entra como evento nuevo', () => {
    const { db, chargeId } = openWithCharge();
    insertEvent(db, chargeId, { kind: 'charge_voided', reason: 'Vacaciones' });
    db.prepare(
      "REPLACE INTO charge_events (id, charge_id, kind, occurred_on, reason, created_on) VALUES (NULL, ?, 'charge_void_undone', '2026-09-21', 'Error', '2026-09-21')",
    ).run(chargeId);
    expect(db.prepare('SELECT id, kind FROM charge_events ORDER BY id').all()).toEqual([
      { id: 1, kind: 'charge_voided' },
      { id: 2, kind: 'charge_void_undone' },
    ]);
  });

  it('un evento nuevo sin id se sigue guardando después de otros', () => {
    const { db, chargeId } = openWithCharge();
    insertEvent(db, chargeId, { kind: 'charge_voided', reason: 'Vacaciones' });
    insertEvent(db, chargeId, { kind: 'charge_void_undone', reason: 'Error' });
    expect(db.prepare('SELECT id FROM charge_events ORDER BY id').pluck().all()).toEqual([1, 2]);
  });

  it('no deja borrar un cobro con eventos', () => {
    const { db, chargeId } = openWithCharge();
    insertEvent(db, chargeId);
    expectConstraint(() => db.prepare('DELETE FROM charges WHERE id = ?').run(chargeId));
  });

  it.each([{ id: 2 }, { id: 1 }, { last_seen_on: '2026-12-07' }])(
    'rechaza una segunda fila en app_state: %o',
    (row) => {
      const db = open();
      expectConstraint(() => insert(db, 'app_state', row));
      expect(count(db, 'app_state')).toBe(1);
    },
  );

  it('no deja borrar la fila de app_state', () => {
    const db = open();
    const error = expectConstraint(() => db.prepare('DELETE FROM app_state').run()) as Error;
    expect(error.message).toMatch(/estado de la aplicación no se borra/);
    expect(db.prepare('SELECT * FROM app_state').all()).toEqual([{ id: 1, last_seen_on: null }]);
  });

  it('un REPLACE de la fila de app_state la deja con id 1 y una fecha válida o rechaza', () => {
    const db = open();
    const replace = (lastSeenOn: unknown) =>
      db.prepare('REPLACE INTO app_state (id, last_seen_on) VALUES (1, ?)').run(lastSeenOn);
    replace('2026-12-07');
    expect(db.prepare('SELECT * FROM app_state').all()).toEqual([
      { id: 1, last_seen_on: '2026-12-07' },
    ]);
    expectConstraint(() => replace('2026-02-30'));
    expectConstraint(() =>
      db.prepare("REPLACE INTO app_state (id, last_seen_on) VALUES (2, '2026-12-07')").run(),
    );
    expect(db.prepare('SELECT * FROM app_state').all()).toEqual([
      { id: 1, last_seen_on: '2026-12-07' },
    ]);
  });

  it('rechaza dos membresías activas del mismo contacto y plan', () => {
    const { db, membershipId } = openWithCharge();
    expectConstraint(() => insertMembership(db, 1, 1));
    update(db, 'memberships', membershipId, { closed_on: '2026-10-31' });
    insertMembership(db, 1, 1);
    expectConstraint(() => update(db, 'memberships', membershipId, { closed_on: null }));
    expect(count(db, 'memberships')).toBe(2);
  });
});

describe('migración 4: fallas al migrar', () => {
  it('si falla después de agregar las columnas de charges, queda en versión 3 sin cambios y la copia abre igual', () => {
    seedVersionThree();
    const before = snapshotVersionThree(inspect(path()));
    const realExec = Database.prototype.exec;
    vi.spyOn(Database.prototype, 'exec').mockImplementation(function (this: AppDatabase, sql) {
      if (sql.includes('CREATE INDEX charges_by_paid_on')) throw new Error('falla simulada');
      return realExec.call(this, sql);
    });
    const error = catchError(() => openOnDisk());
    expect(error).toBeInstanceOf(MigrationError);
    expect(describeStartupError(error)).toMatch(/copia de seguridad/);
    vi.restoreAllMocks();
    const after = inspect(path());
    expect(version(after)).toBe(3);
    expect(columnsOf(after, 'charges')).not.toContain('paid_on');
    expect(columnsOf(after, 'charges')).not.toContain('voided_on');
    expect(columnsOf(after, 'memberships')).not.toContain('closed_on');
    expect(after.prepare(NEW_TABLES_SQL).all()).toEqual([]);
    expect(snapshotVersionThree(after)).toEqual(before);
    expect(copies()).toHaveLength(1);
    expect(version(backup())).toBe(3);
    expect(snapshotVersionThree(backup())).toEqual(before);
  });

  it('con dos membresías iguales en la versión 3, falla con mensaje claro, se deshace y guarda la copia', () => {
    seedVersionThree();
    const seeded = openOnDisk(UP_TO_THREE);
    insertMembership(seeded, 1, 1);
    seeded.close();
    const before = snapshotVersionThree(inspect(path()));
    const error = catchError(() => openOnDisk());
    expect(error).toBeInstanceOf(MigrationError);
    const message = describeStartupError(error);
    expect(message).toMatch(/dos membresías con el mismo plan/);
    expect(message).toMatch(/copia de seguridad/);
    expect(message).not.toMatch(/Ana|Luis|Mensual/);
    const after = inspect(path());
    expect(version(after)).toBe(3);
    expect(after.prepare(NEW_TABLES_SQL).all()).toEqual([]);
    expect(columnsOf(after, 'charges')).not.toContain('paid_on');
    expect(snapshotVersionThree(after)).toEqual(before);
    expect(copies()).toHaveLength(1);
    expect(snapshotVersionThree(backup())).toEqual(before);
  });

  it('con el disco lleno al copiar, no migra y la base sigue en versión 3 sin cambios', () => {
    seedVersionThree();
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
    expect(version(after)).toBe(3);
    expect(after.prepare(NEW_TABLES_SQL).all()).toEqual([]);
    expect(columnsOf(after, 'charges')).not.toContain('paid_on');
  });
});
