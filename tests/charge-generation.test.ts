import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateChargesAndKeepReport,
  generateMissingCharges,
  latestChargeGenerationReport,
} from '../src/main/charge-generation/generate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { openFictitiousDatabase } from '../src/main/dev/fictitious-data';
import { CLOCK_BEHIND_WARNING } from '../src/shared/rules';
import { type LockMode, startLockHolder } from './support/lock-holder';
import { openTestDatabase } from './support/test-database';

type Row = Record<string, unknown>;

const LOCK_MODES: LockMode[] = ['IMMEDIATE', 'EXCLUSIVE'];
const PLAN_PRICE_CENTS = 3000000;
const MEMBERSHIP_PRICE_CENTS = 2500000;
const GENERATION_FAILED_MESSAGE =
  'No se pudieron generar los cobros pendientes y no se guardó ninguno. Se va a intentar de nuevo en un minuto; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.';

let folder: string;
let opened: Database.Database[];

const track = <T extends Database.Database>(db: T): T => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());
const openOnDisk = (): AppDatabase => track(openDatabase(join(folder, 'datos.db')));
const on = (date: string) => () => date;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-generation-'));
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

function insert(db: Database.Database, table: string, row: Row): number {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`;
  return Number(db.prepare(sql).run(...Object.values(row)).lastInsertRowid);
}

let planCounter = 0;

function insertMembership(db: Database.Database, row: Row = {}): number {
  planCounter += 1;
  const contactId = insert(db, 'contacts', { name: 'Ana Pérez', created_on: '2026-12-01' });
  const planId = insert(db, 'plans', {
    name: `Mensual ${planCounter}`,
    price_cents: PLAN_PRICE_CENTS,
    currency: 'CRC',
    created_on: '2026-12-01',
  });
  return insert(db, 'memberships', {
    contact_id: contactId,
    plan_id: planId,
    start_on: '2027-01-15',
    day_of_month: 15,
    price_cents: MEMBERSHIP_PRICE_CENTS,
    currency: 'CRC',
    created_on: '2026-12-01',
    ...row,
  });
}

function insertCharge(db: Database.Database, membershipId: number, period: string, row: Row = {}) {
  return insert(db, 'charges', {
    membership_id: membershipId,
    period,
    due_on: `${period}-15`,
    amount_cents: MEMBERSHIP_PRICE_CENTS,
    currency: 'CRC',
    created_on: '2026-12-01',
    ...row,
  });
}

const chargesOf = (db: Database.Database, membershipId: number) =>
  db
    .prepare(
      'SELECT period, due_on, amount_cents, currency, created_on, paid_on, voided_on FROM charges WHERE membership_id = ? ORDER BY period',
    )
    .all(membershipId);

const periodsOf = (db: Database.Database, membershipId: number) =>
  db
    .prepare('SELECT period FROM charges WHERE membership_id = ? ORDER BY period')
    .pluck()
    .all(membershipId);

const countCharges = (db: Database.Database) =>
  db.prepare('SELECT COUNT(*) FROM charges').pluck().get();

const lastSeenOn = (db: Database.Database) =>
  db.prepare('SELECT last_seen_on FROM app_state WHERE id = 1').pluck().get();

const setLastSeenOn = (db: Database.Database, value: string | null) =>
  db.prepare('UPDATE app_state SET last_seen_on = ? WHERE id = 1').run(value);

describe('generateMissingCharges, caso normal', () => {
  it('crea los meses que faltan con el precio de la membresía y el día 31 ajustado al mes', () => {
    const db = open();
    const membershipId = insertMembership(db, { start_on: '2027-12-31', day_of_month: 31 });
    insertCharge(db, membershipId, '2027-12', { due_on: '2027-12-31' });

    const report = generateMissingCharges(db, on('2028-04-10'));

    expect(report).toEqual({
      today: '2028-04-10',
      outcome: 'generated',
      lastSeenOn: null,
      generated: [{ membershipId, chargeCount: 3 }],
      skipped: [],
      problem: null,
      errorCode: null,
    });
    const created = { amount_cents: MEMBERSHIP_PRICE_CENTS, currency: 'CRC' };
    const fresh = { ...created, created_on: '2028-04-10', paid_on: null, voided_on: null };
    expect(chargesOf(db, membershipId)).toEqual([
      {
        ...created,
        period: '2027-12',
        due_on: '2027-12-31',
        created_on: '2026-12-01',
        paid_on: null,
        voided_on: null,
      },
      { ...fresh, period: '2028-01', due_on: '2028-01-31' },
      { ...fresh, period: '2028-02', due_on: '2028-02-29' },
      { ...fresh, period: '2028-03', due_on: '2028-03-31' },
    ]);
  });

  it('en un año no bisiesto el día 31 de febrero queda en el 28', () => {
    const db = open();
    const membershipId = insertMembership(db, { start_on: '2027-01-31', day_of_month: 31 });
    insertCharge(db, membershipId, '2027-01', { due_on: '2027-01-31' });
    generateMissingCharges(db, on('2027-02-21'));
    expect(chargesOf(db, membershipId)).toContainEqual(
      expect.objectContaining({ period: '2027-02', due_on: '2027-02-28' }),
    );
  });

  it('abrir dos veces el mismo día y al día siguiente no crea cobros nuevos', () => {
    const db = open();
    const membershipId = insertMembership(db);
    generateMissingCharges(db, on('2027-04-10'));
    const afterFirst = countCharges(db);
    expect(afterFirst).toBe(4);

    const second = generateMissingCharges(db, on('2027-04-10'));
    const nextDay = generateMissingCharges(db, on('2027-04-11'));

    expect(second.generated).toEqual([]);
    expect(nextDay.generated).toEqual([]);
    expect(countCharges(db)).toBe(afterFirst);
    expect(periodsOf(db, membershipId)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04']);
  });

  it('crea el cobro exactamente 7 días antes de la fecha límite, no 8', () => {
    const db = open();
    const membershipId = insertMembership(db);
    insertCharge(db, membershipId, '2027-01');

    generateMissingCharges(db, on('2027-02-07'));
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);

    generateMissingCharges(db, on('2027-02-08'));
    expect(periodsOf(db, membershipId)).toEqual(['2027-01', '2027-02']);
  });

  it.each([
    ['anulado', { voided_on: '2027-02-20' }],
    ['pagado', { paid_on: '2027-02-20' }],
  ])('un cobro %s ocupa su periodo y no se vuelve a crear', (_label, state) => {
    const db = open();
    const membershipId = insertMembership(db);
    insertCharge(db, membershipId, '2027-01');
    insertCharge(db, membershipId, '2027-02', state);

    const report = generateMissingCharges(db, on('2027-03-10'));

    expect(report.generated).toEqual([{ membershipId, chargeCount: 1 }]);
    expect(chargesOf(db, membershipId)).toEqual([
      expect.objectContaining({ period: '2027-01' }),
      expect.objectContaining({ period: '2027-02', ...state }),
      expect.objectContaining({ period: '2027-03', created_on: '2027-03-10' }),
    ]);
  });

  it('una membresía cerrada no recibe cobros nuevos', () => {
    const db = open();
    const membershipId = insertMembership(db, { closed_on: '2027-02-01' });
    insertCharge(db, membershipId, '2027-01');

    const report = generateMissingCharges(db, on('2027-06-10'));

    expect(report.generated).toEqual([]);
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);
  });

  it('una membresía con inicio futuro recibe el primero solo cuando faltan 7 días', () => {
    const db = open();
    const membershipId = insertMembership(db, { start_on: '2027-05-20', day_of_month: 20 });

    generateMissingCharges(db, on('2027-05-12'));
    expect(periodsOf(db, membershipId)).toEqual([]);

    generateMissingCharges(db, on('2027-05-13'));
    expect(chargesOf(db, membershipId)).toEqual([
      expect.objectContaining({ period: '2027-05', due_on: '2027-05-20' }),
    ]);
  });

  it('deja la última apertura en hoy también cuando no crea ningún cobro', () => {
    const db = open();
    expect(lastSeenOn(db)).toBeNull();
    const report = generateMissingCharges(db, on('2027-03-10'));
    expect(report.outcome).toBe('generated');
    expect(report.generated).toEqual([]);
    expect(lastSeenOn(db)).toBe('2027-03-10');
  });

  it('con la última apertura guardada genera normalmente y la informa', () => {
    const db = open();
    insertMembership(db);
    setLastSeenOn(db, '2027-01-20');
    const report = generateMissingCharges(db, on('2027-03-10'));
    expect(report.lastSeenOn).toBe('2027-01-20');
    expect(report.generated[0]?.chargeCount).toBe(3);
    expect(lastSeenOn(db)).toBe('2027-03-10');
  });

  it('con el conjunto ficticio no crea cobros que la conversión ya creó', () => {
    const db = track(openFictitiousDatabase(folder, on('2026-12-07')));
    const before = countCharges(db);
    expect(before).toBeGreaterThan(0);

    const report = generateMissingCharges(db, on('2026-09-07'));

    expect(report.outcome).toBe('generated');
    expect(report.generated).toEqual([]);
    expect(report.skipped).toEqual([]);
    expect(countCharges(db)).toBe(before);
  });
});

describe('generateMissingCharges, dato inválido o faltante', () => {
  it('omite las membresías incompletas, dice por qué y genera las demás', () => {
    const db = open();
    const complete = insertMembership(db);
    const oldStart = insertMembership(db, { start_on: '1999-12-15' });
    db.pragma('ignore_check_constraints = ON');
    const badDay = insertMembership(db, { day_of_month: 0 });
    const badCurrency = insertMembership(db, { currency: 'EUR' });
    db.pragma('ignore_check_constraints = OFF');

    const report = generateMissingCharges(db, on('2027-02-10'));

    expect(report.outcome).toBe('generated');
    expect(report.generated).toEqual([{ membershipId: complete, chargeCount: 2 }]);
    expect(report.skipped.map(({ membershipId }) => membershipId)).toEqual([
      oldStart,
      badDay,
      badCurrency,
    ]);
    expect(report.skipped.map(({ reasons }) => reasons.map(({ code }) => code))).toEqual([
      ['date-out-of-range'],
      ['day-invalid'],
      [expect.any(String)],
    ]);
    for (const skipped of [oldStart, badDay, badCurrency]) {
      expect(periodsOf(db, skipped)).toEqual([]);
    }
    const text = JSON.stringify(report);
    expect(text).not.toContain('Ana');
    expect(text).not.toContain(String(MEMBERSHIP_PRICE_CENTS));
    expect(lastSeenOn(db)).toBe('2027-02-10');
  });

  it.each([
    ['fuera de 2000–2100', '1999-01-01', false],
    ['que no es fecha', 'ayer', true],
  ])('una última apertura %s no genera nada y lo informa', (_label, stored, bypassChecks) => {
    const db = open();
    const membershipId = insertMembership(db);
    if (bypassChecks) db.pragma('ignore_check_constraints = ON');
    setLastSeenOn(db, stored);
    db.pragma('ignore_check_constraints = OFF');

    const report = generateMissingCharges(db, on('2027-03-10'));

    expect(report.outcome).toBe('failed');
    expect(report.problem?.code).toBe('last-seen-invalid');
    expect(periodsOf(db, membershipId)).toEqual([]);
    expect(lastSeenOn(db)).toBe(stored);
  });

  it('con el reloj retrocedido no crea nada, no mueve la última apertura y avisa', () => {
    const db = open();
    const membershipId = insertMembership(db);
    setLastSeenOn(db, '2027-05-01');

    const report = generateMissingCharges(db, on('2027-04-30'));

    expect(report).toEqual({
      today: '2027-04-30',
      outcome: 'clock-behind',
      lastSeenOn: '2027-05-01',
      generated: [],
      skipped: [],
      problem: { code: 'clock-behind', message: CLOCK_BEHIND_WARNING },
      errorCode: null,
    });
    expect(periodsOf(db, membershipId)).toEqual([]);
    expect(lastSeenOn(db)).toBe('2027-05-01');
  });

  it.each(['2027-02-30', 'hoy', ''])('con «hoy» ilegible (%j) no genera nada', (todayText) => {
    const db = open();
    const membershipId = insertMembership(db);

    const report = generateMissingCharges(db, on(todayText));

    expect(report.outcome).toBe('failed');
    expect(report.today).toBeNull();
    expect(report.problem?.code).toBe('today-invalid');
    expect(periodsOf(db, membershipId)).toEqual([]);
    expect(lastSeenOn(db)).toBeNull();
  });
});

describe('generateMissingCharges, archivo o disco con problemas', () => {
  const failWhen = (db: AppDatabase, shouldFail: (sql: string) => boolean) => {
    const originalPrepare = db.prepare.bind(db);
    return vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (shouldFail(sql))
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      return originalPrepare(sql);
    });
  };

  it.each(LOCK_MODES)(
    'con el archivo bloqueado (BEGIN %s) no deja nada a medias y al reabrir genera todo',
    (mode) => {
      const db = openOnDisk();
      const membershipId = insertMembership(db);
      const other = track(new Database(join(folder, 'datos.db')));
      other.exec(`BEGIN ${mode}`);

      const report = generateMissingCharges(db, on('2027-03-10'));
      other.exec('ROLLBACK');

      expect(report).toEqual({
        today: '2027-03-10',
        outcome: 'failed',
        lastSeenOn: null,
        generated: [],
        skipped: [],
        problem: { code: 'generation-failed', message: GENERATION_FAILED_MESSAGE },
        errorCode: 'SQLITE_BUSY',
      });
      expect(periodsOf(db, membershipId)).toEqual([]);
      expect(lastSeenOn(db)).toBeNull();

      const retry = generateMissingCharges(db, on('2027-03-10'));
      expect(retry.generated).toEqual([{ membershipId, chargeCount: 3 }]);
    },
  );

  it('un escritor externo que suelta el archivo a los 50 ms no impide generar', async () => {
    const db = openOnDisk();
    const membershipId = insertMembership(db);
    const holder = startLockHolder(join(folder, 'datos.db'), 'IMMEDIATE', 50);
    try {
      await holder.locked;
      const report = generateMissingCharges(db, on('2027-03-10'));
      expect(report.generated).toEqual([{ membershipId, chargeCount: 3 }]);
    } finally {
      await holder.stop();
    }
  });

  it('con el disco lleno al guardar la última apertura deshace los cobros y al reabrir genera todo', () => {
    const db = openOnDisk();
    const membershipId = insertMembership(db);
    const spy = failWhen(db, (sql) => sql.startsWith('UPDATE app_state'));

    const report = generateMissingCharges(db, on('2027-03-10'));
    spy.mockRestore();

    expect(report.outcome).toBe('failed');
    expect(report.errorCode).toBe('SQLITE_FULL');
    expect(report.generated).toEqual([]);
    expect(periodsOf(db, membershipId)).toEqual([]);
    expect(lastSeenOn(db)).toBeNull();

    const retry = generateMissingCharges(db, on('2027-03-10'));
    expect(retry.generated).toEqual([{ membershipId, chargeCount: 3 }]);
    expect(lastSeenOn(db)).toBe('2027-03-10');
  });

  it('una falla después de insertar algunos cobros deshace la transacción entera', () => {
    const db = open();
    const first = insertMembership(db);
    const second = insertMembership(db);
    let chargeInserts = 0;
    failWhen(db, (sql) => {
      if (!sql.startsWith('INSERT INTO charges')) return false;
      chargeInserts += 1;
      return chargeInserts === 4;
    });

    const report = generateMissingCharges(db, on('2027-03-10'));

    expect(chargeInserts).toBe(4);
    expect(report.outcome).toBe('failed');
    expect(periodsOf(db, first)).toEqual([]);
    expect(periodsOf(db, second)).toEqual([]);
    expect(lastSeenOn(db)).toBeNull();
  });

  it('si el código intentara un cobro repetido, la restricción única lo rechaza y no queda nada', () => {
    const db = open();
    const charged = insertMembership(db);
    insertCharge(db, charged, '2027-01');
    const other = insertMembership(db);
    const originalPrepare = db.prepare.bind(db);
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) =>
      sql.startsWith('SELECT c.membership_id, c.period')
        ? originalPrepare('SELECT membership_id, period FROM charges WHERE 0')
        : originalPrepare(sql),
    );

    const report = generateMissingCharges(db, on('2027-03-10'));

    expect(report.outcome).toBe('failed');
    expect(report.errorCode).toBe('SQLITE_CONSTRAINT_UNIQUE');
    expect(periodsOf(db, charged)).toEqual(['2027-01']);
    expect(periodsOf(db, other)).toEqual([]);
    expect(lastSeenOn(db)).toBeNull();
  });
});

describe('generateChargesAndKeepReport', () => {
  it('guarda el informe en memoria para mostrarlo después', () => {
    const db = open();
    const membershipId = insertMembership(db);
    const report = generateChargesAndKeepReport(db, on('2027-03-10'));
    expect(report.generated).toEqual([{ membershipId, chargeCount: 3 }]);
    expect(latestChargeGenerationReport()).toBe(report);
  });

  it('si la generación falla no lanza: la app abre igual con el informe failed', () => {
    const db = open();
    db.close();
    const report = generateChargesAndKeepReport(db, on('2027-03-10'));
    expect(report.outcome).toBe('failed');
    expect(report.errorCode).toBe('unexpected');
    expect(latestChargeGenerationReport()).toBe(report);
  });

  it('si leer «hoy» lanza no lanza: informe failed, sin cobros y sin mover la última apertura', () => {
    const db = open();
    const membershipId = insertMembership(db);
    setLastSeenOn(db, '2027-01-20');
    const brokenClock = () => {
      throw new Error('reloj');
    };

    const report = generateChargesAndKeepReport(db, brokenClock);

    expect(report).toEqual({
      today: null,
      outcome: 'failed',
      lastSeenOn: null,
      generated: [],
      skipped: [],
      problem: { code: 'generation-failed', message: GENERATION_FAILED_MESSAGE },
      errorCode: 'unexpected',
    });
    expect(latestChargeGenerationReport()).toBe(report);
    expect(periodsOf(db, membershipId)).toEqual([]);
    expect(lastSeenOn(db)).toBe('2027-01-20');
  });
});
