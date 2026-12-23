import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { payChargeHandler } from '../src/main/charges/handlers';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-08';
const YESTERDAY = '2026-12-07';
const A_WEEK_AGO = '2026-12-01';
const TOMORROW = '2026-12-09';
const PRICE = 2_500_000;

const PAYMENT_FAILED = {
  ok: false,
  errors: [
    {
      code: 'payment-failed',
      message:
        'No se pudo registrar el pago; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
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

const pay = (db: AppDatabase, input: unknown, today = TODAY) =>
  payChargeHandler(db, input, () => today);

const errorCodesOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

interface SeededClient {
  contactId: number;
  membershipId: number;
  chargeId: number;
}

const seedClient = (db: AppDatabase, startOn: string, name = 'Ana Pérez'): SeededClient => {
  const contact = createContactHandler(db, { name }, () => '2026-11-01');
  if (!contact.ok) throw new Error('no se creó el contacto de prueba');
  db.prepare("UPDATE contacts SET stage = 'negociando' WHERE id = ?").run(contact.value.id);
  const plan = createPlanHandler(
    db,
    { name: `Mensual ${name}`, amountCents: PRICE, currency: 'CRC' },
    () => '2026-10-01',
  );
  if (!plan.ok) throw new Error('no se creó el plan de prueba');
  const input = { contactId: contact.value.id, planId: plan.value.id, startOn };
  const preview = previewConversionHandler(db, input, () => TODAY);
  if (!preview.ok) throw new Error('la vista previa de prueba falló');
  const converted = convertToClientHandler(
    db,
    { ...input, expectedChargeCount: preview.value.chargeCount },
    () => TODAY,
  );
  if (!converted.ok) throw new Error('la conversión de prueba falló');
  const [charge] = converted.value.charges;
  if (charge === undefined) throw new Error('la conversión de prueba no creó cobros');
  return {
    contactId: contact.value.id,
    membershipId: converted.value.membership.id,
    chargeId: charge.id,
  };
};

const seedPendingCharge = (db: AppDatabase) => seedClient(db, '2026-12-10');

const seedOverdueCharge = (db: AppDatabase) => seedClient(db, '2026-11-20', 'Bea Mora');

const chargeRow = (db: Database.Database, chargeId: number) =>
  db
    .prepare('SELECT due_on, amount_cents, currency, paid_on, voided_on FROM charges WHERE id = ?')
    .get(chargeId);

const chargeEvents = (db: Database.Database) =>
  db
    .prepare(
      'SELECT charge_id, kind, occurred_on, reason, created_on FROM charge_events ORDER BY id',
    )
    .all();

const voidCharge = (db: AppDatabase, chargeId: number) =>
  db.prepare("UPDATE charges SET voided_on = '2026-12-05' WHERE id = ?").run(chargeId);

const failStatementsWith = (db: AppDatabase, pattern: RegExp, code: string) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (pattern.test(sql)) throw new Database.SqliteError('fallo simulado', code);
    return originalPrepare(sql);
  });
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-charges-pay-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('charges:pay, caso normal', () => {
  it('un cobro pendiente pagado hoy queda pagado con su evento', () => {
    const db = open();
    const { membershipId, chargeId } = seedPendingCharge(db);
    const result = pay(db, { chargeId, paidOn: TODAY });
    expect(result).toEqual({
      ok: true,
      value: {
        id: chargeId,
        membership_id: membershipId,
        period: '2026-12',
        due_on: '2026-12-10',
        amount_cents: PRICE,
        currency: 'CRC',
        created_on: TODAY,
        paid_on: TODAY,
        voided_on: null,
        status: 'pagado',
      },
    });
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: TODAY, voided_on: null });
    expect(chargeEvents(db)).toEqual([
      { charge_id: chargeId, kind: 'payment', occurred_on: TODAY, reason: null, created_on: TODAY },
    ]);
  });

  it('un cobro vencido pagado con fecha de hace una semana guarda esa fecha', () => {
    const db = open();
    const { chargeId } = seedOverdueCharge(db);
    const result = pay(db, { chargeId, paidOn: A_WEEK_AGO });
    expect(result.ok && result.value.status).toBe('pagado');
    expect(chargeRow(db, chargeId)).toMatchObject({ due_on: '2026-11-20', paid_on: A_WEEK_AGO });
    expect(chargeEvents(db)).toEqual([
      {
        charge_id: chargeId,
        kind: 'payment',
        occurred_on: A_WEEK_AGO,
        reason: null,
        created_on: TODAY,
      },
    ]);
  });

  it('acepta una fecha de pago anterior al inicio de la membresía', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    expect(pay(db, { chargeId, paidOn: '2026-06-15' }).ok).toBe(true);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: '2026-06-15' });
  });

  it('un cobro de una membresía cerrada se puede pagar', () => {
    const db = open();
    const { membershipId, chargeId } = seedOverdueCharge(db);
    db.prepare('UPDATE memberships SET closed_on = ? WHERE id = ?').run(YESTERDAY, membershipId);
    expect(pay(db, { chargeId, paidOn: TODAY }).ok).toBe(true);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: TODAY });
  });

  it('memberships:listForContact muestra el cobro como pagado después del pago', () => {
    const db = open();
    const { contactId, chargeId } = seedOverdueCharge(db);
    const statusInList = () => {
      const listed = listMembershipsForContactHandler(db, { contactId }, () => TODAY);
      if (!listed.ok) throw new Error('la lectura de prueba falló');
      return listed.value.memberships[0]?.charges.find((charge) => charge.id === chargeId)?.status;
    };
    expect(statusInList()).toBe('vencido');
    pay(db, { chargeId, paidOn: TODAY });
    expect(statusInList()).toBe('pagado');
  });

  it('solo cambia el cobro pagado', () => {
    const db = open();
    const first = seedPendingCharge(db);
    const second = seedOverdueCharge(db);
    pay(db, { chargeId: first.chargeId, paidOn: TODAY });
    expect(chargeRow(db, second.chargeId)).toMatchObject({ paid_on: null });
  });
});

describe('charges:pay, dato inválido o faltante', () => {
  it.each([
    ['faltante', {}],
    ['null', { paidOn: null }],
    ['vacía', { paidOn: '' }],
    ['con solo espacios', { paidOn: '   ' }],
    ['con solo invisibles', { paidOn: '​ ' }],
  ])('sin fecha de pago (%s) devuelve paid-on-required y no guarda nada', (_label, extra) => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    expect(errorCodesOf(pay(db, { chargeId, ...extra }))).toEqual(['paid-on-required']);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });

  it.each([
    ['con formato malo', '08/12/2026', 'date-format'],
    ['numérica', 20261208, 'date-format'],
    ['inexistente', '2026-02-30', 'date-invalid'],
    ['anterior a 2000', '1999-12-31', 'date-out-of-range'],
    ['de mañana', TOMORROW, 'paid-on-future'],
  ])('una fecha de pago %s se rechaza y no guarda nada', (_label, paidOn, code) => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    expect(errorCodesOf(pay(db, { chargeId, paidOn }))).toEqual([code]);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });

  it('con hoy inyectado justo después de medianoche, el día nuevo vale y el siguiente no', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    expect(errorCodesOf(pay(db, { chargeId, paidOn: '2026-12-10' }, '2026-12-09'))).toEqual([
      'paid-on-future',
    ]);
    expect(pay(db, { chargeId, paidOn: '2026-12-09' }, '2026-12-09').ok).toBe(true);
  });

  it('con el reloj real a las 23:30 hora local, mañana es futuro y hoy se acepta', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 8, 23, 30));
    const tomorrow = payChargeHandler(db, { chargeId, paidOn: '2026-12-09' });
    const todayPayment = payChargeHandler(db, { chargeId, paidOn: '2026-12-08' });
    vi.useRealTimers();
    expect(errorCodesOf(tomorrow)).toEqual(['paid-on-future']);
    expect(todayPayment.ok && todayPayment.value).toMatchObject({
      paid_on: '2026-12-08',
      created_on: TODAY,
      status: 'pagado',
    });
    expect(chargeEvents(db)).toEqual([
      {
        charge_id: chargeId,
        kind: 'payment',
        occurred_on: '2026-12-08',
        reason: null,
        created_on: '2026-12-08',
      },
    ]);
  });

  it.each([
    ['faltante', undefined],
    ['null', null],
    ['cero', 0],
    ['negativo', -1],
    ['decimal', 1.5],
    ['texto', '1'],
    ['infinito', Number.POSITIVE_INFINITY],
  ])('un chargeId %s devuelve charge-id-invalid', (_label, chargeId) => {
    const db = open();
    seedPendingCharge(db);
    expect(errorCodesOf(pay(db, { chargeId, paidOn: TODAY }))).toEqual(['charge-id-invalid']);
    expect(chargeEvents(db)).toEqual([]);
  });

  it('sin entrada devuelve los dos errores a la vez', () => {
    const db = open();
    expect(errorCodesOf(pay(db, undefined))).toEqual(['charge-id-invalid', 'paid-on-required']);
  });

  it('un cobro que no existe devuelve charge-not-found', () => {
    const db = open();
    seedPendingCharge(db);
    expect(pay(db, { chargeId: 999, paidOn: TODAY })).toEqual({
      ok: false,
      errors: [{ code: 'charge-not-found', message: 'No se encontró el cobro.' }],
    });
    expect(chargeEvents(db)).toEqual([]);
  });

  it('pagar dos veces (doble clic) no cambia el pago original ni agrega otro evento', () => {
    const db = open();
    const { chargeId } = seedOverdueCharge(db);
    expect(pay(db, { chargeId, paidOn: A_WEEK_AGO }).ok).toBe(true);
    const rowAfterFirst = chargeRow(db, chargeId);
    const eventsAfterFirst = chargeEvents(db);
    expect(errorCodesOf(pay(db, { chargeId, paidOn: TODAY }))).toEqual(['charge-already-paid']);
    expect(errorCodesOf(pay(db, { chargeId, paidOn: A_WEEK_AGO }))).toEqual([
      'charge-already-paid',
    ]);
    expect(chargeRow(db, chargeId)).toEqual(rowAfterFirst);
    expect(chargeEvents(db)).toEqual(eventsAfterFirst);
    expect(eventsAfterFirst).toHaveLength(1);
  });

  it('pagar un cobro anulado devuelve charge-voided y no lo toca', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    voidCharge(db, chargeId);
    const result = pay(db, { chargeId, paidOn: TODAY });
    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'charge-voided',
          message: 'Este cobro está anulado. Para cobrarlo, primero hay que deshacer la anulación.',
        },
      ],
    });
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null, voided_on: '2026-12-05' });
    expect(chargeEvents(db)).toEqual([]);
  });

  it('ignora el monto y el paid_on que vengan de la interfaz', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    const result = pay(db, {
      chargeId,
      paidOn: TODAY,
      amountCents: 1,
      paid_on: '2026-01-01',
      status: 'anulado',
    });
    expect(result.ok && result.value).toMatchObject({
      amount_cents: PRICE,
      paid_on: TODAY,
      status: 'pagado',
    });
    expect(chargeRow(db, chargeId)).toMatchObject({ amount_cents: PRICE, paid_on: TODAY });
  });

  it('no lee campos heredados del prototipo', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    const inherited = Object.create({ chargeId, paidOn: TODAY });
    expect(errorCodesOf(pay(db, inherited))).toEqual(['charge-id-invalid', 'paid-on-required']);
  });

  it('si el reloj devuelve una fecha inválida no guarda nada', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    expect(errorCodesOf(pay(db, { chargeId, paidOn: TODAY }, 'mañana'))).toEqual(['today-invalid']);
    expect(chargeEvents(db)).toEqual([]);
  });
});

describe('charges:pay, servicio externo caído', () => {
  it('con otra conexión escribiendo devuelve payment-failed y el cobro sigue igual', () => {
    const db = openOnDisk();
    const { chargeId } = seedPendingCharge(db);
    const other = new Database(databasePath);
    opened.push(other);
    other.exec('BEGIN IMMEDIATE');
    const result = pay(db, { chargeId, paidOn: TODAY });
    other.exec('ROLLBACK');
    expect(result).toEqual(PAYMENT_FAILED);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });

  it('con el disco lleno devuelve payment-failed y el cobro sigue igual', () => {
    const db = openOnDisk();
    const { chargeId } = seedPendingCharge(db);
    failStatementsWith(db, /^\s*UPDATE charges/i, 'SQLITE_FULL');
    const result = pay(db, { chargeId, paidOn: TODAY });
    vi.restoreAllMocks();
    expect(result).toEqual(PAYMENT_FAILED);
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });

  it('con la base de solo lectura devuelve payment-failed y el cobro sigue igual', () => {
    const writable = openOnDisk();
    const { chargeId } = seedPendingCharge(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(pay(readOnly, { chargeId, paidOn: TODAY })).toEqual(PAYMENT_FAILED);
    expect(chargeRow(readOnly, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(readOnly)).toEqual([]);
  });

  it('si falla el evento después del UPDATE se deshace todo', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    failStatementsWith(db, /INSERT INTO charge_events/i, 'SQLITE_IOERR');
    const result = pay(db, { chargeId, paidOn: TODAY });
    vi.restoreAllMocks();
    expect(result).toEqual(PAYMENT_FAILED);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
    expect(pay(db, { chargeId, paidOn: TODAY }).ok).toBe(true);
    expect(chargeEvents(db)).toHaveLength(1);
  });

  it('con una falla real de SQLite al insertar el evento se deshace el UPDATE', () => {
    const db = open();
    const { chargeId } = seedPendingCharge(db);
    db.exec(
      "CREATE TRIGGER charge_events_fail_for_test BEFORE INSERT ON charge_events BEGIN SELECT RAISE(ABORT, 'falla simulada del evento'); END",
    );
    const result = pay(db, { chargeId, paidOn: TODAY });
    expect(result).toEqual(PAYMENT_FAILED);
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });
});
