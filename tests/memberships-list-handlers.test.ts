import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from '../src/main/memberships/handlers';
import { createPlanHandler } from '../src/main/plans/handlers';
import type { ContactStage } from '../src/shared/contact';
import { chargeStatus } from '../src/shared/rules/billing';
import type { IsoDate } from '../src/shared/rules/date';

const TODAY = '2026-12-04';
const MONTHLY_PRICE = 2_500_000;
const QUARTERLY_PRICE = 6_000_000;

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const open = (): AppDatabase => {
  const db = openDatabase(databasePath);
  opened.push(db);
  return db;
};

const seedContact = (db: AppDatabase, name = 'Ana Pérez', stage: ContactStage = 'lead') => {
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

const convert = (db: AppDatabase, contactId: number, planId: number, startOn: string) => {
  const input = { contactId, planId, startOn };
  const preview = previewConversionHandler(db, input, () => TODAY);
  if (!preview.ok) throw new Error('la vista previa de prueba falló');
  const result = convertToClientHandler(
    db,
    { ...input, expectedChargeCount: preview.value.chargeCount },
    () => TODAY,
  );
  if (!result.ok) throw new Error('la conversión de prueba falló');
};

const list = (db: AppDatabase, input: unknown, today = TODAY) =>
  listMembershipsForContactHandler(db, input, () => today);

const chargeSummary = (db: AppDatabase, contactId: number, today = TODAY) => {
  const result = list(db, { contactId }, today);
  if (!result.ok) throw new Error('la lectura de prueba falló');
  return result.value.memberships.map((membership) =>
    membership.charges.map(({ period, due_on, status }) => ({ period, due_on, status })),
  );
};

const LOAD_FAILED = {
  ok: false,
  errors: [
    {
      code: 'memberships-load-failed',
      message:
        'No se pudieron cargar las membresías y los cobros. Intentá de nuevo; si sigue pasando, revisá que el archivo no esté abierto en otro programa.',
    },
  ],
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-memberships-list-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('memberships:listForContact, caso normal', () => {
  it('Ana con inicio 15 sep 2026 y hoy 4 dic 2026 tiene tres cobros vencidos, del más nuevo al más viejo', () => {
    const db = open();
    const contactId = seedContact(db);
    const planId = seedPlan(db);
    convert(db, contactId, planId, '2026-09-15');
    const charge = (id: number, period: string, dueOn: string) => ({
      id,
      membership_id: 1,
      period,
      due_on: dueOn,
      amount_cents: MONTHLY_PRICE,
      currency: 'CRC',
      created_on: TODAY,
      paid_on: null,
      voided_on: null,
      status: 'vencido',
    });
    expect(list(db, { contactId })).toEqual({
      ok: true,
      value: {
        today: TODAY,
        memberships: [
          {
            id: 1,
            contact_id: contactId,
            plan_id: planId,
            plan_name: 'Mensual',
            start_on: '2026-09-15',
            day_of_month: 15,
            price_cents: MONTHLY_PRICE,
            currency: 'CRC',
            created_on: TODAY,
            closed_on: null,
            charges: [
              charge(3, '2026-11', '2026-11-15'),
              charge(2, '2026-10', '2026-10-15'),
              charge(1, '2026-09', '2026-09-15'),
            ],
          },
        ],
      },
    });
  });

  it('con inicio 10 dic 2026 tiene un cobro de diciembre pendiente', () => {
    const db = open();
    const contactId = seedContact(db);
    convert(db, contactId, seedPlan(db), '2026-12-10');
    expect(chargeSummary(db, contactId)).toEqual([
      [{ period: '2026-12', due_on: '2026-12-10', status: 'pendiente' }],
    ]);
  });

  it('muestra «pagado» y «anulado» según paid_on y voided_on, y el resto como antes', () => {
    const db = open();
    const contactId = seedContact(db);
    convert(db, contactId, seedPlan(db), '2026-09-15');
    db.prepare("UPDATE charges SET paid_on = '2026-09-20' WHERE period = '2026-09'").run();
    db.prepare("UPDATE charges SET voided_on = '2026-10-02' WHERE period = '2026-10'").run();
    expect(chargeSummary(db, contactId)).toEqual([
      [
        { period: '2026-11', due_on: '2026-11-15', status: 'vencido' },
        { period: '2026-10', due_on: '2026-10-15', status: 'anulado' },
        { period: '2026-09', due_on: '2026-09-15', status: 'pagado' },
      ],
    ]);
  });

  it('con inicio futuro sin cobros todavía devuelve la membresía con la lista vacía', () => {
    const db = open();
    const contactId = seedContact(db);
    convert(db, contactId, seedPlan(db), '2026-12-20');
    expect(chargeSummary(db, contactId)).toEqual([[]]);
  });

  it.each([
    ['2026-12-03', 'pendiente'],
    ['2026-12-04', 'pendiente'],
    ['2026-12-05', 'vencido'],
  ] as const)(
    'con hoy %s el cobro que vence el 4 dic está %s, igual que chargeStatus',
    (today, expected) => {
      const db = open();
      const contactId = seedContact(db);
      convert(db, contactId, seedPlan(db), TODAY);
      const charge = chargeSummary(db, contactId, today)[0]?.[0];
      expect(charge?.status).toBe(expected);
      expect(
        chargeStatus(
          { dueDate: '2026-12-04' as IsoDate, paidOn: null, voided: false },
          today as IsoDate,
        ),
      ).toEqual({ ok: true, value: expected });
    },
  );

  it('devuelve hoy aunque el contacto no tenga membresías', () => {
    const db = open();
    const contactId = seedContact(db);
    expect(list(db, { contactId }, '2027-01-31')).toEqual({
      ok: true,
      value: { today: '2027-01-31', memberships: [] },
    });
  });

  it('con varias membresías muestra primero la de inicio más reciente y cada una con sus cobros', () => {
    const db = open();
    const contactId = seedContact(db);
    const otherContactId = seedContact(db, 'Bruno Solís');
    const monthly = seedPlan(db);
    const quarterly = seedPlan(db, 'Trimestral', QUARTERLY_PRICE);
    convert(db, contactId, monthly, '2026-10-20');
    db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run('contactado', contactId);
    convert(db, contactId, quarterly, '2026-12-10');
    convert(db, otherContactId, monthly, '2026-11-01');
    const result = list(db, { contactId });
    if (!result.ok) throw new Error('la lectura de prueba falló');
    expect(
      result.value.memberships.map(({ plan_name, start_on, price_cents }) => ({
        plan_name,
        start_on,
        price_cents,
      })),
    ).toEqual([
      { plan_name: 'Trimestral', start_on: '2026-12-10', price_cents: QUARTERLY_PRICE },
      { plan_name: 'Mensual', start_on: '2026-10-20', price_cents: MONTHLY_PRICE },
    ]);
    expect(chargeSummary(db, contactId)).toEqual([
      [{ period: '2026-12', due_on: '2026-12-10', status: 'pendiente' }],
      [
        { period: '2026-11', due_on: '2026-11-20', status: 'vencido' },
        { period: '2026-10', due_on: '2026-10-20', status: 'vencido' },
      ],
    ]);
  });

  it('funciona con la base de solo lectura y no escribe nada', () => {
    const writable = open();
    const contactId = seedContact(writable);
    convert(writable, contactId, seedPlan(writable), '2026-09-15');
    writable.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    expect(list(readOnly, { contactId })).toMatchObject({
      ok: true,
      value: { memberships: [{ charges: [{}, {}, {}] }] },
    });
  });
});

describe('dato inválido o faltante', () => {
  it.each([
    ['cero', { contactId: 0 }],
    ['negativo', { contactId: -1 }],
    ['decimal', { contactId: 1.5 }],
    ['texto', { contactId: '1' }],
    ['nulo', { contactId: null }],
    ['ausente', {}],
    ['sin objeto', undefined],
    ['heredado', Object.create({ contactId: 1 })],
  ])('con un identificador %s dice «identificador no válido»', (_label, input) => {
    const db = open();
    seedContact(db);
    expect(list(db, input)).toEqual({
      ok: false,
      errors: [
        { code: 'contact-id-invalid', message: 'El identificador del contacto no es válido.' },
      ],
    });
  });

  it('con un contacto que no existe dice «contacto no encontrado»', () => {
    const db = open();
    expect(list(db, { contactId: 999 })).toEqual({
      ok: false,
      errors: [{ code: 'contact-not-found', message: 'No se encontró el contacto.' }],
    });
  });

  it('un lead sin membresías devuelve la lista vacía', () => {
    const db = open();
    const contactId = seedContact(db);
    expect(list(db, { contactId })).toEqual({ ok: true, value: { today: TODAY, memberships: [] } });
  });

  it('con la fecha de la computadora inválida no devuelve estados', () => {
    const db = open();
    const contactId = seedContact(db);
    expect(list(db, { contactId }, 'no-es-fecha')).toMatchObject({
      ok: false,
      errors: [{ code: 'today-invalid' }],
    });
  });
});

describe('falla', () => {
  it('con la base cerrada devuelve ok: false con un mensaje claro y sin rutas', () => {
    const db = open();
    const contactId = seedContact(db);
    db.close();
    const result = list(db, { contactId });
    expect(result).toEqual(LOAD_FAILED);
    expect(JSON.stringify(result)).not.toContain(folder);
  });

  it('con la base bloqueada al leer los cobros no devuelve montos a medias', () => {
    const db = open();
    const contactId = seedContact(db);
    convert(db, contactId, seedPlan(db), '2026-09-15');
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/FROM charges/i.test(sql)) {
        throw new Database.SqliteError('database is locked', 'SQLITE_BUSY');
      }
      return originalPrepare(sql);
    });
    expect(list(db, { contactId })).toEqual(LOAD_FAILED);
  });
});
