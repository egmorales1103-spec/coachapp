import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDayWatcher,
  DAY_CHECK_INTERVAL_MS,
  type DayWatcher,
} from '../src/main/charge-generation/day-watcher';
import {
  type ChargeGenerationReport,
  generateChargesAndKeepReport,
  latestChargeGenerationReport,
} from '../src/main/charge-generation/generate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { openTestDatabase } from './support/test-database';

type Row = Record<string, unknown>;

let folder: string;
let opened: Database.Database[];
let watchers: DayWatcher[];
let clock: string;

const track = <T extends Database.Database>(db: T): T => {
  opened.push(db);
  return db;
};

const open = (): AppDatabase => track(openTestDatabase());
const openOnDisk = (): AppDatabase => track(openDatabase(join(folder, 'datos.db')));
const readClock = () => clock;

beforeEach(() => {
  vi.useFakeTimers();
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-day-watcher-'));
  opened = [];
  watchers = [];
});

afterEach(() => {
  for (const watcher of watchers) watcher.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

function insert(db: Database.Database, table: string, row: Row): number {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`;
  return Number(db.prepare(sql).run(...Object.values(row)).lastInsertRowid);
}

function insertMembership(db: Database.Database): number {
  const contactId = insert(db, 'contacts', { name: 'Ana Pérez', created_on: '2026-12-01' });
  const planId = insert(db, 'plans', {
    name: 'Mensual',
    price_cents: 2500000,
    currency: 'CRC',
    created_on: '2026-12-01',
  });
  return insert(db, 'memberships', {
    contact_id: contactId,
    plan_id: planId,
    start_on: '2027-01-15',
    day_of_month: 15,
    price_cents: 2500000,
    currency: 'CRC',
    created_on: '2026-12-01',
  });
}

const periodsOf = (db: Database.Database, membershipId: number) =>
  db
    .prepare('SELECT period FROM charges WHERE membership_id = ? ORDER BY period')
    .pluck()
    .all(membershipId);

const countCharges = (db: Database.Database) =>
  db.prepare('SELECT COUNT(*) FROM charges').pluck().get();

function watch(db: AppDatabase, startsOn: string) {
  clock = startsOn;
  const reports: ChargeGenerationReport[] = [];
  const generate = vi.fn(() => generateChargesAndKeepReport(db, readClock));
  const initialReport = generateChargesAndKeepReport(db, readClock);
  const watcher = createDayWatcher({
    initialReport,
    generate,
    onReport: (report) => reports.push(report),
    today: readClock,
  });
  watchers.push(watcher);
  return { watcher, generate, reports, initialReport };
}

const nextCheck = () => vi.advanceTimersByTime(DAY_CHECK_INTERVAL_MS);

describe('createDayWatcher, caso normal', () => {
  it('al pasar la medianoche genera los cobros del día nuevo en el siguiente chequeo', () => {
    const db = open();
    const membershipId = insertMembership(db);
    const { generate, reports } = watch(db, '2027-01-07');
    expect(periodsOf(db, membershipId)).toEqual([]);

    clock = '2027-01-08';
    vi.advanceTimersByTime(DAY_CHECK_INTERVAL_MS - 1);
    expect(generate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(generate).toHaveBeenCalledTimes(1);
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);
    expect(reports).toEqual([
      expect.objectContaining({
        today: '2027-01-08',
        outcome: 'generated',
        generated: [{ membershipId, chargeCount: 1 }],
      }),
    ]);
    expect(latestChargeGenerationReport()).toBe(reports[0]);
  });

  it('varios chequeos el mismo día no vuelven a generar', () => {
    const db = open();
    insertMembership(db);
    const { generate, reports } = watch(db, '2027-01-08');

    vi.advanceTimersByTime(DAY_CHECK_INTERVAL_MS * 30);

    expect(generate).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });

  it('si la generación corriera dos veces el mismo día no crea duplicados', () => {
    const db = open();
    insertMembership(db);
    const { watcher } = watch(db, '2027-01-07');
    clock = '2027-01-08';
    watcher.check();
    const afterFirst = countCharges(db);

    generateChargesAndKeepReport(db, readClock);

    expect(countCharges(db)).toBe(afterFirst);
  });

  it('al volver de tres días de suspensión genera los meses que faltan sin esperar al chequeo', () => {
    const db = open();
    const membershipId = insertMembership(db);
    const { watcher, reports } = watch(db, '2027-01-30');
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);

    clock = '2027-02-09';
    watcher.check();

    expect(periodsOf(db, membershipId)).toEqual(['2027-01', '2027-02']);
    expect(reports).toHaveLength(1);
  });
});

describe('createDayWatcher, dato inválido o faltante', () => {
  it('con el reloj hacia atrás no genera, informa una sola vez y vuelve a generar cuando la fecha es correcta', () => {
    const db = open();
    const membershipId = insertMembership(db);
    const { generate, reports } = watch(db, '2027-01-08');
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);

    clock = '2026-12-20';
    nextCheck();
    nextCheck();

    expect(generate).toHaveBeenCalledTimes(1);
    expect(reports).toEqual([
      expect.objectContaining({ outcome: 'clock-behind', lastSeenOn: '2027-01-08' }),
    ]);
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);

    clock = '2027-02-08';
    nextCheck();

    expect(reports.at(-1)).toEqual(expect.objectContaining({ outcome: 'generated' }));
    expect(periodsOf(db, membershipId)).toEqual(['2027-01', '2027-02']);
  });

  it('si leer «hoy» falla corre la generación, que informa la falla', () => {
    const db = open();
    insertMembership(db);
    clock = '2027-01-08';
    const reports: ChargeGenerationReport[] = [];
    const brokenClock = () => {
      throw new Error('reloj');
    };
    watchers.push(
      createDayWatcher({
        initialReport: generateChargesAndKeepReport(db, readClock),
        generate: () => generateChargesAndKeepReport(db, brokenClock),
        onReport: (report) => reports.push(report),
        today: brokenClock,
      }),
    );

    nextCheck();

    expect(reports).toEqual([expect.objectContaining({ outcome: 'failed', today: null })]);
  });

  it('después de detenerlo no genera ni con el temporizador ni al reanudar', () => {
    const db = open();
    insertMembership(db);
    const { watcher, generate } = watch(db, '2027-01-07');
    watcher.stop();

    clock = '2027-01-08';
    nextCheck();
    watcher.check();

    expect(generate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('createDayWatcher, archivo o disco con problemas', () => {
  it('con el archivo bloqueado al cambiar el día informa la falla y lo reintenta en el chequeo siguiente', () => {
    const db = openOnDisk();
    db.pragma('busy_timeout = 0');
    const membershipId = insertMembership(db);
    const { generate, reports } = watch(db, '2027-01-07');
    const other = track(new Database(join(folder, 'datos.db')));
    other.exec('BEGIN IMMEDIATE');

    clock = '2027-01-08';
    nextCheck();
    other.exec('ROLLBACK');

    expect(reports).toEqual([
      expect.objectContaining({ outcome: 'failed', errorCode: 'SQLITE_BUSY' }),
    ]);
    expect(periodsOf(db, membershipId)).toEqual([]);

    nextCheck();

    expect(generate).toHaveBeenCalledTimes(2);
    expect(reports.at(-1)).toEqual(expect.objectContaining({ outcome: 'generated' }));
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);
  });

  it('con el disco lleno no deja cobros a medias y lo reintenta en el chequeo siguiente', () => {
    const db = openOnDisk();
    const membershipId = insertMembership(db);
    const { reports } = watch(db, '2027-01-07');
    const originalPrepare = db.prepare.bind(db);
    const diskFull = vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (sql.startsWith('UPDATE app_state'))
        throw new Database.SqliteError('database or disk is full', 'SQLITE_FULL');
      return originalPrepare(sql);
    });

    clock = '2027-01-08';
    nextCheck();
    diskFull.mockRestore();

    expect(reports).toEqual([
      expect.objectContaining({ outcome: 'failed', errorCode: 'SQLITE_FULL' }),
    ]);
    expect(periodsOf(db, membershipId)).toEqual([]);

    nextCheck();

    expect(reports.at(-1)).toEqual(expect.objectContaining({ outcome: 'generated' }));
    expect(periodsOf(db, membershipId)).toEqual(['2027-01']);
  });
});
