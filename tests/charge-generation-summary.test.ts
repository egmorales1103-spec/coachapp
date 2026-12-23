import type Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ChargeGenerationReport,
  generateMissingCharges,
} from '../src/main/charge-generation/generate';
import {
  getGenerationReportHandler,
  summarizeChargeGeneration,
} from '../src/main/charge-generation/summary';
import type { AppDatabase } from '../src/main/db/open';
import { openTestDatabase } from './support/test-database';

type Row = Record<string, unknown>;

const opened: AppDatabase[] = [];

const open = (): AppDatabase => {
  const db = openTestDatabase();
  opened.push(db);
  return db;
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened.splice(0)) if (db.open) db.close();
});

function insert(db: Database.Database, table: string, row: Row): number {
  const columns = Object.keys(row);
  const sql = `INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`;
  return Number(db.prepare(sql).run(...Object.values(row)).lastInsertRowid);
}

function insertMembership(
  db: Database.Database,
  contactName: string,
  planName: string,
  row: Row = {},
): number {
  const contactId = insert(db, 'contacts', { name: contactName, created_on: '2026-12-01' });
  const planId = insert(db, 'plans', {
    name: planName,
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
    ...row,
  });
}

const on = (date: string) => () => date;

describe('summarizeChargeGeneration', () => {
  it('agrega el nombre del contacto y del plan a cada membresía omitida', () => {
    const db = open();
    insertMembership(db, 'Luis Mora', 'Trimestral');
    const oldStart = insertMembership(db, 'Ana Pérez', 'Plan mensual', { start_on: '1999-12-15' });
    db.pragma('ignore_check_constraints = ON');
    const badDay = insertMembership(db, 'Sofía Rojas', 'Plan semanal', { day_of_month: 0 });
    db.pragma('ignore_check_constraints = OFF');
    const report = generateMissingCharges(db, on('2027-02-10'));

    const summary = summarizeChargeGeneration(db, report);

    expect(summary).toEqual({
      outcome: 'generated',
      today: '2027-02-10',
      lastSeenOn: null,
      problem: null,
      skipped: [
        {
          membershipId: oldStart,
          contactName: 'Ana Pérez',
          planName: 'Plan mensual',
          reasons: [expect.objectContaining({ code: 'date-out-of-range' })],
        },
        {
          membershipId: badDay,
          contactName: 'Sofía Rojas',
          planName: 'Plan semanal',
          reasons: [expect.objectContaining({ code: 'day-invalid' })],
        },
      ],
    });
  });

  it('el reloj retrocedido conserva la fecha de la última apertura', () => {
    const db = open();
    generateMissingCharges(db, on('2027-05-01'));
    const report = generateMissingCharges(db, on('2027-04-30'));

    expect(summarizeChargeGeneration(db, report)).toEqual(
      expect.objectContaining({ outcome: 'clock-behind', lastSeenOn: '2027-05-01' }),
    );
  });
});

describe('getGenerationReportHandler', () => {
  it('sin informe todavía responde ok(null)', () => {
    const db = open();
    expect(getGenerationReportHandler(db, () => null)).toEqual({ ok: true, value: null });
  });

  it('con el archivo inaccesible responde un error sin nombres ni datos técnicos y no escribe en la consola', () => {
    const db = open();
    insertMembership(db, 'Ana Pérez', 'Plan mensual', { start_on: '1999-12-15' });
    const report: ChargeGenerationReport = generateMissingCharges(db, on('2027-02-10'));
    const consoleCalls = ['log', 'info', 'warn', 'error', 'debug'].map((method) =>
      vi.spyOn(console, method as 'log').mockImplementation(() => undefined),
    );
    db.close();

    const result = getGenerationReportHandler(db, () => report);

    expect(result).toEqual({
      ok: false,
      errors: [
        {
          code: 'generation-report-unavailable',
          message:
            'No se pudo leer el resultado de la generación de cobros. Cerrá y volvé a abrir la app.',
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('Ana');
    for (const spy of consoleCalls) expect(spy).not.toHaveBeenCalled();
  });
});
