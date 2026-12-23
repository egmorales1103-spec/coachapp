import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { convertToClientHandler, previewConversionHandler } from '../src/main/memberships/handlers';
import {
  createPlanHandler,
  deactivatePlanHandler,
  updatePlanHandler,
} from '../src/main/plans/handlers';
import type { ContactStage } from '../src/shared/contact';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-04';
const today = () => TODAY;
const MONTHLY_PRICE = 2_500_000;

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

const codesOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

const messageOf = (result: { ok: boolean; errors?: { message: string }[] }) =>
  result.ok ? '' : (result.errors?.[0]?.message ?? '');

const seedContact = (db: AppDatabase, stage: ContactStage = 'lead', name = 'Ana Pérez') => {
  const result = createContactHandler(db, { name }, () => '2026-11-01');
  if (!result.ok) throw new Error('no se creó el contacto de prueba');
  db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, result.value.id);
  return result.value.id;
};

const seedPlan = (db: AppDatabase, name = 'Mensual', amountCents = MONTHLY_PRICE) => {
  const result = createPlanHandler(db, { name, amountCents, currency: 'CRC' }, () => '2026-10-01');
  if (!result.ok) throw new Error('no se creó el plan de prueba');
  return result.value.id;
};

const seed = (db: AppDatabase, stage: ContactStage = 'lead') => ({
  contactId: seedContact(db, stage),
  planId: seedPlan(db),
});

const preview = (db: AppDatabase, input: unknown) => previewConversionHandler(db, input, today);

const convert = (db: AppDatabase, input: unknown) => convertToClientHandler(db, input, today);

const previewCount = (db: AppDatabase, input: object) => {
  const result = preview(db, input);
  if (!result.ok) throw new Error(`la vista previa falló: ${codeOf(result)}`);
  return result.value.chargeCount;
};

const convertWithPreview = (db: AppDatabase, input: object) =>
  convert(db, { ...input, expectedChargeCount: previewCount(db, input) });

const snapshot = (db: Database.Database) => ({
  contacts: db.prepare('SELECT id, stage FROM contacts ORDER BY id').all(),
  memberships: db.prepare('SELECT * FROM memberships ORDER BY id').all(),
  charges: db.prepare('SELECT * FROM charges ORDER BY id').all(),
  history: db.prepare('SELECT * FROM contact_stage_changes ORDER BY id').all(),
});

const chargeRows = (db: Database.Database) =>
  db.prepare('SELECT period, due_on, amount_cents, currency FROM charges ORDER BY period').all();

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
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-memberships-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('memberships:convert, caso normal', () => {
  it.each<ContactStage>(['lead', 'contactado', 'negociando'])(
    'desde %s con «Mensual» e inicio hoy deja cliente, membresía, un cobro e historial',
    (stage) => {
      const db = open();
      const { contactId, planId } = seed(db, stage);
      const result = convertWithPreview(db, { contactId, planId, startOn: TODAY });
      expect(result).toEqual({
        ok: true,
        value: {
          contact: expect.objectContaining({ id: contactId, stage: 'cliente' }),
          membership: {
            id: 1,
            contact_id: contactId,
            plan_id: planId,
            start_on: TODAY,
            day_of_month: 4,
            price_cents: MONTHLY_PRICE,
            currency: 'CRC',
            created_on: TODAY,
            closed_on: null,
          },
          charges: [
            {
              id: 1,
              membership_id: 1,
              period: '2026-12',
              due_on: TODAY,
              amount_cents: MONTHLY_PRICE,
              currency: 'CRC',
              created_on: TODAY,
              paid_on: null,
              voided_on: null,
            },
          ],
        },
      });
      expect(snapshot(db).contacts).toEqual([{ id: contactId, stage: 'cliente' }]);
      expect(snapshot(db).history).toEqual([
        { id: 1, contact_id: contactId, from_stage: stage, to_stage: 'cliente', changed_on: TODAY },
      ]);
    },
  );

  it('inicio 2026-09-15 crea 3 cobros que vencen el 15 y la vista previa decía 3', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const input = { contactId, planId, startOn: '2026-09-15' };
    expect(previewCount(db, input)).toBe(3);
    expect(convert(db, { ...input, expectedChargeCount: 3 }).ok).toBe(true);
    expect(chargeRows(db)).toEqual([
      { period: '2026-09', due_on: '2026-09-15', amount_cents: MONTHLY_PRICE, currency: 'CRC' },
      { period: '2026-10', due_on: '2026-10-15', amount_cents: MONTHLY_PRICE, currency: 'CRC' },
      { period: '2026-11', due_on: '2026-11-15', amount_cents: MONTHLY_PRICE, currency: 'CRC' },
    ]);
  });

  it('inicio 2026-12-20 crea la membresía con 0 cobros', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const input = { contactId, planId, startOn: '2026-12-20' };
    expect(preview(db, input)).toEqual({
      ok: true,
      value: {
        price: { amountCents: MONTHLY_PRICE, currency: 'CRC' },
        charges: [],
        chargeCount: 0,
      },
    });
    expect(convert(db, { ...input, expectedChargeCount: 0 })).toMatchObject({
      ok: true,
      value: { contact: { stage: 'cliente' }, membership: { day_of_month: 20 }, charges: [] },
    });
    expect(snapshot(db).memberships).toHaveLength(1);
    expect(chargeRows(db)).toEqual([]);
  });

  it('inicio 2026-10-31 crea 2026-10 (31-oct) y 2026-11 (30-nov)', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    expect(convertWithPreview(db, { contactId, planId, startOn: '2026-10-31' }).ok).toBe(true);
    expect(chargeRows(db)).toEqual([
      { period: '2026-10', due_on: '2026-10-31', amount_cents: MONTHLY_PRICE, currency: 'CRC' },
      { period: '2026-11', due_on: '2026-11-30', amount_cents: MONTHLY_PRICE, currency: 'CRC' },
    ]);
    expect(snapshot(db).memberships).toMatchObject([{ day_of_month: 31 }]);
  });

  describe('tabla de fechas de inicio con hoy = 2026-12-04 (se genera 7 días antes de vencer)', () => {
    it.each([
      ['2026-12-04', 'hoy: vence hoy', ['2026-12-04']],
      ['2026-12-01', 'hace 3 días', ['2026-12-01']],
      ['2026-09-15', 'pasada', ['2026-09-15', '2026-10-15', '2026-11-15']],
      ['2026-12-10', 'futura, se genera desde el 3-dic', ['2026-12-10']],
      ['2026-12-11', 'futura, se genera justo hoy', ['2026-12-11']],
      ['2026-12-12', 'futura, se genera mañana', []],
      ['2026-12-20', 'futura, se genera el 13-dic', []],
      ['2027-03-01', 'futura lejana', []],
      ['2026-11-04', 'el segundo cobro vence hoy', ['2026-11-04', '2026-12-04']],
      ['2026-11-11', 'el segundo se genera justo hoy', ['2026-11-11', '2026-12-11']],
      ['2026-11-12', 'el segundo se genera mañana', ['2026-11-12']],
      ['2026-10-31', 'día 31', ['2026-10-31', '2026-11-30']],
      ['2026-11-30', 'día 30', ['2026-11-30']],
      ['2026-10-30', 'día 30 con dos meses', ['2026-10-30', '2026-11-30']],
      ['2026-11-29', 'día 29', ['2026-11-29']],
      [
        '2026-01-31',
        'día 31 pasando por febrero',
        [
          '2026-01-31',
          '2026-02-28',
          '2026-03-31',
          '2026-04-30',
          '2026-05-31',
          '2026-06-30',
          '2026-07-31',
          '2026-08-31',
          '2026-09-30',
          '2026-10-31',
          '2026-11-30',
        ],
      ],
      [
        '2026-01-29',
        'día 29 pasando por febrero de 28',
        [
          '2026-01-29',
          '2026-02-28',
          '2026-03-29',
          '2026-04-29',
          '2026-05-29',
          '2026-06-29',
          '2026-07-29',
          '2026-08-29',
          '2026-09-29',
          '2026-10-29',
          '2026-11-29',
        ],
      ],
      [
        '2026-02-28',
        'inicio el último día de febrero',
        [
          '2026-02-28',
          '2026-03-28',
          '2026-04-28',
          '2026-05-28',
          '2026-06-28',
          '2026-07-28',
          '2026-08-28',
          '2026-09-28',
          '2026-10-28',
          '2026-11-28',
        ],
      ],
    ])('inicio %s (%s)', (startOn, _label, dueDates) => {
      const db = open();
      const { contactId, planId } = seed(db);
      const input = { contactId, planId, startOn };
      expect(previewCount(db, input)).toBe(dueDates.length);
      expect(convert(db, { ...input, expectedChargeCount: dueDates.length }).ok).toBe(true);
      expect(chargeRows(db).map((row) => (row as { due_on: string }).due_on)).toEqual(dueDates);
    });

    it('inicio 2024-02-29 (bisiesto) crea 34 cobros y febrero de 2025 vence el 28', () => {
      const db = open();
      const { contactId, planId } = seed(db);
      const input = { contactId, planId, startOn: '2024-02-29' };
      expect(previewCount(db, input)).toBe(34);
      expect(convert(db, { ...input, expectedChargeCount: 34 }).ok).toBe(true);
      const dueDates = chargeRows(db).map((row) => (row as { due_on: string }).due_on);
      expect(dueDates).toHaveLength(34);
      expect(dueDates[0]).toBe('2024-02-29');
      expect(dueDates).toContain('2025-02-28');
      expect(dueDates.at(-1)).toBe('2026-11-29');
    });
  });

  it('cambiar después el precio del plan no cambia la membresía ni sus cobros (D7)', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    convertWithPreview(db, { contactId, planId, startOn: '2026-09-15' });
    expect(
      updatePlanHandler(db, {
        id: planId,
        name: 'Mensual',
        amountCents: 9_000_000,
        currency: 'CRC',
      }).ok,
    ).toBe(true);
    expect(db.prepare('SELECT price_cents FROM memberships').pluck().all()).toEqual([
      MONTHLY_PRICE,
    ]);
    expect(db.prepare('SELECT DISTINCT amount_cents FROM charges').pluck().all()).toEqual([
      MONTHLY_PRICE,
    ]);
  });

  it('un precio o día colado en la entrada se ignora: manda el plan y la fecha de inicio', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const result = convert(db, {
      contactId,
      planId,
      startOn: TODAY,
      expectedChargeCount: 1,
      amountCents: 1,
      priceCents: 1,
      currency: 'USD',
      dayOfMonth: 20,
    });
    expect(result).toMatchObject({
      ok: true,
      value: {
        membership: { price_cents: MONTHLY_PRICE, currency: 'CRC', day_of_month: 4 },
        charges: [{ amount_cents: MONTHLY_PRICE, currency: 'CRC' }],
      },
    });
  });

  it('la vista previa devuelve precio y cobros y no escribe nada', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const before = snapshot(db);
    expect(preview(db, { contactId, planId, startOn: '2026-10-31' })).toEqual({
      ok: true,
      value: {
        price: { amountCents: MONTHLY_PRICE, currency: 'CRC' },
        charges: [
          {
            period: '2026-10',
            dueDate: '2026-10-31',
            amount: { amountCents: MONTHLY_PRICE, currency: 'CRC' },
          },
          {
            period: '2026-11',
            dueDate: '2026-11-30',
            amount: { amountCents: MONTHLY_PRICE, currency: 'CRC' },
          },
        ],
        chargeCount: 2,
      },
    });
    expect(snapshot(db)).toEqual(before);
  });

  it('la vista previa funciona con la base de solo lectura', () => {
    const writable = openOnDisk();
    const { contactId, planId } = seed(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(
      previewConversionHandler(readOnly, { contactId, planId, startOn: TODAY }, today),
    ).toMatchObject({ ok: true, value: { chargeCount: 1 } });
  });
});

describe('dato inválido o faltante', () => {
  const invalidInputs: [string, (ids: { contactId: number; planId: number }) => unknown, string][] =
    [
      ['sin plan', ({ contactId }) => ({ contactId, startOn: TODAY }), 'plan-required'],
      [
        'plan null',
        ({ contactId }) => ({ contactId, planId: null, startOn: TODAY }),
        'plan-required',
      ],
      ['sin fecha de inicio', (ids) => ({ ...ids }), 'start-date-required'],
      ['fecha vacía', (ids) => ({ ...ids, startOn: '' }), 'start-date-required'],
      [
        'planId 0',
        ({ contactId }) => ({ contactId, planId: 0, startOn: TODAY }),
        'plan-id-invalid',
      ],
      [
        'planId -1',
        ({ contactId }) => ({ contactId, planId: -1, startOn: TODAY }),
        'plan-id-invalid',
      ],
      [
        'planId 1.5',
        ({ contactId }) => ({ contactId, planId: 1.5, startOn: TODAY }),
        'plan-id-invalid',
      ],
      [
        'planId texto',
        ({ contactId }) => ({ contactId, planId: '1', startOn: TODAY }),
        'plan-id-invalid',
      ],
      ['sin contacto', ({ planId }) => ({ planId, startOn: TODAY }), 'contact-id-invalid'],
      [
        'contactId 0',
        ({ planId }) => ({ contactId: 0, planId, startOn: TODAY }),
        'contact-id-invalid',
      ],
      [
        'contactId enorme',
        ({ planId }) => ({ contactId: Number.MAX_SAFE_INTEGER + 1, planId, startOn: TODAY }),
        'contact-id-invalid',
      ],
      [
        'contactId texto',
        ({ planId }) => ({ contactId: '1', planId, startOn: TODAY }),
        'contact-id-invalid',
      ],
      ['fecha 2026/12/04', (ids) => ({ ...ids, startOn: '2026/12/04' }), 'date-format'],
      ['fecha 4-12-2026', (ids) => ({ ...ids, startOn: '4-12-2026' }), 'date-format'],
      ['fecha número', (ids) => ({ ...ids, startOn: 20261204 }), 'date-format'],
      ['fecha 2026-02-30', (ids) => ({ ...ids, startOn: '2026-02-30' }), 'date-invalid'],
      ['fecha 2025-02-29', (ids) => ({ ...ids, startOn: '2025-02-29' }), 'date-invalid'],
      ['fecha 2026-13-01', (ids) => ({ ...ids, startOn: '2026-13-01' }), 'date-invalid'],
      ['fecha 1999-12-31', (ids) => ({ ...ids, startOn: '1999-12-31' }), 'date-out-of-range'],
      ['fecha 2101-01-01', (ids) => ({ ...ids, startOn: '2101-01-01' }), 'date-out-of-range'],
      ['entrada null', () => null, 'contact-id-invalid'],
    ];

  it.each(invalidInputs)(
    'con %s la vista previa y la conversión fallan y nada se guarda',
    (_label, build, code) => {
      const db = open();
      const ids = seed(db);
      const before = snapshot(db);
      const input = build(ids);
      expect(codesOf(preview(db, input))).toContain(code);
      const withCount =
        typeof input === 'object' && input !== null ? { ...input, expectedChargeCount: 1 } : input;
      expect(codesOf(convert(db, withCount))).toContain(code);
      expect(snapshot(db)).toEqual(before);
    },
  );

  it('sin plan ni fecha devuelve los dos errores juntos', () => {
    const db = open();
    const contactId = seedContact(db);
    expect(codesOf(preview(db, { contactId }))).toEqual(['plan-required', 'start-date-required']);
  });

  it('un plan que no existe da plan no encontrado y nada se guarda', () => {
    const db = open();
    const contactId = seedContact(db);
    const before = snapshot(db);
    const input = { contactId, planId: 99, startOn: TODAY };
    expect(codeOf(preview(db, input))).toBe('plan-not-found');
    expect(codeOf(convert(db, { ...input, expectedChargeCount: 1 }))).toBe('plan-not-found');
    expect(snapshot(db)).toEqual(before);
  });

  it('un plan desactivado da error y nada se guarda', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    deactivatePlanHandler(db, { id: planId }, today);
    const before = snapshot(db);
    const input = { contactId, planId, startOn: TODAY };
    expect(codeOf(preview(db, input))).toBe('plan-inactive');
    expect(codeOf(convert(db, { ...input, expectedChargeCount: 1 }))).toBe('plan-inactive');
    expect(snapshot(db)).toEqual(before);
  });

  it('un contacto que no existe da contacto no encontrado', () => {
    const db = open();
    const planId = seedPlan(db);
    const input = { contactId: 99, planId, startOn: TODAY };
    expect(preview(db, input)).toEqual({
      ok: false,
      errors: [{ code: 'contact-not-found', message: 'No se encontró el contacto.' }],
    });
    expect(codeOf(convert(db, { ...input, expectedChargeCount: 1 }))).toBe('contact-not-found');
    expect(snapshot(db).memberships).toEqual([]);
  });

  it.each([
    ['cliente', 'stage-unchanged'],
    ['ex_cliente', 'stage-reentry-required'],
    ['perdido', 'stage-reentry-required'],
  ] as const)('un contacto en %s da %s y nada se guarda', (stage, code) => {
    const db = open();
    const { contactId, planId } = seed(db, stage);
    const before = snapshot(db);
    const input = { contactId, planId, startOn: TODAY };
    expect(codeOf(preview(db, input))).toBe(code);
    expect(codeOf(convert(db, { ...input, expectedChargeCount: 1 }))).toBe(code);
    expect(snapshot(db)).toEqual(before);
  });

  it.each([0, 2, 3])(
    'si expectedChargeCount es %i y ahora se crearía 1, da charge-count-changed con la cantidad nueva',
    (expectedChargeCount) => {
      const db = open();
      const { contactId, planId } = seed(db);
      const before = snapshot(db);
      const result = convert(db, { contactId, planId, startOn: TODAY, expectedChargeCount });
      expect(codeOf(result)).toBe('charge-count-changed');
      expect(messageOf(result)).toContain('ahora se crearían 1');
      expect(snapshot(db)).toEqual(before);
    },
  );

  it('la vista previa de antes de medianoche ya no vale después: charge-count-changed', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const input = { contactId, planId, startOn: '2026-12-11' };
    const countAtNight = previewConversionHandler(db, input, () => '2026-12-03');
    expect(countAtNight).toMatchObject({ ok: true, value: { chargeCount: 0 } });
    const result = convert(db, { ...input, expectedChargeCount: 0 });
    expect(codeOf(result)).toBe('charge-count-changed');
    expect(snapshot(db).memberships).toEqual([]);
  });

  it.each([undefined, null, -1, 1.5, '1'])(
    'expectedChargeCount %j da error y nada se guarda',
    (expectedChargeCount) => {
      const db = open();
      const { contactId, planId } = seed(db);
      const before = snapshot(db);
      expect(codeOf(convert(db, { contactId, planId, startOn: TODAY, expectedChargeCount }))).toBe(
        'expected-charge-count-invalid',
      );
      expect(snapshot(db)).toEqual(before);
    },
  );

  it('si ya hay una membresía del mismo contacto y plan, da duplicate-membership y nada se guarda', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    db.prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, '2026-01-10', 10, 100, 'CRC', '2026-01-10')",
    ).run(contactId, planId);
    const before = snapshot(db);
    const input = { contactId, planId, startOn: TODAY };
    expect(codeOf(preview(db, input))).toBe('duplicate-membership');
    expect(codeOf(convert(db, { ...input, expectedChargeCount: 1 }))).toBe('duplicate-membership');
    expect(snapshot(db)).toEqual(before);
  });

  it('si la membresía del mismo contacto y plan está cerrada, crea una nueva', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    db.prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on, closed_on) VALUES (?, ?, '2026-01-10', 10, 100, 'CRC', '2026-01-10', '2026-06-30')",
    ).run(contactId, planId);
    const result = convertWithPreview(db, { contactId, planId, startOn: TODAY });
    expect(result.ok).toBe(true);
    expect(snapshot(db).memberships).toHaveLength(2);
  });

  it('una membresía de otro plan o de otra persona no cuenta como igual', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const otherContact = seedContact(db, 'lead', 'Beto Solís');
    const otherPlan = seedPlan(db, 'Trimestral', 6_000_000);
    db.prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, '2026-01-10', 10, 100, 'CRC', '2026-01-10'), (?, ?, '2026-01-10', 10, 100, 'CRC', '2026-01-10')",
    ).run(contactId, otherPlan, otherContact, planId);
    expect(convertWithPreview(db, { contactId, planId, startOn: TODAY }).ok).toBe(true);
  });
});

describe('servicio externo caído y repetición', () => {
  const expectNothingSaved = (db: Database.Database, contactId: number, stage: ContactStage) => {
    expect(snapshot(db)).toEqual({
      contacts: [{ id: contactId, stage }],
      memberships: [],
      charges: [],
      history: [],
    });
  };

  it('con la base de solo lectura falla con mensaje claro y nada cambia', () => {
    const writable = openOnDisk();
    const { contactId, planId } = seed(writable, 'negociando');
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = convertToClientHandler(
      readOnly,
      { contactId, planId, startOn: TODAY, expectedChargeCount: 1 },
      today,
    );
    expect(codeOf(result)).toBe('conversion-failed');
    expect(messageOf(result)).toContain('espacio en el disco');
    expectNothingSaved(readOnly, contactId, 'negociando');
  });

  it('con el disco lleno falla con mensaje claro y nada cambia', () => {
    const db = openOnDisk();
    const { contactId, planId } = seed(db);
    failWritesWithDiskFull(db);
    const result = convert(db, { contactId, planId, startOn: TODAY, expectedChargeCount: 1 });
    expect(codeOf(result)).toBe('conversion-failed');
    vi.restoreAllMocks();
    expectNothingSaved(db, contactId, 'lead');
  });

  it('si un cobro choca a mitad de la transacción, no queda membresía, ni cobros, ni cambio de etapa', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    db.exec(
      "CREATE TEMP TRIGGER fail_second_charge BEFORE INSERT ON charges WHEN NEW.period = '2026-10' BEGIN SELECT RAISE(ABORT, 'falla forzada'); END",
    );
    const result = convert(db, {
      contactId,
      planId,
      startOn: '2026-09-15',
      expectedChargeCount: 3,
    });
    expect(codeOf(result)).toBe('conversion-failed');
    expectNothingSaved(db, contactId, 'lead');
  });

  it('si falla el historial al final, se deshacen membresía, cobros y etapa', () => {
    const db = open();
    const { contactId, planId } = seed(db, 'contactado');
    db.exec(
      "CREATE TEMP TRIGGER fail_history BEFORE INSERT ON contact_stage_changes BEGIN SELECT RAISE(ABORT, 'falla forzada'); END",
    );
    const result = convert(db, {
      contactId,
      planId,
      startOn: '2026-09-15',
      expectedChargeCount: 3,
    });
    expect(codeOf(result)).toBe('conversion-failed');
    expectNothingSaved(db, contactId, 'contactado');
  });

  it('el mensaje de error no incluye datos personales', () => {
    const db = openOnDisk();
    const { contactId, planId } = seed(db);
    failWritesWithDiskFull(db);
    const result = convert(db, { contactId, planId, startOn: TODAY, expectedChargeCount: 1 });
    expect(JSON.stringify(result)).not.toContain('Ana');
  });

  it('convertir dos veces seguidas (doble clic) crea una sola membresía; la segunda da error de etapa', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    const input = { contactId, planId, startOn: '2026-09-15', expectedChargeCount: 3 };
    expect(convert(db, input).ok).toBe(true);
    const afterFirst = snapshot(db);
    expect(codeOf(convert(db, input))).toBe('stage-unchanged');
    expect(snapshot(db)).toEqual(afterFirst);
    expect(afterFirst.memberships).toHaveLength(1);
    expect(afterFirst.charges).toHaveLength(3);
    expect(afterFirst.history).toHaveLength(1);
  });

  it('si la lectura falla, la vista previa devuelve un error claro', () => {
    const db = open();
    const { contactId, planId } = seed(db);
    db.close();
    expect(codeOf(preview(db, { contactId, planId, startOn: TODAY }))).toBe(
      'conversion-preview-failed',
    );
  });
});
