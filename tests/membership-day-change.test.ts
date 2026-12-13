import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMissingCharges } from '../src/main/charge-generation/generate';
import { payChargeHandler, voidChargeHandler } from '../src/main/charges/handlers';
import { createContactHandler } from '../src/main/contacts/handlers';
import type { AppDatabase } from '../src/main/db/open';
import {
  previewDayChangeHandler,
  updateMembershipDayHandler,
} from '../src/main/memberships/day-change';
import { listMembershipsForContactHandler } from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import type { Result } from '../src/shared/result';
import type { IsoDate, Period } from '../src/shared/rules';
import {
  CLOCK_BEHIND_WARNING,
  dueDateOf,
  nextDueDate,
  nextPeriod,
  validateMembership,
} from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-08';
const PRICE = 2_500_000;

let opened: AppDatabase[];

const open = (): AppDatabase => {
  const db = openTestDatabase();
  opened.push(db);
  return db;
};

const codesOf = (result: Result<unknown>) =>
  result.ok ? [] : result.errors.map((error) => error.code);

const must = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`falló la preparación: ${codesOf(result).join()}`);
  return result.value;
};

interface Seeded {
  contactId: number;
  membershipId: number;
}

const seedMembership = (
  db: AppDatabase,
  startOn: string,
  day: number,
  chargedPeriods: string[],
): Seeded => {
  const contact = must(createContactHandler(db, { name: 'Persona' }, () => '2026-08-01'));
  const plan = must(
    createPlanHandler(db, { name: 'Mensual', amountCents: PRICE, currency: 'CRC' }, () => TODAY),
  );
  const membershipId = db
    .prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, ?, ?, ?, 'CRC', ?) RETURNING id",
    )
    .pluck()
    .get(contact.id, plan.id, startOn, day, PRICE, TODAY) as number;
  for (const period of chargedPeriods) {
    const dueOn = period === startOn.slice(0, 7) ? startOn : dueDateOf(period as Period, day);
    db.prepare(
      "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on) VALUES (?, ?, ?, ?, 'CRC', ?)",
    ).run(membershipId, period, dueOn, PRICE, TODAY);
  }
  return { contactId: contact.id, membershipId };
};

const SEPTEMBER_TO_DECEMBER = ['2026-09', '2026-10', '2026-11', '2026-12'];
const SEPTEMBER_TO_NOVEMBER = ['2026-09', '2026-10', '2026-11'];

const preview = (db: AppDatabase, input: object, today = TODAY) =>
  previewDayChangeHandler(db, input, () => today);

const update = (db: AppDatabase, input: object, today = TODAY) =>
  updateMembershipDayHandler(db, input, () => today);

const snapshot = (db: AppDatabase) => ({
  memberships: db.prepare('SELECT * FROM memberships ORDER BY id').all(),
  charges: db.prepare('SELECT * FROM charges ORDER BY id').all(),
  events: db.prepare('SELECT * FROM charge_events ORDER BY id').all(),
  state: db.prepare('SELECT * FROM app_state').all(),
});

const dayOf = (db: AppDatabase, membershipId: number) =>
  db.prepare('SELECT day_of_month FROM memberships WHERE id = ?').pluck().get(membershipId);

const failStatementsWith = (db: AppDatabase, pattern: RegExp, code: string) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (pattern.test(sql)) throw new Database.SqliteError('fallo simulado', code);
    return originalPrepare(sql);
  });
};

beforeEach(() => {
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) db.close();
});

describe('nextDueDate', () => {
  const periodsFrom = (start: Period, until: Period): Period[] => {
    const periods: Period[] = [];
    for (let period = start; period < until; period = nextPeriod(period)) periods.push(period);
    return periods;
  };

  const monthsByLength: [string, Period][] = [
    ['31 días', '2027-01' as Period],
    ['28 días', '2027-02' as Period],
    ['29 días', '2028-02' as Period],
    ['30 días', '2027-04' as Period],
  ];

  const lastDayOf: Record<string, number> = {
    '31 días': 31,
    '28 días': 28,
    '29 días': 29,
    '30 días': 30,
  };

  describe.each([1, 15, 28, 29, 30, 31])('día %i', (day) => {
    it.each(monthsByLength)('en un mes de %s vence el día pedido o el último', (label, target) => {
      const terms = validateMembership({
        startDate: '2026-01-01',
        dayOfMonth: day,
        amountCents: PRICE,
        currency: 'CRC',
      });
      if (!terms.ok) throw new Error('términos inválidos');
      const expectedDay = Math.min(day, lastDayOf[label] as number);
      const next = nextDueDate(
        terms.value,
        periodsFrom('2026-01' as Period, target),
        '2026-01-01' as IsoDate,
      );
      expect(next).toBe(`${target}-${String(expectedDay).padStart(2, '0')}`);
    });
  });

  it('con inicio futuro, el primer mes vence el día de inicio', () => {
    const terms = validateMembership({
      startDate: '2027-02-10',
      dayOfMonth: 25,
      amountCents: PRICE,
      currency: 'CRC',
    });
    if (!terms.ok) throw new Error('términos inválidos');
    expect(nextDueDate(terms.value, [], TODAY as IsoDate)).toBe('2027-02-10');
    expect(nextDueDate(terms.value, ['2027-02' as Period], TODAY as IsoDate)).toBe('2027-03-25');
  });
});

describe('cambio de día', () => {
  it('no cambia los cobros existentes y el cobro siguiente usa el día nuevo', () => {
    const db = open();
    const { contactId, membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_DECEMBER);
    const chargeIds = db.prepare('SELECT id FROM charges ORDER BY id').pluck().all() as number[];
    must(payChargeHandler(db, { chargeId: chargeIds[0], paidOn: TODAY }, () => TODAY));
    must(voidChargeHandler(db, { chargeId: chargeIds[1], reason: 'Error de carga' }, () => TODAY));
    const chargesBefore = snapshot(db).charges;

    const previewed = must(preview(db, { membershipId, dayOfMonth: 5 }));
    expect(previewed).toMatchObject({
      currentDay: 15,
      newDay: 5,
      nextDueDate: '2027-01-05',
      createdCharges: [],
      chargeCount: 0,
      warning: null,
    });
    const changed = must(
      update(db, {
        membershipId,
        dayOfMonth: 5,
        expectedChargeCount: previewed.chargeCount,
      }),
    );
    expect(changed.membership.day_of_month).toBe(5);
    expect(changed.generatedCharges).toEqual([]);
    expect(snapshot(db).charges).toEqual(chargesBefore);
    const listed = must(listMembershipsForContactHandler(db, { contactId }, () => TODAY));
    expect(listed.memberships[0]?.day_of_month).toBe(5);

    generateMissingCharges(db, () => '2026-12-29');
    generateMissingCharges(db, () => '2026-12-30');
    const january = db
      .prepare("SELECT due_on FROM charges WHERE membership_id = ? AND period = '2027-01'")
      .all(membershipId);
    expect(january).toEqual([{ due_on: '2027-01-05' }]);
  });

  it('crea en el momento el cobro de este mes si su fecha nueva ya pasó, vencido', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const previewed = must(preview(db, { membershipId, dayOfMonth: 5 }));
    expect(previewed.createdCharges.map((charge) => charge.dueDate)).toEqual(['2026-12-05']);
    expect(previewed.nextDueDate).toBe('2027-01-05');
    const changed = must(update(db, { membershipId, dayOfMonth: 5, expectedChargeCount: 1 }));
    expect(changed.generatedCharges.map((charge) => [charge.period, charge.due_on])).toEqual([
      ['2026-12', '2026-12-05'],
    ]);
    expect(changed.generatedCharges[0]?.created_on).toBe(TODAY);
  });

  it('crea en el momento el cobro que entra en la ventana de 7 días', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 25, SEPTEMBER_TO_NOVEMBER);
    expect(must(preview(db, { membershipId, dayOfMonth: 25 })).chargeCount).toBe(0);
    const previewed = must(preview(db, { membershipId, dayOfMonth: 14 }));
    expect(previewed.chargeCount).toBe(1);
    const changed = must(update(db, { membershipId, dayOfMonth: 14, expectedChargeCount: 1 }));
    expect(changed.generatedCharges[0]?.due_on).toBe('2026-12-14');
  });

  it('con inicio futuro, el primer mes sigue venciendo el día de inicio', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2027-02-10', 10, []);
    const previewed = must(preview(db, { membershipId, dayOfMonth: 25 }));
    expect(previewed.nextDueDate).toBe('2027-02-10');
    must(update(db, { membershipId, dayOfMonth: 25, expectedChargeCount: 0 }));
    generateMissingCharges(db, () => '2027-02-04');
    generateMissingCharges(db, () => '2027-03-20');
    const dues = db
      .prepare('SELECT period, due_on FROM charges WHERE membership_id = ? ORDER BY period')
      .all(membershipId);
    expect(dues).toEqual([
      { period: '2027-02', due_on: '2027-02-10' },
      { period: '2027-03', due_on: '2027-03-25' },
    ]);
  });

  it('un día anterior al de inicio no agrega un cobro extra en el mes de inicio', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-12-20', 20, []);
    const today = '2026-12-14';
    const previewed = must(preview(db, { membershipId, dayOfMonth: 5 }, today));
    expect(previewed.createdCharges.map((charge) => charge.dueDate)).toEqual(['2026-12-20']);
    must(update(db, { membershipId, dayOfMonth: 5, expectedChargeCount: 1 }, today));
    must(update(db, { membershipId, dayOfMonth: 7, expectedChargeCount: 0 }, today));
    const dues = db.prepare('SELECT period, due_on FROM charges ORDER BY id').all();
    expect(dues).toEqual([{ period: '2026-12', due_on: '2026-12-20' }]);
  });

  it('el mismo día es un éxito que no escribe (doble clic)', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    const result = must(update(db, { membershipId, dayOfMonth: 15, expectedChargeCount: 99 }));
    expect(result.generatedCharges).toEqual([]);
    expect(result.membership.day_of_month).toBe(15);
    expect(must(preview(db, { membershipId, dayOfMonth: 15 })).chargeCount).toBe(0);
    expect(snapshot(db)).toEqual(before);
  });

  it('repetir el cambio ya confirmado no crea nada más', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    must(update(db, { membershipId, dayOfMonth: 14, expectedChargeCount: 1 }));
    const afterFirst = snapshot(db);
    const second = must(update(db, { membershipId, dayOfMonth: 14, expectedChargeCount: 1 }));
    expect(second.generatedCharges).toEqual([]);
    expect(snapshot(db)).toEqual(afterFirst);
  });

  it('con el reloj atrasado guarda el día, no genera y avisa', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    db.prepare("UPDATE app_state SET last_seen_on = '2026-12-10' WHERE id = 1").run();
    const previewed = must(preview(db, { membershipId, dayOfMonth: 14 }));
    expect(previewed.chargeCount).toBe(0);
    expect(previewed.warning).toBe(CLOCK_BEHIND_WARNING);
    const changed = must(update(db, { membershipId, dayOfMonth: 14, expectedChargeCount: 0 }));
    expect(changed.warning).toBe(CLOCK_BEHIND_WARNING);
    expect(changed.generatedCharges).toEqual([]);
    expect(dayOf(db, membershipId)).toBe(14);
    expect(db.prepare('SELECT COUNT(*) FROM charges').pluck().get()).toBe(3);
  });
});

describe('datos inválidos o faltantes', () => {
  it.each<[string, unknown]>([
    ['faltante', undefined],
    ['cero', 0],
    ['32', 32],
    ['decimal', 5.5],
    ['texto', '5'],
    ['negativo', -3],
    ['no numérico', Number.NaN],
    ['nulo', null],
  ])('rechaza un día %s sin guardar nada', (_label, dayOfMonth) => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    const input = { membershipId, dayOfMonth, expectedChargeCount: 0 };
    expect(codesOf(update(db, input))).toEqual(['day-invalid']);
    expect(codesOf(preview(db, input))).toEqual(['day-invalid']);
    expect(snapshot(db)).toEqual(before);
  });

  it.each<[string, unknown]>([
    ['faltante', undefined],
    ['cero', 0],
    ['negativo', -1],
    ['decimal', 1.5],
    ['texto', '1'],
  ])('rechaza un identificador %s', (_label, membershipId) => {
    const db = open();
    seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const input = { membershipId, dayOfMonth: 5, expectedChargeCount: 0 };
    expect(codesOf(update(db, input))).toEqual(['membership-id-invalid']);
  });

  it('rechaza una membresía inexistente', () => {
    const db = open();
    const input = { membershipId: 999, dayOfMonth: 5, expectedChargeCount: 0 };
    expect(codesOf(update(db, input))).toEqual(['membership-not-found']);
    expect(codesOf(preview(db, input))).toEqual(['membership-not-found']);
  });

  it('rechaza una membresía cerrada sin escribir', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    db.prepare("UPDATE memberships SET closed_on = '2026-12-01' WHERE id = ?").run(membershipId);
    const before = snapshot(db);
    const input = { membershipId, dayOfMonth: 5, expectedChargeCount: 0 };
    expect(codesOf(update(db, input))).toEqual(['membership-closed']);
    expect(codesOf(preview(db, input))).toEqual(['membership-closed']);
    expect(snapshot(db)).toEqual(before);
  });

  it.each<[string, unknown]>([
    ['faltante', undefined],
    ['negativa', -1],
    ['decimal', 0.5],
    ['texto', '1'],
  ])('exige la cantidad esperada: %s', (_label, expectedChargeCount) => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    const result = update(db, {
      membershipId,
      dayOfMonth: 14,
      expectedChargeCount,
    });
    expect(codesOf(result)).toEqual(['expected-charge-count-invalid']);
    expect(snapshot(db)).toEqual(before);
  });

  it('rechaza una cantidad esperada distinta sin guardar el día', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    const result = update(db, {
      membershipId,
      dayOfMonth: 14,
      expectedChargeCount: 0,
    });
    expect(codesOf(result)).toEqual(['charge-count-changed']);
    expect(snapshot(db)).toEqual(before);
    expect(dayOf(db, membershipId)).toBe(15);
  });

  it('rechaza una fecha de la computadora inválida', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const input = { membershipId, dayOfMonth: 14, expectedChargeCount: 1 };
    expect(codesOf(update(db, input, 'ayer'))).toEqual(['today-invalid']);
    expect(codesOf(preview(db, input, 'ayer'))).toEqual(['today-invalid']);
  });

  it('la vista previa no escribe nada', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    must(preview(db, { membershipId, dayOfMonth: 14 }));
    expect(snapshot(db)).toEqual(before);
  });
});

describe('falla del almacenamiento', () => {
  it('si falla al insertar un cobro tras el UPDATE, se deshace también el día', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    failStatementsWith(db, /INSERT INTO charges/, 'SQLITE_FULL');
    const result = update(db, {
      membershipId,
      dayOfMonth: 14,
      expectedChargeCount: 1,
    });
    expect(codesOf(result)).toEqual(['day-change-failed']);
    expect(JSON.stringify(result)).not.toMatch(/SQLITE|fallo simulado|INSERT/);
    vi.restoreAllMocks();
    expect(snapshot(db)).toEqual(before);
    expect(dayOf(db, membershipId)).toBe(15);
  });

  it('si el archivo está bloqueado al actualizar el día, no cambia nada', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    const before = snapshot(db);
    failStatementsWith(db, /UPDATE memberships/, 'SQLITE_BUSY');
    const result = update(db, {
      membershipId,
      dayOfMonth: 14,
      expectedChargeCount: 1,
    });
    expect(codesOf(result)).toEqual(['day-change-failed']);
    vi.restoreAllMocks();
    expect(snapshot(db)).toEqual(before);
  });

  it('si falla al leer para la vista previa, devuelve un error sin detalles', () => {
    const db = open();
    const { membershipId } = seedMembership(db, '2026-09-15', 15, SEPTEMBER_TO_NOVEMBER);
    failStatementsWith(db, /FROM memberships/, 'SQLITE_IOERR');
    const result = preview(db, { membershipId, dayOfMonth: 14 });
    expect(codesOf(result)).toEqual(['day-change-preview-failed']);
  });
});
