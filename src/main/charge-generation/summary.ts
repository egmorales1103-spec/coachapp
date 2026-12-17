import type {
  ChargeGenerationSummary,
  SkippedMembershipSummary,
} from '../../shared/charge-generation';
import { fail, ok, type Result } from '../../shared/result';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import {
  type ChargeGenerationReport,
  latestChargeGenerationReport,
  type SkippedMembership,
} from './generate';
import { findMembershipNames } from './repository';

function describeSkipped(db: AppDatabase, skipped: SkippedMembership): SkippedMembershipSummary {
  const names = findMembershipNames(db, skipped.membershipId);
  if (names === undefined) throw new Error('la membresía omitida ya no existe');
  return {
    membershipId: skipped.membershipId,
    contactName: names.contact_name,
    planName: names.plan_name,
    reasons: skipped.reasons,
  };
}

export function summarizeChargeGeneration(
  db: AppDatabase,
  report: ChargeGenerationReport,
): ChargeGenerationSummary {
  return {
    outcome: report.outcome,
    today: report.today,
    lastSeenOn: report.lastSeenOn,
    skipped: report.skipped.map((skipped) => describeSkipped(db, skipped)),
    problem: report.problem,
  };
}

export function getGenerationReportHandler(
  db: AppDatabase,
  latestReport: () => ChargeGenerationReport | null = latestChargeGenerationReport,
): Result<ChargeGenerationSummary | null> {
  try {
    const report = latestReport();
    return ok(report === null ? null : summarizeChargeGeneration(db, report));
  } catch (error) {
    return logFailure(
      'charges:getGenerationReport',
      error,
      fail(
        'generation-report-unavailable',
        'No se pudo leer el resultado de la generación de cobros. Cerrá y volvé a abrir la app.',
      ),
    );
  }
}
