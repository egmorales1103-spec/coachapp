import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateMissingCharges } from '../src/main/charge-generation/generate';
import { listChargesHandler } from '../src/main/charges/list';
import { createContactHandler } from '../src/main/contacts/handlers';
import { openDatabase } from '../src/main/db/open';
import {
  FICTITIOUS_DATABASE_FILE,
  FictitiousDataError,
  loadFictitiousData,
  openFictitiousDatabase,
  shouldLoadFictitiousData,
} from '../src/main/dev/fictitious-data';
import { listPendingFollowUpsHandler } from '../src/main/follow-ups/handlers';
import type { ChargeFilter } from '../src/shared/charge-list';
import { fail } from '../src/shared/result';

const forcedConversionFailure = vi.hoisted(() => ({ enabled: false }));
const forcedRejection = vi.hoisted(() => ({ handler: null as string | null }));

vi.mock('../src/main/memberships/handlers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/memberships/handlers')>();
  return {
    ...actual,
    convertToClientHandler: (...args: Parameters<typeof actual.convertToClientHandler>) =>
      forcedConversionFailure.enabled
        ? fail('rule-changed', 'Una regla cambió.')
        : actual.convertToClientHandler(...args),
  };
});

vi.mock('../src/main/charges/handlers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/charges/handlers')>();
  const rejectable =
    (name: 'payChargeHandler' | 'voidPaymentHandler' | 'voidChargeHandler') =>
    (...args: Parameters<typeof actual.payChargeHandler>) =>
      forcedRejection.handler === name
        ? fail('rule-changed', 'Una regla cambió.')
        : actual[name](...args);
  return {
    ...actual,
    payChargeHandler: rejectable('payChargeHandler'),
    voidPaymentHandler: rejectable('voidPaymentHandler'),
    voidChargeHandler: rejectable('voidChargeHandler'),
  };
});

vi.mock('../src/main/memberships/closing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/memberships/closing')>();
  return {
    ...actual,
    previewCloseHandler: (...args: Parameters<typeof actual.previewCloseHandler>) =>
      forcedRejection.handler === 'previewCloseHandler'
        ? fail('rule-changed', 'Una regla cambió.')
        : actual.previewCloseHandler(...args),
    closeMembershipHandler: (...args: Parameters<typeof actual.closeMembershipHandler>) =>
      forcedRejection.handler === 'closeMembershipHandler'
        ? fail('rule-changed', 'Una regla cambió.')
        : actual.closeMembershipHandler(...args),
  };
});

const TODAY = '2026-12-07';
const LOAD_DAY = '2026-09-07';
const today = () => TODAY;

let folder: string;
let opened: Database.Database[];

const track = <T extends Database.Database>(db: T): T => {
  opened.push(db);
  return db;
};

const FILE_PROBLEM_MESSAGE =
  'No se pudo recrear datos-ficticios.db: el archivo está abierto en otro programa o la carpeta no deja escribir. No se tocó datos.db.';

const fictitiousPath = () => join(folder, FICTITIOUS_DATABASE_FILE);

const loadInFolder = (target: string = folder, clock: () => string = today) =>
  track(openFictitiousDatabase(target, clock));

const readOnly = (path: string) => track(new Database(path, { readonly: true }));

const USER_TABLES = [
  'plans',
  'contacts',
  'contact_stage_changes',
  'follow_ups',
  'memberships',
  'charges',
  'charge_events',
] as const;

const countOf = (db: Database.Database, table: (typeof USER_TABLES)[number]) =>
  db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();

const counts = (db: Database.Database) =>
  Object.fromEntries(USER_TABLES.map((table) => [table, countOf(db, table)]));

const EMPTY_COUNTS = Object.fromEntries(USER_TABLES.map((table) => [table, 0]));

const withoutIds = (db: Database.Database) =>
  Object.fromEntries(
    USER_TABLES.map((table) => [
      table,
      db
        .prepare(`SELECT * FROM ${table} ORDER BY id`)
        .all()
        .map((row) => {
          const { id: _id, ...rest } = row as Record<string, unknown>;
          return rest;
        }),
    ]),
  );

const plans = (db: Database.Database) =>
  db.prepare('SELECT name, price_cents, currency, deactivated_on FROM plans ORDER BY id').all();

const contacts = (db: Database.Database) =>
  db.prepare('SELECT name, stage, phone FROM contacts ORDER BY id').all();

const stageHistory = (db: Database.Database) =>
  db
    .prepare(
      `SELECT c.name, h.from_stage, h.to_stage, h.changed_on
       FROM contact_stage_changes h JOIN contacts c ON c.id = h.contact_id ORDER BY h.id`,
    )
    .all();

const followUps = (db: Database.Database) =>
  db
    .prepare(
      `SELECT c.name, f.due_on, f.done_on
       FROM follow_ups f JOIN contacts c ON c.id = f.contact_id ORDER BY f.id`,
    )
    .all();

const memberships = (db: Database.Database) =>
  db
    .prepare(
      `SELECT c.name, p.name AS plan, m.start_on, m.day_of_month, m.price_cents, m.currency
       FROM memberships m JOIN contacts c ON c.id = m.contact_id JOIN plans p ON p.id = m.plan_id
       ORDER BY m.id`,
    )
    .all();

const chargesOf = (db: Database.Database, contactName: string) =>
  db
    .prepare(
      `SELECT ch.period, ch.due_on, ch.amount_cents, ch.currency
       FROM charges ch JOIN memberships m ON m.id = ch.membership_id
       JOIN contacts c ON c.id = m.contact_id
       WHERE c.name = ? ORDER BY ch.period`,
    )
    .all(contactName);

const monthly = (period: string, dueOn: string) => ({
  period,
  due_on: dueOn,
  amount_cents: 2_500_000,
  currency: 'CRC',
});

const DAY_31_CHARGES_BY_HAND = [
  monthly('2026-01', '2026-01-31'),
  monthly('2026-02', '2026-02-28'),
  monthly('2026-03', '2026-03-31'),
  monthly('2026-04', '2026-04-30'),
  monthly('2026-05', '2026-05-31'),
  monthly('2026-06', '2026-06-30'),
  monthly('2026-07', '2026-07-31'),
  monthly('2026-08', '2026-08-31'),
  monthly('2026-09', '2026-09-30'),
  monthly('2026-10', '2026-10-31'),
  monthly('2026-11', '2026-11-30'),
];

const lastSeenOn = (db: Database.Database) =>
  db.prepare('SELECT last_seen_on FROM app_state').pluck().get();

const loadAndOpen = (clock: () => string = today) => {
  const db = loadInFolder(folder, clock);
  const report = generateMissingCharges(db, clock);
  return { db, report };
};

const listed = (db: Database.Database, filter: ChargeFilter, clock: () => string = today) => {
  const list = listChargesHandler(db, { filter }, clock);
  if (!list.ok) throw new Error('no se pudieron listar los cobros');
  return list.value;
};

const totalsOf = (db: Database.Database, filter: ChargeFilter) => {
  const { count, totalCents } = listed(db, filter);
  return { count, totalCents };
};

const TOTALS_BY_HAND: [ChargeFilter, number, number][] = [
  ['por-cobrar', 21, 58_500_000],
  ['vencido', 19, 52_000_000],
  ['pagado', 3, 9_000_000],
  ['anulado', 1, 4_000_000],
  ['todos', 25, 71_500_000],
];

const catchError = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('se esperaba un error');
};

const createManualTestingDatabase = () => {
  const manualPath = join(folder, 'datos.db');
  const manual = openDatabase(manualPath);
  const created = createContactHandler(manual, { name: 'Contacto de prueba manual' }, today);
  if (!created.ok) throw new Error('no se creó el contacto de prueba manual');
  manual.close();
  return { manualPath, bytesBefore: readFileSync(manualPath) };
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-ficticio-'));
  opened = [];
  forcedConversionFailure.enabled = false;
  forcedRejection.handler = null;
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('shouldLoadFictitiousData', () => {
  it.each<[boolean, string | undefined, boolean]>([
    [false, '1', true],
    [false, undefined, false],
    [false, '', false],
    [false, '0', false],
    [false, 'false', false],
    [false, 'true', false],
    [false, ' 1', false],
    [false, '1 ', false],
    [false, 'sí', false],
    [false, '01', false],
    [true, '1', false],
    [true, undefined, false],
    [true, '', false],
    [true, '0', false],
    [true, 'true', false],
  ])('instalada=%s y señal=%j devuelve %s', (isPackaged, signal, expected) => {
    const env = signal === undefined ? {} : { COACHDESK_DATOS_FICTICIOS: signal };
    expect(shouldLoadFictitiousData({ isPackaged, env })).toBe(expected);
  });

  it('no mira otras variables parecidas', () => {
    const env = { coachdesk_datos_ficticios: '1', COACHDESK_DATOS_FICTICIO: '1' };
    expect(shouldLoadFictitiousData({ isPackaged: false, env })).toBe(false);
  });
});

describe('transacciones anidadas', () => {
  it('lo que guardan los manejadores dentro de una transacción externa se deshace con ella', () => {
    const db = track(openDatabase(join(folder, 'anidada.db')));
    const outer = db.transaction(() => {
      const created = createContactHandler(db, { name: 'Persona anidada' }, today);
      expect(created.ok).toBe(true);
      throw new Error('deshacer');
    });
    expect(() => outer.immediate()).toThrow('deshacer');
    expect(countOf(db, 'contacts')).toBe(0);
  });
});

describe('loadFictitiousData, caso normal', () => {
  it('carga exactamente el conjunto de la ficha con hoy = 2026-12-07', () => {
    const db = loadInFolder();
    expect(counts(db)).toEqual({
      plans: 3,
      contacts: 12,
      contact_stage_changes: 11,
      follow_ups: 3,
      memberships: 5,
      charges: 16,
      charge_events: 6,
    });
    expect(lastSeenOn(db)).toBe(LOAD_DAY);
    expect(plans(db)).toEqual([
      { name: 'Mensual', price_cents: 2_500_000, currency: 'CRC', deactivated_on: null },
      { name: 'Pareja', price_cents: 4_000_000, currency: 'CRC', deactivated_on: null },
      { name: 'Promo 2025', price_cents: 1_800_000, currency: 'CRC', deactivated_on: LOAD_DAY },
    ]);
    expect(contacts(db)).toEqual([
      { name: 'Lucía Ficticia Mora', stage: 'lead', phone: null },
      { name: 'Andrés Ficticio Solís', stage: 'contactado', phone: '+50610000002' },
      { name: 'Carmen Ficticia Rojas', stage: 'negociando', phone: '+50610000003' },
      { name: 'Diego Ficticio Vargas', stage: 'lead', phone: '+50610000004' },
      { name: 'Elena Ficticia Castro', stage: 'perdido', phone: '+50610000005' },
      { name: 'Felipe Ficticio Jiménez', stage: 'contactado', phone: '+50610000006' },
      { name: 'Gabriela Ficticia Núñez', stage: 'cliente', phone: '+50610000007' },
      { name: 'Hugo Ficticio Araya', stage: 'cliente', phone: '+50610000008' },
      { name: 'Irene Ficticia Salas', stage: 'cliente', phone: '+50610000009' },
      { name: 'Javier Ficticio Quesada', stage: 'ex_cliente', phone: '+50610000010' },
      { name: 'Karla Ficticia Brenes', stage: 'cliente', phone: null },
      { name: 'Mario Ficticio León', stage: 'lead', phone: '+50610000012' },
    ]);
    const change = (name: string, from: string, to: string) => ({
      name,
      from_stage: from,
      to_stage: to,
      changed_on: LOAD_DAY,
    });
    expect(stageHistory(db)).toEqual([
      change('Andrés Ficticio Solís', 'lead', 'contactado'),
      change('Carmen Ficticia Rojas', 'lead', 'negociando'),
      change('Elena Ficticia Castro', 'lead', 'perdido'),
      change('Felipe Ficticio Jiménez', 'lead', 'perdido'),
      change('Felipe Ficticio Jiménez', 'perdido', 'contactado'),
      change('Gabriela Ficticia Núñez', 'lead', 'cliente'),
      change('Hugo Ficticio Araya', 'lead', 'cliente'),
      change('Irene Ficticia Salas', 'lead', 'cliente'),
      change('Javier Ficticio Quesada', 'lead', 'cliente'),
      change('Javier Ficticio Quesada', 'cliente', 'ex_cliente'),
      change('Karla Ficticia Brenes', 'lead', 'cliente'),
    ]);
    expect(followUps(db)).toEqual([
      { name: 'Andrés Ficticio Solís', due_on: '2026-12-04', done_on: null },
      { name: 'Carmen Ficticia Rojas', due_on: '2026-12-07', done_on: null },
      { name: 'Diego Ficticio Vargas', due_on: '2026-12-12', done_on: null },
    ]);
    expect(memberships(db)).toEqual([
      {
        name: 'Gabriela Ficticia Núñez',
        plan: 'Mensual',
        start_on: '2026-01-31',
        day_of_month: 31,
        price_cents: 2_500_000,
        currency: 'CRC',
      },
      {
        name: 'Hugo Ficticio Araya',
        plan: 'Pareja',
        start_on: LOAD_DAY,
        day_of_month: 7,
        price_cents: 4_000_000,
        currency: 'CRC',
      },
      {
        name: 'Irene Ficticia Salas',
        plan: 'Mensual',
        start_on: '2026-07-07',
        day_of_month: 7,
        price_cents: 2_500_000,
        currency: 'CRC',
      },
      {
        name: 'Javier Ficticio Quesada',
        plan: 'Pareja',
        start_on: '2026-08-07',
        day_of_month: 7,
        price_cents: 4_000_000,
        currency: 'CRC',
      },
      {
        name: 'Karla Ficticia Brenes',
        plan: 'Mensual',
        start_on: '2026-08-07',
        day_of_month: 7,
        price_cents: 2_500_000,
        currency: 'CRC',
      },
    ]);
    expect(chargesOf(db, 'Gabriela Ficticia Núñez')).toEqual(DAY_31_CHARGES_BY_HAND.slice(0, 8));
    expect(chargesOf(db, 'Hugo Ficticio Araya')).toEqual([
      { period: '2026-09', due_on: LOAD_DAY, amount_cents: 4_000_000, currency: 'CRC' },
    ]);
  });

  it('un solo lead se crea con el hoy real y el resto tres meses antes', () => {
    const db = loadInFolder();
    expect(
      db.prepare('SELECT name, created_on FROM contacts WHERE created_on <> ?').all(LOAD_DAY),
    ).toEqual([{ name: 'Mario Ficticio León', created_on: TODAY }]);
  });

  it('el cobro más antiguo de Gabriela queda pagado con fecha de hoy', () => {
    const { db } = loadAndOpen();
    const paidToday = listed(db, 'pagado').charges.filter(({ paid_on }) => paid_on === TODAY);
    expect(
      paidToday.map(({ contact_name, period, amount_cents }) => ({
        contact_name,
        period,
        amount_cents,
      })),
    ).toEqual([
      { contact_name: 'Gabriela Ficticia Núñez', period: '2026-01', amount_cents: 2_500_000 },
    ]);
  });

  it('abrir el mismo día de la carga no crea cobros que la conversión ya creó', () => {
    const db = loadInFolder();
    const report = generateMissingCharges(db, () => LOAD_DAY);
    expect(report).toMatchObject({ outcome: 'generated', generated: [], skipped: [] });
    expect(countOf(db, 'charges')).toBe(16);
  });

  it('al abrir con hoy se generan los tres meses sin abrir, sin duplicar al repetir', () => {
    const { db, report } = loadAndOpen();
    expect(report).toMatchObject({ outcome: 'generated', lastSeenOn: LOAD_DAY, skipped: [] });
    expect(report.generated.map(({ chargeCount }) => chargeCount)).toEqual([3, 3, 3]);
    expect(chargesOf(db, 'Gabriela Ficticia Núñez')).toEqual(DAY_31_CHARGES_BY_HAND);
    expect(lastSeenOn(db)).toBe(TODAY);
    expect(generateMissingCharges(db, today).generated).toEqual([]);
    expect(countOf(db, 'charges')).toBe(25);
  });

  it.each(TOTALS_BY_HAND)(
    'el filtro %s devuelve %i cobros por %i céntimos, calculados a mano',
    (filter, count, totalCents) => {
      const { db } = loadAndOpen();
      expect(totalsOf(db, filter)).toEqual({ count, totalCents });
    },
  );

  it('hay cobros pendientes y uno con el pago anulado que vuelve a vencido', () => {
    const { db } = loadAndOpen();
    const pending = listed(db, 'todos').charges.filter(({ status }) => status === 'pendiente');
    expect(pending.map(({ contact_name, due_on }) => ({ contact_name, due_on }))).toEqual(
      expect.arrayContaining([
        { contact_name: 'Hugo Ficticio Araya', due_on: TODAY },
        { contact_name: 'Karla Ficticia Brenes', due_on: TODAY },
      ]),
    );
    expect(pending).toHaveLength(2);
    const paymentVoided = db
      .prepare("SELECT charge_id FROM charge_events WHERE kind = 'payment_voided'")
      .pluck()
      .all();
    const reopened = listed(db, 'vencido').charges.filter(({ id }) => paymentVoided.includes(id));
    expect(reopened.map(({ contact_name, period }) => ({ contact_name, period }))).toEqual([
      { contact_name: 'Karla Ficticia Brenes', period: '2026-08' },
    ]);
  });

  it('la membresía cerrada con deuda sigue en por cobrar con la marca de cerrada', () => {
    const { db } = loadAndOpen();
    const closed = listed(db, 'por-cobrar').charges.filter(
      ({ membership_closed_on }) => membership_closed_on !== null,
    );
    expect(
      closed.map(({ contact_name, period, status, membership_closed_on }) => ({
        contact_name,
        period,
        status,
        membership_closed_on,
      })),
    ).toEqual(
      ['2026-08', '2026-09'].map((period) => ({
        contact_name: 'Irene Ficticia Salas',
        period,
        status: 'vencido',
        membership_closed_on: LOAD_DAY,
      })),
    );
  });

  it.each(['2026-12-31', '2027-01-01', '2027-05-29', '2027-05-31', '2027-07-31', '2028-02-29'])(
    'con hoy = %s cada filtro tiene cobros y hay pendientes',
    (day) => {
      const clock = () => day;
      const { db, report } = loadAndOpen(clock);
      expect(report.outcome).toBe('generated');
      for (const [filter] of TOTALS_BY_HAND) {
        expect(listed(db, filter, clock).count).toBeGreaterThan(0);
      }
      expect(listed(db, 'por-cobrar', clock).count).toBeGreaterThan(
        listed(db, 'vencido', clock).count,
      );
    },
  );

  it('el seguimiento atrasado sigue atrasado y el de hoy sigue siendo de hoy con otra fecha', () => {
    const otherDay = '2027-03-15';
    const db = loadInFolder(folder, () => otherDay);
    const pending = listPendingFollowUpsHandler(db, () => otherDay);
    if (!pending.ok) throw new Error('no se pudieron leer los seguimientos');
    expect(pending.value.items.map(({ due_on, overdue }) => ({ due_on, overdue }))).toEqual([
      { due_on: '2027-03-12', overdue: true },
      { due_on: '2027-03-15', overdue: false },
      { due_on: '2027-03-20', overdue: false },
    ]);
  });

  it('dos cargas en bases nuevas con el mismo hoy dan el mismo contenido salvo los id', () => {
    const secondFolder = mkdtempSync(join(tmpdir(), 'coachdesk-ficticio-'));
    try {
      const first = withoutIds(loadInFolder());
      const second = withoutIds(loadInFolder(secondFolder));
      expect(second).toEqual(first);
    } finally {
      for (const db of opened) if (db.open) db.close();
      rmSync(secondFolder, { recursive: true, force: true });
    }
  });

  it('arrancar dos veces seguidas con la señal deja el mismo conjunto, no el doble', () => {
    const first = loadInFolder();
    const firstContent = withoutIds(first);
    first.close();
    const second = loadInFolder();
    expect(withoutIds(second)).toEqual(firstContent);
    expect(countOf(second, 'contacts')).toBe(12);
  });

  it('no toca datos.db de la misma carpeta', () => {
    const { manualPath, bytesBefore } = createManualTestingDatabase();
    loadInFolder().close();
    expect(readFileSync(manualPath)).toEqual(bytesBefore);
    expect(contacts(readOnly(manualPath))).toEqual([
      { name: 'Contacto de prueba manual', stage: 'lead', phone: null },
    ]);
  });

  it('el módulo no escribe SQL propio: todo pasa por los manejadores', () => {
    const source = readFileSync(join('src', 'main', 'dev', 'fictitious-data.ts'), 'utf8');
    expect(source).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
    expect(source).not.toMatch(/\.(prepare|exec)\(/);
  });
});

describe('loadFictitiousData, dato inválido o falla a mitad', () => {
  it('si un manejador devuelve ok: false, dice qué pieza falló y no deja nada del conjunto', () => {
    forcedConversionFailure.enabled = true;
    const error = catchError(() => loadInFolder());
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toContain(
      'falló «convertir a cliente de Gabriela Ficticia Núñez» (rule-changed)',
    );
    expect(counts(readOnly(fictitiousPath()))).toEqual(EMPTY_COUNTS);
  });

  it.each([
    ['payChargeHandler', 'registrar un pago de Gabriela Ficticia Núñez'],
    ['voidChargeHandler', 'anular un cobro de Javier Ficticio Quesada'],
    ['voidPaymentHandler', 'anular un pago de Karla Ficticia Brenes'],
    ['previewCloseHandler', 'calcular el cierre de Irene Ficticia Salas'],
    ['closeMembershipHandler', 'cerrar la membresía de Irene Ficticia Salas'],
  ])('si %s rechaza una pieza, dice cuál y no deja nada', (handler, piece) => {
    forcedRejection.handler = handler;
    const error = catchError(() => loadInFolder());
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toContain(`falló «${piece}» (rule-changed)`);
    expect(counts(readOnly(fictitiousPath()))).toEqual(EMPTY_COUNTS);
  });

  it('con un hoy inválido no carga nada y lo dice', () => {
    const db = track(openDatabase(join(folder, 'reloj.db')));
    const error = catchError(() => loadFictitiousData(db, () => '2026-02-30'));
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toContain('leer la fecha de hoy');
    expect(counts(db)).toEqual(EMPTY_COUNTS);
  });

  it('una carga que falla después de un conjunto bueno no deja el anterior ni uno a medias', () => {
    loadInFolder().close();
    forcedConversionFailure.enabled = true;
    expect(catchError(() => loadInFolder())).toBeInstanceOf(FictitiousDataError);
    expect(counts(readOnly(fictitiousPath()))).toEqual(EMPTY_COUNTS);
  });
});

describe('loadFictitiousData, archivo o disco con problemas', () => {
  it('disco lleno a mitad de la carga: no queda nada a medias', () => {
    const db = track(openDatabase(join(folder, 'lleno.db')));
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/^\s*INSERT\s+INTO\s+charges/i.test(sql)) {
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      }
      return originalPrepare(sql);
    });
    const error = catchError(() => loadFictitiousData(db, today));
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toContain('convertir a cliente de Gabriela Ficticia Núñez');
    vi.restoreAllMocks();
    expect(counts(db)).toEqual(EMPTY_COUNTS);
  });

  it('disco lleno al anotar la última apertura: no queda nada a medias', () => {
    const db = track(openDatabase(join(folder, 'lleno-al-final.db')));
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (/^\s*UPDATE\s+app_state/i.test(sql)) {
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      }
      return originalPrepare(sql);
    });
    const error = catchError(() => loadFictitiousData(db, today));
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toContain('anotar la última apertura');
    vi.restoreAllMocks();
    expect(counts(db)).toEqual(EMPTY_COUNTS);
    expect(lastSeenOn(db)).toBeNull();
  });

  it('archivo ficticio bloqueado por otra instancia: error de arranque claro y datos.db intacto', () => {
    const { manualPath, bytesBefore } = createManualTestingDatabase();
    loadInFolder().close();
    const otherInstance = track(new Database(fictitiousPath()));
    otherInstance.exec('BEGIN EXCLUSIVE');
    const error = catchError(() => loadInFolder());
    expect(error).toBeInstanceOf(FictitiousDataError);
    expect((error as Error).message).toBe(FILE_PROBLEM_MESSAGE);
    otherInstance.exec('ROLLBACK');
    otherInstance.close();
    expect(countOf(readOnly(fictitiousPath()), 'contacts')).toBe(12);
    expect(readFileSync(manualPath)).toEqual(bytesBefore);
  });

  it.runIf(process.platform === 'win32')(
    'carpeta de solo lectura: error de arranque claro y datos.db intacto',
    () => {
      const { manualPath, bytesBefore } = createManualTestingDatabase();
      const everyone = '*S-1-1-0';
      execFileSync('icacls', [folder, '/deny', `${everyone}:(OI)(CI)(W,D,DC)`], {
        stdio: 'ignore',
      });
      try {
        const error = catchError(() => loadInFolder());
        expect(error).toBeInstanceOf(FictitiousDataError);
        expect((error as Error).message).toBe(FILE_PROBLEM_MESSAGE);
        expect(existsSync(fictitiousPath())).toBe(false);
      } finally {
        execFileSync('icacls', [folder, '/remove:d', everyone], { stdio: 'ignore' });
      }
      expect(readFileSync(manualPath)).toEqual(bytesBefore);
    },
  );

  it('un -wal y un -shm de una sesión cortada con otro hoy no se mezclan con el conjunto nuevo', () => {
    const interrupted = loadInFolder(folder, () => '2027-06-15');
    const staleWal = readFileSync(`${fictitiousPath()}-wal`);
    const staleShm = readFileSync(`${fictitiousPath()}-shm`);
    interrupted.close();
    writeFileSync(`${fictitiousPath()}-wal`, staleWal);
    writeFileSync(`${fictitiousPath()}-shm`, staleShm);
    const reloaded = withoutIds(loadInFolder());
    const cleanFolder = mkdtempSync(join(tmpdir(), 'coachdesk-ficticio-'));
    try {
      expect(reloaded).toEqual(withoutIds(loadInFolder(cleanFolder)));
    } finally {
      for (const db of opened) if (db.open) db.close();
      rmSync(cleanFolder, { recursive: true, force: true });
    }
  });
});
