import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMissingCharges } from '../src/main/charge-generation/generate';
import {
  payChargeHandler,
  undoChargeVoidHandler,
  voidChargeHandler,
  voidPaymentHandler,
} from '../src/main/charges/handlers';
import { voidCharge } from '../src/main/charges/voids';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import { type IsoDate, VOID_REASON_MAX_LENGTH, validateVoidReason } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-08';
const PRICE = 2_500_000;
const REASON = 'Se registró por error';

const VOID_FAILED = {
  ok: false,
  errors: [
    {
      code: 'void-failed',
      message:
        'No se pudo guardar el cambio del cobro; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
    },
  ],
};

type Handler = (db: AppDatabase, input: unknown, today?: () => string) => unknown;

type Operation = 'pay' | 'voidPayment' | 'void' | 'undoVoid';

const HANDLERS: Record<Operation, Handler> = {
  pay: payChargeHandler,
  voidPayment: voidPaymentHandler,
  void: voidChargeHandler,
  undoVoid: undoChargeVoidHandler,
};

const VOID_OPERATIONS = ['voidPayment', 'void', 'undoVoid'] as const;

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const track = (db: AppDatabase): AppDatabase => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());

const openOnDisk = (): AppDatabase => track(openDatabase(databasePath));

interface ChargeResult {
  ok: boolean;
  value?: { status: string; paid_on: string | null; voided_on: string | null };
  errors?: { code: string; message: string }[];
}

const run = (operation: Operation, db: AppDatabase, chargeId: unknown, extra: object = {}) => {
  const input =
    operation === 'pay'
      ? { chargeId, paidOn: TODAY, ...extra }
      : { chargeId, reason: REASON, ...extra };
  return HANDLERS[operation](db, input, () => TODAY) as ChargeResult;
};

const errorCodesOf = (result: ChargeResult) =>
  result.ok ? [] : (result.errors ?? []).map((error) => error.code);

let seededCount = 0;

const seedCharge = (db: AppDatabase, startOn: string): number => {
  seededCount += 1;
  const contact = createContactHandler(db, { name: `Cliente ${seededCount}` }, () => '2026-11-01');
  if (!contact.ok) throw new Error('no se creó el contacto de prueba');
  db.prepare("UPDATE contacts SET stage = 'negociando' WHERE id = ?").run(contact.value.id);
  const plan = createPlanHandler(
    db,
    { name: `Mensual ${seededCount}`, amountCents: PRICE, currency: 'CRC' },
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
  if (!converted.ok || converted.value.charges[0] === undefined) {
    throw new Error('la conversión de prueba falló');
  }
  return converted.value.charges[0].id;
};

const seedPending = (db: AppDatabase) => seedCharge(db, '2026-12-10');

const seedOverdue = (db: AppDatabase) => seedCharge(db, '2026-11-20');

const mustSucceed = (result: ChargeResult) => {
  if (!result.ok) throw new Error(`la operación de prueba falló: ${errorCodesOf(result).join()}`);
  return result;
};

const seedPaid = (db: AppDatabase) => {
  const chargeId = seedPending(db);
  mustSucceed(run('pay', db, chargeId));
  return chargeId;
};

const seedVoided = (db: AppDatabase) => {
  const chargeId = seedPending(db);
  mustSucceed(run('void', db, chargeId));
  return chargeId;
};

const seedFor = (operation: (typeof VOID_OPERATIONS)[number], db: AppDatabase) => {
  if (operation === 'voidPayment') return seedPaid(db);
  return operation === 'void' ? seedPending(db) : seedVoided(db);
};

const chargeRow = (db: Database.Database, chargeId: number) =>
  db.prepare('SELECT * FROM charges WHERE id = ?').get(chargeId);

const chargeEvents = (db: Database.Database) =>
  db
    .prepare(
      'SELECT id, charge_id, kind, occurred_on, reason, created_on FROM charge_events ORDER BY id',
    )
    .all() as { id: number; kind: string; reason: string | null }[];

const failStatementsWith = (db: AppDatabase, pattern: RegExp, code: string) => {
  const originalPrepare = db.prepare.bind(db);
  vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
    if (pattern.test(sql)) throw new Database.SqliteError('fallo simulado', code);
    return originalPrepare(sql);
  });
};

const addFailingEventTrigger = (db: AppDatabase) =>
  db.exec(
    "CREATE TRIGGER charge_events_fail_for_test BEFORE INSERT ON charge_events BEGIN SELECT RAISE(ABORT, 'falla simulada del evento'); END",
  );

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-charges-void-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('máquina de estados: celdas que cambian el cobro', () => {
  it.each<[string, (db: AppDatabase) => number, Operation, string, object]>([
    ['pendiente', seedPending, 'pay', 'pagado', { paid_on: TODAY, voided_on: null }],
    ['vencido', seedOverdue, 'pay', 'pagado', { paid_on: TODAY, voided_on: null }],
    ['pendiente', seedPending, 'void', 'anulado', { paid_on: null, voided_on: TODAY }],
    ['vencido', seedOverdue, 'void', 'anulado', { paid_on: null, voided_on: TODAY }],
    ['pagado', seedPaid, 'voidPayment', 'pendiente', { paid_on: null, voided_on: null }],
    ['anulado', seedVoided, 'undoVoid', 'pendiente', { paid_on: null, voided_on: null }],
  ])('un cobro %s con %s queda %s', (_label, seed, operation, status, columns) => {
    const db = open();
    const chargeId = seed(db);
    const eventsBefore = chargeEvents(db);
    const result = run(operation, db, chargeId);
    expect(result.ok && result.value).toMatchObject({ id: chargeId, status, ...columns });
    expect(chargeRow(db, chargeId)).toMatchObject(columns);
    expect(chargeEvents(db)).toHaveLength(eventsBefore.length + 1);
  });

  it.each<[string, Operation, string]>([
    ['anular el pago', 'voidPayment', 'payment_voided'],
    ['deshacer la anulación', 'undoVoid', 'charge_void_undone'],
  ])('%s de un cobro con fecha límite pasada lo deja vencido', (_label, operation, kind) => {
    const db = open();
    const chargeId = seedOverdue(db);
    mustSucceed(run(operation === 'voidPayment' ? 'pay' : 'void', db, chargeId));
    const result = run(operation, db, chargeId);
    expect(result.value?.status).toBe('vencido');
    expect(chargeEvents(db).at(-1)).toMatchObject({
      charge_id: chargeId,
      kind,
      occurred_on: TODAY,
      reason: REASON,
      created_on: TODAY,
    });
  });

  it('anular el pago conserva el evento del pago original', () => {
    const db = open();
    const chargeId = seedPaid(db);
    const [payment] = chargeEvents(db);
    run('voidPayment', db, chargeId);
    expect(chargeEvents(db)).toEqual([
      payment,
      expect.objectContaining({ kind: 'payment_voided', reason: REASON }),
    ]);
  });

  it('anular y deshacer dejan los dos eventos con su motivo', () => {
    const db = open();
    const chargeId = seedPending(db);
    run('void', db, chargeId, { reason: 'Mes de vacaciones' });
    run('undoVoid', db, chargeId, { reason: 'Al final sí entrenó' });
    expect(chargeEvents(db).map(({ kind, reason }) => ({ kind, reason }))).toEqual([
      { kind: 'charge_voided', reason: 'Mes de vacaciones' },
      { kind: 'charge_void_undone', reason: 'Al final sí entrenó' },
    ]);
  });
});

describe('máquina de estados: celdas rechazadas', () => {
  it.each<[string, (db: AppDatabase) => number, Operation, string]>([
    ['pendiente', seedPending, 'voidPayment', 'charge-not-paid'],
    ['vencido', seedOverdue, 'voidPayment', 'charge-not-paid'],
    ['pendiente', seedPending, 'undoVoid', 'charge-not-voided'],
    ['vencido', seedOverdue, 'undoVoid', 'charge-not-voided'],
    ['pagado', seedPaid, 'pay', 'charge-already-paid'],
    ['pagado', seedPaid, 'void', 'charge-paid'],
    ['pagado', seedPaid, 'undoVoid', 'charge-not-voided'],
    ['anulado', seedVoided, 'pay', 'charge-voided'],
    ['anulado', seedVoided, 'voidPayment', 'charge-not-paid'],
    ['anulado', seedVoided, 'void', 'charge-already-voided'],
  ])('un cobro %s rechaza %s con %s sin cambios', (_label, seed, operation, code) => {
    const db = open();
    const chargeId = seed(db);
    const rowBefore = chargeRow(db, chargeId);
    const eventsBefore = chargeEvents(db);
    const result = run(operation, db, chargeId);
    expect(errorCodesOf(result)).toEqual([code]);
    expect(JSON.stringify(result)).not.toContain(REASON);
    expect(chargeRow(db, chargeId)).toEqual(rowBefore);
    expect(chargeEvents(db)).toEqual(eventsBefore);
  });

  it.each<[Operation, string]>([
    ['voidPayment', 'charge-not-paid'],
    ['void', 'charge-already-voided'],
    ['undoVoid', 'charge-not-voided'],
  ])('repetir %s (doble clic) da %s y no agrega otro evento', (operation, code) => {
    const db = open();
    const chargeId = operation === 'undoVoid' ? seedVoided(db) : seedPaid(db);
    if (operation === 'void') mustSucceed(run('voidPayment', db, chargeId));
    mustSucceed(run(operation, db, chargeId));
    const eventsAfterFirst = chargeEvents(db);
    expect(errorCodesOf(run(operation, db, chargeId))).toEqual([code]);
    expect(chargeEvents(db)).toEqual(eventsAfterFirst);
  });
});

describe('ciclo completo y otros casos normales', () => {
  it('pagar, anular el pago, pagar, anular el pago, anular, deshacer y pagar: siete eventos', () => {
    const db = open();
    const chargeId = seedOverdue(db);
    const steps: Operation[] = [
      'pay',
      'voidPayment',
      'pay',
      'voidPayment',
      'void',
      'undoVoid',
      'pay',
    ];
    let previousEvents = chargeEvents(db);
    for (const step of steps) {
      mustSucceed(run(step, db, chargeId));
      const events = chargeEvents(db);
      expect(events.slice(0, previousEvents.length)).toEqual(previousEvents);
      previousEvents = events;
    }
    expect(chargeRow(db, chargeId)).toMatchObject({ paid_on: TODAY, voided_on: null });
    expect(previousEvents.map((event) => event.kind)).toEqual([
      'payment',
      'payment_voided',
      'payment',
      'payment_voided',
      'charge_voided',
      'charge_void_undone',
      'payment',
    ]);
    expect(db.prepare('SELECT COUNT(*) AS total FROM charges').get()).toEqual({ total: 1 });
  });

  it('un cobro anulado no se vuelve a generar al abrir la app', () => {
    const db = open();
    const chargeId = seedPending(db);
    run('void', db, chargeId);
    const membershipId = (chargeRow(db, chargeId) as { membership_id: number }).membership_id;
    const report = generateMissingCharges(db, () => '2027-02-05');
    expect(report.outcome).toBe('generated');
    const periods = db
      .prepare('SELECT period, voided_on FROM charges WHERE membership_id = ? ORDER BY period')
      .all(membershipId);
    expect(periods).toEqual([
      { period: '2026-12', voided_on: TODAY },
      { period: '2027-01', voided_on: null },
      { period: '2027-02', voided_on: null },
    ]);
  });

  it('un cobro de una membresía cerrada se puede anular y deshacer', () => {
    const db = open();
    const chargeId = seedOverdue(db);
    db.prepare(
      'UPDATE memberships SET closed_on = ? WHERE id = (SELECT membership_id FROM charges WHERE id = ?)',
    ).run('2026-12-07', chargeId);
    expect(run('void', db, chargeId).value?.status).toBe('anulado');
    expect(run('undoVoid', db, chargeId).value?.status).toBe('vencido');
  });

  it('memberships:listForContact muestra el cobro anulado', () => {
    const db = open();
    const chargeId = seedPending(db);
    run('void', db, chargeId);
    const contactId = (
      db
        .prepare(
          'SELECT m.contact_id FROM memberships m JOIN charges c ON c.membership_id = m.id WHERE c.id = ?',
        )
        .get(chargeId) as { contact_id: number }
    ).contact_id;
    const listed = listMembershipsForContactHandler(db, { contactId }, () => TODAY);
    expect(listed.ok && listed.value.memberships[0]?.charges[0]?.status).toBe('anulado');
  });

  it('un motivo de 200 caracteres con tildes, eñes y emojis se guarda igual', () => {
    const db = open();
    const chargeId = seedPending(db);
    const reason = `Año de cobro: ${'💪'.repeat(VOID_REASON_MAX_LENGTH - 14)}`;
    expect([...reason]).toHaveLength(VOID_REASON_MAX_LENGTH);
    expect(reason.length).toBeGreaterThan(VOID_REASON_MAX_LENGTH);
    expect(run('void', db, chargeId, { reason }).ok).toBe(true);
    expect(chargeEvents(db).at(-1)?.reason).toBe(reason);
  });

  it('guarda el motivo sin espacios ni invisibles en los bordes', () => {
    const db = open();
    const chargeId = seedPending(db);
    run('void', db, chargeId, { reason: '​  Mes de vacaciones ㅤ\n' });
    expect(chargeEvents(db).at(-1)?.reason).toBe('Mes de vacaciones');
  });

  it('todo carácter que la regla acepta como motivo, la base también lo acepta', () => {
    const db = open();
    const chargeId = seedPending(db);
    const astralSamples = [0x1f4aa, 0x1f600, 0x20000, 0xe0001, 0xe0020, 0x10fffd];
    const codePoints = [...Array.from({ length: 0x10000 }, (_, index) => index), ...astralSamples];
    const acceptedReasons = codePoints
      .map((codePoint) => validateVoidReason(String.fromCodePoint(codePoint)))
      .flatMap((result) => (result.ok ? [result.value] : []));
    const insertEvent = db.prepare(
      "INSERT INTO charge_events (charge_id, kind, occurred_on, reason, created_on) VALUES (?, 'charge_voided', ?, ?, ?)",
    );
    db.transaction(() => {
      for (const reason of acceptedReasons) insertEvent.run(chargeId, TODAY, reason, TODAY);
    })();
    const surrogates = codePoints.filter((codePoint) => codePoint >= 0xd800 && codePoint <= 0xdfff);
    for (const codePoint of surrogates) {
      expect(validateVoidReason(String.fromCodePoint(codePoint))).toMatchObject({
        ok: false,
        errors: [{ code: 'reason-invalid' }],
      });
    }
    expect(acceptedReasons.length).toBeGreaterThan(58_000);
    expect(chargeEvents(db).map((event) => event.reason)).toEqual(acceptedReasons);
  }, 30_000);

  it('las funciones del repositorio se componen dentro de otra transacción', () => {
    const db = open();
    const first = seedPending(db);
    const second = seedOverdue(db);
    const reason = validateVoidReason('Cierre de membresía');
    if (!reason.ok) throw new Error('el motivo de prueba no es válido');
    expect(() =>
      db.transaction(() => {
        voidCharge(db, first, reason.value, TODAY as IsoDate);
        voidCharge(db, second, reason.value, TODAY as IsoDate);
        throw new Error('el cierre falló después de anular');
      })(),
    ).toThrow('el cierre falló después de anular');
    expect(chargeRow(db, first)).toMatchObject({ voided_on: null });
    expect(chargeRow(db, second)).toMatchObject({ voided_on: null });
    expect(chargeEvents(db)).toEqual([]);
  });
});

describe('dato inválido o faltante', () => {
  it.each(VOID_OPERATIONS)(
    '%s sin motivo, vacío o con solo invisibles da reason-required',
    (operation) => {
      const db = open();
      const target = seedFor(operation, db);
      const eventsBefore = chargeEvents(db);
      for (const reason of [undefined, null, '', '   ', '​﻿']) {
        expect(errorCodesOf(run(operation, db, target, { reason }))).toEqual(['reason-required']);
      }
      expect(chargeEvents(db)).toEqual(eventsBefore);
    },
  );

  it.each(VOID_OPERATIONS)('%s con 201 caracteres o un carácter nulo se rechaza', (operation) => {
    const db = open();
    const target = seedFor(operation, db);
    const eventsBefore = chargeEvents(db);
    const tooLong = 'ñ'.repeat(VOID_REASON_MAX_LENGTH + 1);
    expect(errorCodesOf(run(operation, db, target, { reason: tooLong }))).toEqual([
      'reason-too-long',
    ]);
    expect(errorCodesOf(run(operation, db, target, { reason: 'mal\u0000hecho' }))).toEqual([
      'reason-invalid',
    ]);
    expect(chargeEvents(db)).toEqual(eventsBefore);
  });

  it.each([
    ['faltante', undefined],
    ['cero', 0],
    ['negativo', -1],
    ['decimal', 1.5],
    ['texto', '1'],
  ])('un chargeId %s da charge-id-invalid en los tres canales', (_label, chargeId) => {
    const db = open();
    seedPending(db);
    for (const operation of VOID_OPERATIONS) {
      expect(errorCodesOf(run(operation, db, chargeId))).toEqual(['charge-id-invalid']);
    }
    expect(chargeEvents(db)).toEqual([]);
  });

  it('un cobro que no existe da charge-not-found en los tres canales', () => {
    const db = open();
    for (const operation of VOID_OPERATIONS) {
      expect(errorCodesOf(run(operation, db, 999))).toEqual(['charge-not-found']);
    }
  });

  it('sin entrada devuelve los dos errores a la vez', () => {
    const db = open();
    expect(errorCodesOf(voidChargeHandler(db, undefined, () => TODAY) as ChargeResult)).toEqual([
      'charge-id-invalid',
      'reason-required',
    ]);
  });

  it('no lee campos heredados del prototipo', () => {
    const db = open();
    const chargeId = seedPending(db);
    const inherited = Object.create({ chargeId, reason: REASON });
    expect(errorCodesOf(voidChargeHandler(db, inherited, () => TODAY) as ChargeResult)).toEqual([
      'charge-id-invalid',
      'reason-required',
    ]);
  });

  it('ignora el estado y las fechas que vengan de la interfaz', () => {
    const db = open();
    const chargeId = seedPending(db);
    const result = run('void', db, chargeId, { voided_on: '2020-01-01', status: 'pagado' });
    expect(result.value).toMatchObject({ voided_on: TODAY, status: 'anulado' });
  });

  it('si el reloj devuelve una fecha inválida no guarda nada', () => {
    const db = open();
    const chargeId = seedPending(db);
    const result = voidChargeHandler(db, { chargeId, reason: REASON }, () => 'mañana');
    expect(errorCodesOf(result as ChargeResult)).toEqual(['today-invalid']);
    expect(chargeEvents(db)).toEqual([]);
  });
});

describe('servicio externo caído', () => {
  it.each(VOID_OPERATIONS)(
    '%s con el archivo bloqueado da void-failed sin cambios',
    (operation) => {
      const db = openOnDisk();
      const chargeId = seedFor(operation, db);
      const rowBefore = chargeRow(db, chargeId);
      const eventsBefore = chargeEvents(db);
      const other = new Database(databasePath);
      opened.push(other);
      other.exec('BEGIN IMMEDIATE');
      const result = run(operation, db, chargeId);
      other.exec('ROLLBACK');
      expect(result).toEqual(VOID_FAILED);
      expect(chargeRow(db, chargeId)).toEqual(rowBefore);
      expect(chargeEvents(db)).toEqual(eventsBefore);
    },
  );

  it.each(VOID_OPERATIONS)('%s con el disco lleno da void-failed sin cambios', (operation) => {
    const db = openOnDisk();
    const chargeId = seedFor(operation, db);
    const rowBefore = chargeRow(db, chargeId);
    const eventsBefore = chargeEvents(db);
    failStatementsWith(db, /^\s*UPDATE charges/i, 'SQLITE_FULL');
    const result = run(operation, db, chargeId);
    vi.restoreAllMocks();
    expect(result).toEqual(VOID_FAILED);
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(chargeRow(db, chargeId)).toEqual(rowBefore);
    expect(chargeEvents(db)).toEqual(eventsBefore);
  });

  it.each(VOID_OPERATIONS)(
    '%s con una falla real al insertar el evento deshace el UPDATE',
    (operation) => {
      const db = open();
      const chargeId = seedFor(operation, db);
      const rowBefore = chargeRow(db, chargeId);
      const eventsBefore = chargeEvents(db);
      addFailingEventTrigger(db);
      expect(run(operation, db, chargeId)).toEqual(VOID_FAILED);
      expect(chargeRow(db, chargeId)).toEqual(rowBefore);
      expect(chargeEvents(db)).toEqual(eventsBefore);
      db.exec('DROP TRIGGER charge_events_fail_for_test');
      expect(run(operation, db, chargeId).ok).toBe(true);
    },
  );

  it('con la base de solo lectura da void-failed', () => {
    const writable = openOnDisk();
    const chargeId = seedPending(writable);
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(run('void', readOnly, chargeId)).toEqual(VOID_FAILED);
    expect(chargeRow(readOnly, chargeId)).toMatchObject({ voided_on: null });
  });
});
