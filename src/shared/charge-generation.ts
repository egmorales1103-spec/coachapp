import type { RuleError } from './result';

export type ChargeGenerationOutcome = 'generated' | 'clock-behind' | 'failed';

export interface SkippedMembershipSummary {
  membershipId: number;
  contactName: string;
  planName: string;
  reasons: RuleError[];
}

export interface ChargeGenerationSummary {
  outcome: ChargeGenerationOutcome;
  today: string | null;
  lastSeenOn: string | null;
  skipped: SkippedMembershipSummary[];
  problem: RuleError | null;
}
