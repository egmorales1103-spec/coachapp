import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMissingCharges } from '../src/main/charge-generation/generate';
import { voidChargeHandler, voidPaymentHandler } from '../src/main/charges/handlers';
import { listChargesHandler } from '../src/main/charges/list';
import { changeContactStageHandler } from '../src/main/contacts/handlers';
import { getDashboardHandler } from '../src/main/dashboard/handler';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { openFictitiousDatabase } from '../src/main/dev/fictitious-data';
import type { ChargeFilter } from '../src/shared/charge-list';
import type { Dashboard } from '../src/shared/dashboard';
import type { ContactStage } from '../src/shared/rules/contact';
import { type LockHolder, startLockHolder } from './support/lock-holder';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-07';

let db: AppDatabase;
let folder: string;
let opened: AppDatabase[];
let holder: LockHolder | null;

const track = (database: AppDatabase) => {
  opened.push(database);
  return database;
};

const insertContact = (stage: ContactStage = 'cliente', createdOn = '2026-01-01') =>
  Number(
    db
      .prepare('INSERT INTO contacts (name, stage, created_on) VALUES (?, ?, ?)')
      .run('Persona Inventada', stage, createdOn).lastInsertRowid,
  );

let planCounter = 0;

const insertMembership = (contactId = insertContact()) => {
  planCounter += 1;
  const planId = db
    .prepare(
      "INSERT INTO plans (name, price_cents, currency, created_on) VALUES (?, 1, 'CRC', '2026-01-01')",
    )
    .run(`Plan ${planCounter}`).lastInsertRowid;
  return Number(
    db
      .prepare(
        "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, '2026-01-01', 10, 1, 'CRC', '2026-01-01')",
      )
      .run(contactId, planId).lastInsertRowid,
  );
};

let periodCounter = 0;

const insertCharge = (
  membershipId: number,
  {
    dueOn = '2026-11-10',
    amountCents = 1_000_000,
    paidOn = null as string | null,
    voidedOn = null as string | null,
  } = {},
) => {
  periodCounter += 1;
  return Number(
    db
      .prepare(
        "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on, paid_on, voided_on) VALUES (?, ?, ?, ?, 'CRC', '2026-01-01', ?, ?)",
      )
      .run(membershipId, `${2000 + periodCounter}-01`, dueOn, amountCents, paidOn, voidedOn)
      .lastInsertRowid,
  );
};

const insertFollowUp = (contactId: number, dueOn: string | null, doneOn: string | null = null) =>
  db
    .prepare('INSERT INTO follow_ups (contact_id, due_on, note, done_on) VALUES (?, ?, ?, ?)')
    .run(contactId, dueOn, 'Nota inventada', doneOn);

const dashboardOf = (database: AppDatabase = db, day: string = TODAY): Dashboard => {
  const result = getDashboardHandler(database, () => day);
  if (!result.ok) throw new Error(`el resumen de prueba falló: ${result.errors[0]?.code}`);
  return result.value;
};

const listed = (database: AppDatabase, filter: ChargeFilter, day: string = TODAY) => {
  const result = listChargesHandler(database, { filter }, () => day);
  if (!result.ok) throw new Error(`el listado de prueba falló: ${result.errors[0]?.code}`);
  return result.value;
};

const amount = (count: number, totalCents: number) => ({ count, totalCents, currency: 'CRC' });

const openFictitious = () => {
  const fictitious = track(openFictitiousDatabase(folder, () => TODAY));
  generateMissingCharges(fictitious, () => TODAY);
  return fictitious;
};

const totalChanges = (database: AppDatabase) =>
  database.prepare('SELECT total_changes()').pluck().get();

const expectLoadFailure = (result: ReturnType<typeof getDashboardHandler>) => {
  expect(result).toMatchObject({ ok: false, errors: [{ code: 'dashboard-load-failed' }] });
  expect(result).not.toHaveProperty('value');
  expect(JSON.stringify(result)).not.toMatch(/Inventada|Ficticia|1000000|SQLITE/);
};

beforeEach(() => {
  db = openTestDatabase();
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-resumen-'));
  opened = [];
  holder = null;
  planCounter = 0;
  periodCounter = 0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await holder?.stop();
  for (const database of opened) if (database.open) database.close();
  if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('dashboard:get con el conjunto ficticio', () => {
  it('devuelve los cinco datos calculados a mano', () => {
    expect(dashboardOf(openFictitious())).toEqual({
      today: TODAY,
      month: '2026-12',
      income: amount(1, 2_500_000),
      receivable: amount(21, 58_500_000),
      overdue: amount(19, 52_000_000),
      newLeads: { count: 1 },
      overdueFollowUps: { count: 1 },
      contactCount: 12,
    });
  });

  it('coincide con charges:list en por cobrar, vencido e ingresos del mes', () => {
    const fictitious = openFictitious();
    const dashboard = dashboardOf(fictitious);
    const receivable = listed(fictitious, 'por-cobrar');
    const overdue = listed(fictitious, 'vencido');
    const paidThisMonth = listed(fictitious, 'pagado').charges.filter(({ paid_on }) =>
      paid_on?.startsWith('2026-12'),
    );
    expect(dashboard.receivable).toEqual(amount(receivable.count, receivable.totalCents));
    expect(dashboard.overdue).toEqual(amount(overdue.count, overdue.totalCents));
    expect(dashboard.income).toEqual(
      amount(
        paidThisMonth.length,
        paidThisMonth.reduce((sum, charge) => sum + charge.amount_cents, 0),
      ),
    );
  });

  it('no escribe nada en la base', () => {
    const fictitious = openFictitious();
    const before = totalChanges(fictitious);
    dashboardOf(fictitious);
    expect(totalChanges(fictitious)).toBe(before);
  });
});

describe('dashboard:get, montos', () => {
  it('ingresos cuenta por fecha de pago dentro del mes, no por fecha límite', () => {
    const membership = insertMembership();
    insertCharge(membership, { amountCents: 1, paidOn: '2026-11-30', dueOn: '2026-12-01' });
    insertCharge(membership, { amountCents: 20, paidOn: '2026-12-01', dueOn: '2026-11-01' });
    insertCharge(membership, { amountCents: 300, paidOn: '2026-12-07' });
    insertCharge(membership, { amountCents: 4_000, paidOn: '2025-12-07' });
    expect(dashboardOf().income).toEqual(amount(2, 320));
  });

  it('el cobro que vence hoy está por cobrar y no vencido', () => {
    const membership = insertMembership();
    insertCharge(membership, { amountCents: 5, dueOn: TODAY });
    insertCharge(membership, { amountCents: 70, dueOn: '2026-12-06' });
    const dashboard = dashboardOf();
    expect(dashboard.receivable).toEqual(amount(2, 75));
    expect(dashboard.overdue).toEqual(amount(1, 70));
  });

  it('un pago anulado sale de ingresos y su cobro vuelve a por cobrar', () => {
    const chargeId = insertCharge(insertMembership(), { paidOn: '2026-12-02' });
    expect(dashboardOf().income).toEqual(amount(1, 1_000_000));
    const voided = voidPaymentHandler(db, { chargeId, reason: 'Error' }, () => TODAY);
    expect(voided.ok).toBe(true);
    const dashboard = dashboardOf();
    expect(dashboard.income).toEqual(amount(0, 0));
    expect(dashboard.receivable).toEqual(amount(1, 1_000_000));
    expect(dashboard.overdue).toEqual(amount(1, 1_000_000));
  });

  it('un cobro anulado no cuenta en ninguno de los tres montos', () => {
    const chargeId = insertCharge(insertMembership());
    const voided = voidChargeHandler(db, { chargeId, reason: 'Cortesía' }, () => TODAY);
    expect(voided.ok).toBe(true);
    const dashboard = dashboardOf();
    expect(dashboard.income).toEqual(amount(0, 0));
    expect(dashboard.receivable).toEqual(amount(0, 0));
    expect(dashboard.overdue).toEqual(amount(0, 0));
  });
});

describe('dashboard:get, leads nuevos y seguimientos', () => {
  it('cuenta los creados en el mes de hoy, en cualquier etapa actual', () => {
    insertContact('lead', '2026-12-01');
    insertContact('cliente', '2026-12-07');
    insertContact('perdido', '2026-12-03');
    insertContact('lead', '2026-11-30');
    insertContact('lead', '2025-12-07');
    const dashboard = dashboardOf();
    expect(dashboard.newLeads).toEqual({ count: 3 });
    expect(dashboard.contactCount).toBe(5);
  });

  it('un reingreso de este mes de un contacto viejo no es lead nuevo', () => {
    const id = insertContact('perdido', '2026-11-15');
    const returned = changeContactStageHandler(db, { id, stage: 'contactado' }, () => TODAY);
    expect(returned.ok).toBe(true);
    expect(dashboardOf().newLeads).toEqual({ count: 0 });
  });

  it('el mes sale de hoy: el 31 de enero y el 1 de febrero cuentan distinto', () => {
    insertContact('lead', '2027-01-31');
    const membership = insertMembership();
    insertCharge(membership, { amountCents: 9, paidOn: '2027-01-31' });
    expect(dashboardOf(db, '2027-01-31')).toMatchObject({
      month: '2027-01',
      newLeads: { count: 1 },
      income: amount(1, 9),
    });
    expect(dashboardOf(db, '2027-02-01')).toMatchObject({
      month: '2027-02',
      newLeads: { count: 0 },
      income: amount(0, 0),
    });
  });

  it('con el reloj atrasado, lo fechado después del mes de hoy no cuenta', () => {
    insertContact('lead', '2027-02-01');
    insertCharge(insertMembership(), { amountCents: 9, paidOn: '2027-02-01' });
    expect(dashboardOf(db, '2027-01-31')).toMatchObject({
      month: '2027-01',
      income: amount(0, 0),
      newLeads: { count: 0 },
      contactCount: 2,
    });
  });

  it.each<[string, ContactStage, string | null, string | null, number]>([
    ['de un perdido', 'perdido', '2026-12-01', null, 0],
    ['de un cliente', 'cliente', '2026-12-06', null, 1],
    ['de un ex cliente', 'ex_cliente', '2026-12-06', null, 1],
    ['sin fecha', 'lead', null, null, 0],
    ['con fecha de hoy', 'lead', TODAY, null, 0],
    ['ya hecho', 'lead', '2026-12-01', '2026-12-02', 0],
  ])('seguimiento %s', (_name, stage, dueOn, doneOn, count) => {
    insertFollowUp(insertContact(stage), dueOn, doneOn);
    expect(dashboardOf().overdueFollowUps).toEqual({ count });
  });
});

describe('dashboard:get con datos faltantes o inválidos', () => {
  it('base vacía: todo en cero, sin error', () => {
    expect(dashboardOf()).toEqual({
      today: TODAY,
      month: '2026-12',
      income: amount(0, 0),
      receivable: amount(0, 0),
      overdue: amount(0, 0),
      newLeads: { count: 0 },
      overdueFollowUps: { count: 0 },
      contactCount: 0,
    });
  });

  it.each(['ayer', '2026-02-30', ''])('hoy inválido (%j): today-invalid sin leer nada', (day) => {
    const prepare = vi.spyOn(db, 'prepare');
    const result = getDashboardHandler(db, () => day);
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'today-invalid' }] });
    expect(result).not.toHaveProperty('value');
    expect(prepare).not.toHaveBeenCalled();
  });

  it('un cobro pagado y anulado a la vez: falla sin ningún dato', () => {
    const membership = insertMembership();
    insertCharge(membership);
    const impossible = insertCharge(membership);
    db.pragma('ignore_check_constraints = ON');
    db.prepare(
      "UPDATE charges SET paid_on = '2026-12-01', voided_on = '2026-12-02' WHERE id = ?",
    ).run(impossible);
    db.pragma('ignore_check_constraints = OFF');
    expectLoadFailure(getDashboardHandler(db, () => TODAY));
  });
});

describe('dashboard:get con la base en problemas', () => {
  const filePath = () => join(folder, 'datos.db');

  const openFileDatabase = () => {
    db.close();
    db = openDatabase(filePath());
    insertCharge(insertMembership(insertContact('cliente', '2026-12-01')));
    return db;
  };

  it('si el archivo no se puede leer: dashboard-load-failed sin datos', async () => {
    openFileDatabase().pragma('journal_mode = DELETE');
    holder = startLockHolder(filePath(), 'EXCLUSIVE', 20_000);
    await holder.locked;
    const startedAt = Date.now();
    const result = getDashboardHandler(db, () => TODAY);
    expect(Date.now() - startedAt).toBeLessThan(3_000);
    expectLoadFailure(result);
    await holder.stop();
    expect(dashboardOf().contactCount).toBe(1);
  });

  it('con otro programa escribiendo, muestra lo último guardado, completo', async () => {
    openFileDatabase();
    holder = startLockHolder(filePath(), 'IMMEDIATE', 20_000);
    await holder.locked;
    expect(dashboardOf()).toMatchObject({ contactCount: 1, receivable: amount(1, 1_000_000) });
  });

  it('si otro programa guarda a mitad de la lectura, los cinco datos salen de la misma foto', () => {
    openFileDatabase();
    const other = track(new Database(filePath()));
    const originalPrepare = db.prepare.bind(db);
    let written = false;
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (!written && /follow_ups/.test(sql)) {
        written = true;
        other
          .prepare("INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', ?)")
          .run('Persona Inventada', TODAY);
      }
      return originalPrepare(sql);
    });
    expect(dashboardOf()).toMatchObject({ newLeads: { count: 1 }, contactCount: 1 });
    expect(written).toBe(true);
    expect(dashboardOf()).toMatchObject({ newLeads: { count: 2 }, contactCount: 2 });
  });

  it.each([
    ['los cobros', /FROM charges c/, 'SQLITE_BUSY'],
    ['los seguimientos', /FROM follow_ups/, 'SQLITE_IOERR'],
    ['el conteo de contactos', /^SELECT COUNT\(\*\) FROM contacts$/, 'SQLITE_FULL'],
  ])('falla al leer %s: ningún dato parcial', (_name, query, code) => {
    insertCharge(insertMembership());
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (query.test(sql)) throw new Database.SqliteError('Persona Inventada 1000000', code);
      return originalPrepare(sql);
    });
    expectLoadFailure(getDashboardHandler(db, () => TODAY));
    expect(db.inTransaction).toBe(false);
  });

  it('base cerrada: mensaje del canal', () => {
    db.close();
    expectLoadFailure(getDashboardHandler(db, () => TODAY));
  });
});
