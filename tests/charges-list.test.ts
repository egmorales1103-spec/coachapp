import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listChargesHandler } from '../src/main/charges/list';
import { sumChargeAmounts } from '../src/main/charges/totals';
import type { AppDatabase } from '../src/main/db/open';
import { CHARGE_FILTERS } from '../src/shared/charge-list';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-08';

let db: AppDatabase;

const insertContact = (name: string) =>
  Number(
    db
      .prepare("INSERT INTO contacts (name, stage, created_on) VALUES (?, 'cliente', '2026-01-01')")
      .run(name).lastInsertRowid,
  );

const insertPlan = (name: string) =>
  Number(
    db
      .prepare(
        "INSERT INTO plans (name, price_cents, currency, created_on) VALUES (?, 1, 'CRC', '2026-01-01')",
      )
      .run(name).lastInsertRowid,
  );

const insertMembership = (contactId: number, planId: number, closedOn: string | null) =>
  Number(
    db
      .prepare(
        "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on, closed_on) VALUES (?, ?, '2026-01-01', 10, 1, 'CRC', '2026-01-01', ?)",
      )
      .run(contactId, planId, closedOn).lastInsertRowid,
  );

let periodCounter = 0;

const insertCharge = (
  membershipId: number,
  dueOn: string,
  amountCents: number,
  paidOn: string | null,
  voidedOn: string | null,
) => {
  periodCounter += 1;
  const period = `${2000 + periodCounter}-01`;
  return Number(
    db
      .prepare(
        "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on, paid_on, voided_on) VALUES (?, ?, ?, ?, 'CRC', '2026-01-01', ?, ?)",
      )
      .run(membershipId, period, dueOn, amountCents, paidOn, voidedOn).lastInsertRowid,
  );
};

interface Seeded {
  overdueA: number;
  pendingA: number;
  paidB: number;
  dueTodayB: number;
  voidedC: number;
  paidClosedC: number;
  overdueClosedC: number;
}

const seedLedger = (): Seeded => {
  const membershipA = insertMembership(insertContact('Ana'), insertPlan('Mensual'), null);
  const membershipB = insertMembership(insertContact('Beto'), insertPlan('Doble'), null);
  const membershipC = insertMembership(insertContact('Carla'), insertPlan('Triple'), '2026-11-15');
  return {
    overdueA: insertCharge(membershipA, '2026-11-10', 1_000_000, null, null),
    pendingA: insertCharge(membershipA, '2026-12-10', 1_000_000, null, null),
    paidB: insertCharge(membershipB, '2026-10-05', 2_000_000, '2026-10-06', null),
    dueTodayB: insertCharge(membershipB, '2026-12-08', 2_000_000, null, null),
    voidedC: insertCharge(membershipC, '2026-09-01', 3_500_000, null, '2026-09-02'),
    paidClosedC: insertCharge(membershipC, '2026-11-01', 3_500_000, '2026-11-02', null),
    overdueClosedC: insertCharge(membershipC, '2026-11-20', 3_500_000, null, null),
  };
};

const list = (filter: unknown) => listChargesHandler(db, { filter }, () => TODAY);

const listed = (filter: unknown) => {
  const result = list(filter);
  if (!result.ok) throw new Error(`el listado de prueba falló: ${result.errors[0]?.code}`);
  return result.value;
};

beforeEach(() => {
  db = openTestDatabase();
  periodCounter = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  if (db.open) db.close();
});

describe('charges:list con cobros en los cuatro estados', () => {
  it.each([
    ['por-cobrar', ['overdueA', 'overdueClosedC', 'dueTodayB', 'pendingA'], 7_500_000],
    ['vencido', ['overdueA', 'overdueClosedC'], 4_500_000],
    ['pagado', ['paidClosedC', 'paidB'], 5_500_000],
    ['anulado', ['voidedC'], 3_500_000],
    [
      'todos',
      ['pendingA', 'dueTodayB', 'overdueClosedC', 'overdueA', 'paidClosedC', 'paidB', 'voidedC'],
      16_500_000,
    ],
  ] as const)('filtro %s: orden, cantidad y total calculados a mano', (filter, order, total) => {
    const seeded = seedLedger();
    const result = listed(filter);
    expect(result.charges.map((charge) => charge.id)).toEqual(order.map((key) => seeded[key]));
    expect(result.count).toBe(order.length);
    expect(result.totalCents).toBe(total);
    expect(result.currency).toBe('CRC');
    expect(result.today).toBe(TODAY);
  });

  it('el total es la suma de las filas devueltas en todos los filtros', () => {
    seedLedger();
    for (const filter of CHARGE_FILTERS) {
      const result = listed(filter);
      const rowsSum = result.charges.reduce((sum, charge) => sum + charge.amount_cents, 0);
      expect(result.totalCents).toBe(rowsSum);
      expect(result.count).toBe(result.charges.length);
    }
  });

  it('cada cobro trae contacto, plan, estado y marca de membresía cerrada', () => {
    const seeded = seedLedger();
    const byId = new Map(listed('todos').charges.map((charge) => [charge.id, charge]));
    expect(byId.get(seeded.overdueA)).toMatchObject({
      contact_name: 'Ana',
      plan_name: 'Mensual',
      status: 'vencido',
      membership_closed_on: null,
    });
    expect(byId.get(seeded.dueTodayB)?.status).toBe('pendiente');
    expect(byId.get(seeded.paidB)?.status).toBe('pagado');
    expect(byId.get(seeded.voidedC)?.status).toBe('anulado');
    expect(byId.get(seeded.overdueClosedC)).toMatchObject({
      contact_name: 'Carla',
      status: 'vencido',
      membership_closed_on: '2026-11-15',
    });
    expect(byId.get(seeded.overdueA)?.contact_id).toBeTypeOf('number');
  });

  it('con otro día el mismo cobro cambia de pendiente a vencido', () => {
    const seeded = seedLedger();
    const result = listChargesHandler(db, { filter: 'vencido' }, () => '2026-12-09');
    expect(result.ok && result.value.charges.map((charge) => charge.id)).toEqual([
      seeded.overdueA,
      seeded.overdueClosedC,
      seeded.dueTodayB,
    ]);
  });

  it('sin cobros devuelve lista vacía, cero y moneda, no un error', () => {
    expect(listed('por-cobrar')).toEqual({
      today: TODAY,
      charges: [],
      count: 0,
      totalCents: 0,
      currency: 'CRC',
    });
  });

  it('no modifica la base', () => {
    seedLedger();
    const before = db.prepare('SELECT * FROM charges ORDER BY id').all();
    for (const filter of CHARGE_FILTERS) list(filter);
    expect(db.prepare('SELECT * FROM charges ORDER BY id').all()).toEqual(before);
  });
});

describe('charges:list y el recordatorio', () => {
  const setPhone = (name: string, phone: string | null) =>
    db.prepare('UPDATE contacts SET phone = ? WHERE name = ?').run(phone, name);

  it('dice por qué no se puede recordar cada fila, sin entregar el teléfono', () => {
    const seeded = seedLedger();
    setPhone('Ana', '+50610000001');
    setPhone('Carla', '123');
    const result = listed('todos');
    const blockedById = new Map(
      result.charges.map((charge) => [charge.id, charge.reminder_blocked_by]),
    );
    expect(blockedById).toEqual(
      new Map([
        [seeded.overdueA, null],
        [seeded.pendingA, null],
        [seeded.dueTodayB, 'phone-missing'],
        [seeded.overdueClosedC, 'phone-invalid'],
        [seeded.paidB, 'charge-not-remindable'],
        [seeded.paidClosedC, 'charge-not-remindable'],
        [seeded.voidedC, 'charge-not-remindable'],
      ]),
    );
    for (const charge of result.charges) {
      expect(Object.keys(charge)).not.toContain('contact_phone');
    }
    expect(JSON.stringify(result)).not.toMatch(/10000001|"123"/);
    expect(result.count).toBe(7);
    expect(result.totalCents).toBe(16_500_000);
  });
});

describe('charges:list con datos inválidos', () => {
  it.each([
    ['desconocido', { filter: 'otro' }, 'filter-invalid'],
    ['de otro tipo', { filter: 7 }, 'filter-invalid'],
    ['objeto', { filter: { toString: () => 'todos' } }, 'filter-invalid'],
    ['con otra capitalización', { filter: 'TODOS' }, 'filter-invalid'],
    ['faltante', {}, 'filter-missing'],
    ['nulo', { filter: null }, 'filter-missing'],
    ['entrada nula', null, 'filter-missing'],
    ['entrada de texto', 'todos', 'filter-missing'],
    ['heredado del prototipo', Object.create({ filter: 'todos' }), 'filter-missing'],
  ])('filtro %s: error claro sin consultar', (_name, input, code) => {
    const prepare = vi.spyOn(db, 'prepare');
    const result = listChargesHandler(db, input, () => TODAY);
    expect(result).toMatchObject({ ok: false, errors: [{ code }] });
    expect(prepare).not.toHaveBeenCalled();
  });

  it('reloj ilegible: error claro', () => {
    const result = listChargesHandler(db, { filter: 'todos' }, () => 'ayer');
    expect(result).toMatchObject({
      ok: false,
      errors: [{ code: 'today-invalid' }],
    });
  });
});

describe('charges:list con un cobro pagado y anulado a la vez', () => {
  it.each(CHARGE_FILTERS)('filtro %s: falla sin total parcial', (filter) => {
    const seeded = seedLedger();
    db.pragma('ignore_check_constraints = ON');
    db.prepare(
      "UPDATE charges SET paid_on = '2026-10-06', voided_on = '2026-10-07' WHERE id = ?",
    ).run(seeded.pendingA);
    db.pragma('ignore_check_constraints = OFF');
    const result = list(filter);
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'charges-load-failed' }] });
    expect(result).not.toHaveProperty('value');
  });
});

describe('charges:list con la base caída', () => {
  it.each([
    ['archivo bloqueado', 'SQLITE_BUSY'],
    ['disco con error', 'SQLITE_IOERR'],
  ])('%s: mensaje del canal sin datos personales', (_name, code) => {
    seedLedger();
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/FROM charges c/.test(sql)) throw new Database.SqliteError('Ana 3500000', code);
      return originalPrepare(sql);
    });
    const result = list('por-cobrar');
    expect(result).toMatchObject({
      ok: false,
      errors: [{ code: 'charges-load-failed' }],
    });
    expect(JSON.stringify(result)).not.toMatch(/Ana|3500000|SQLITE/);
  });

  it('base cerrada: mensaje del canal', () => {
    db.close();
    expect(list('todos')).toMatchObject({
      ok: false,
      errors: [{ code: 'charges-load-failed' }],
    });
  });
});

describe('sumChargeAmounts', () => {
  it('suma céntimos enteros', () => {
    const charges = [
      { amount_cents: 2_500_000, currency: 'CRC' as const },
      { amount_cents: 1, currency: 'CRC' as const },
    ];
    expect(sumChargeAmounts(charges, 'CRC')).toEqual({
      totalCents: 2_500_001,
      currency: 'CRC',
    });
  });

  it('sin cobros devuelve cero con la moneda indicada', () => {
    expect(sumChargeAmounts([], 'CRC')).toEqual({
      totalCents: 0,
      currency: 'CRC',
    });
  });

  it('rechaza un total que no es entero seguro', () => {
    const charges = [
      { amount_cents: Number.MAX_SAFE_INTEGER, currency: 'CRC' as const },
      { amount_cents: 1, currency: 'CRC' as const },
    ];
    expect(() => sumChargeAmounts(charges, 'CRC')).toThrow();
  });

  it('rechaza mezclar monedas', () => {
    const charges = [
      { amount_cents: 1, currency: 'CRC' as const },
      { amount_cents: 1, currency: 'USD' as never },
    ];
    expect(() => sumChargeAmounts(charges, 'CRC')).toThrow();
  });
});
