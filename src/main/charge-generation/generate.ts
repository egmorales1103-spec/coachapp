import Database from 'better-sqlite3-multiple-ciphers';
import type { ChargeGenerationOutcome } from '../../shared/charge-generation';
import { ok, type Result, type RuleError } from '../../shared/result';
import { CLOCK_BEHIND_WARNING, generateCharges } from '../../shared/rules/billing';
import { type IsoDate, type Period, parseIsoDate } from '../../shared/rules/date';
import { validateMembership } from '../../shared/rules/membership';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logError } from '../error-log/error-log';
import { readToday } from '../handler-input';
import { insertCharge } from '../memberships/repository';
import {
  type ActiveMembershipRow,
  listActiveMemberships,
  listChargedPeriodsOfActiveMemberships,
  readLastSeenOn,
  writeLastSeenOn,
} from './repository';

export interface GeneratedForMembership {
  membershipId: number;
  chargeCount: number;
}

export interface SkippedMembership {
  membershipId: number;
  reasons: RuleError[];
}

export interface ChargeGenerationReport {
  today: IsoDate | null;
  outcome: ChargeGenerationOutcome;
  lastSeenOn: IsoDate | null;
  generated: GeneratedForMembership[];
  skipped: SkippedMembership[];
  problem: RuleError | null;
  errorCode: string | null;
}

const LAST_SEEN_INVALID: RuleError = {
  code: 'last-seen-invalid',
  message:
    'La fecha guardada de la última apertura no es válida. No se generaron cobros; avisá al soporte.',
};

const GENERATION_FAILED: RuleError = {
  code: 'generation-failed',
  message:
    'No se pudieron generar los cobros pendientes y no se guardó ninguno. Se va a intentar de nuevo en un minuto; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
};

const CLOCK_BEHIND: RuleError = { code: 'clock-behind', message: CLOCK_BEHIND_WARNING };

function failedReport(
  today: IsoDate | null,
  problem: RuleError,
  errorCode: string | null = null,
): ChargeGenerationReport {
  return {
    today,
    outcome: 'failed',
    lastSeenOn: null,
    generated: [],
    skipped: [],
    problem,
    errorCode,
  };
}

const errorCodeOf = (error: unknown): string =>
  error instanceof Database.SqliteError ? error.code : 'unexpected';

export function parseLastSeenOn(stored: unknown): Result<IsoDate | null> {
  return stored === null ? ok(null) : parseIsoDate(stored);
}

function chargedPeriodsByMembership(db: AppDatabase): Map<number, Period[]> {
  const grouped = new Map<number, Period[]>();
  for (const row of listChargedPeriodsOfActiveMemberships(db)) {
    const periods = grouped.get(row.membership_id) ?? [];
    periods.push(row.period as Period);
    grouped.set(row.membership_id, periods);
  }
  return grouped;
}

const termsOf = (membership: ActiveMembershipRow) =>
  validateMembership({
    startDate: membership.start_on,
    dayOfMonth: membership.day_of_month,
    amountCents: membership.price_cents,
    currency: membership.currency,
  });

function generateWithinTransaction(db: AppDatabase, today: IsoDate): ChargeGenerationReport {
  const lastSeenOn = parseLastSeenOn(readLastSeenOn(db));
  if (!lastSeenOn.ok) return failedReport(today, LAST_SEEN_INVALID);
  const report: ChargeGenerationReport = {
    today,
    outcome: 'generated',
    lastSeenOn: lastSeenOn.value,
    generated: [],
    skipped: [],
    problem: null,
    errorCode: null,
  };
  if (lastSeenOn.value !== null && today < lastSeenOn.value) {
    return { ...report, outcome: 'clock-behind', problem: CLOCK_BEHIND };
  }
  const chargedPeriods = chargedPeriodsByMembership(db);
  for (const membership of listActiveMemberships(db)) {
    const terms = termsOf(membership);
    if (!terms.ok) {
      report.skipped.push({ membershipId: membership.id, reasons: terms.errors });
      continue;
    }
    const { charges } = generateCharges(
      terms.value,
      chargedPeriods.get(membership.id) ?? [],
      today,
      lastSeenOn.value,
    );
    for (const charge of charges) insertCharge(db, membership.id, charge, today);
    if (charges.length > 0) {
      report.generated.push({ membershipId: membership.id, chargeCount: charges.length });
    }
  }
  writeLastSeenOn(db, today);
  return report;
}

interface GenerationAttempt {
  report: ChargeGenerationReport;
  failure?: unknown;
}

function attemptGeneration(db: AppDatabase, today: () => string): GenerationAttempt {
  let todayDate: IsoDate | null = null;
  try {
    const readDate = readToday(today);
    if (!readDate.ok)
      return { report: failedReport(null, readDate.errors[0] ?? GENERATION_FAILED) };
    const validToday = readDate.value;
    todayDate = validToday;
    return { report: db.transaction(() => generateWithinTransaction(db, validToday)).immediate() };
  } catch (error) {
    return {
      report: failedReport(todayDate, GENERATION_FAILED, errorCodeOf(error)),
      failure: error,
    };
  }
}

export function generateMissingCharges(
  db: AppDatabase,
  today: () => string = localToday,
): ChargeGenerationReport {
  return attemptGeneration(db, today).report;
}

let latestReport: ChargeGenerationReport | null = null;

export function generateChargesAndKeepReport(
  db: AppDatabase,
  today: () => string = localToday,
): ChargeGenerationReport {
  const { report, failure } = attemptGeneration(db, today);
  if (report.outcome === 'failed') {
    logError('day-watcher', report.problem?.code ?? 'generation-failed', failure);
  }
  latestReport = report;
  return report;
}

export const latestChargeGenerationReport = (): ChargeGenerationReport | null => latestReport;
