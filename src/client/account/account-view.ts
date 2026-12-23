import type { ClientEvent } from '../../shared/platform/client-events';
import type {
  ClientSnapshot,
  PublishedCharge,
  PublishedMembership,
  PublishedPlan,
} from '../../shared/platform/snapshot';
import { type ChargeStatus, chargeStatus } from '../../shared/rules/billing';
import { addDays, type IsoDate } from '../../shared/rules/date';
import type { QueuedRecord } from '../data/local-records';
import { localDateOf } from '../format';

const REQUEST_VISIBLE_DAYS = 7;

export function statusOf(charge: PublishedCharge, today: IsoDate): ChargeStatus {
  const status = chargeStatus(
    { dueDate: charge.dueOn, paidOn: charge.paidOn, voided: false },
    today,
  );
  if (!status.ok) throw new Error('El estado del cobro no es coherente');
  return status.value;
}

export const chargesNewestFirst = (charges: readonly PublishedCharge[]): PublishedCharge[] =>
  [...charges].sort(
    (first, second) => second.dueOn.localeCompare(first.dueOn) || second.id - first.id,
  );

export const isActive = (membership: PublishedMembership, today: IsoDate): boolean =>
  membership.closedOn === null || membership.closedOn > today;

export const membershipsByActivity = (
  memberships: readonly PublishedMembership[],
  today: IsoDate,
): PublishedMembership[] =>
  [...memberships].sort(
    (first, second) =>
      Number(isActive(second, today)) - Number(isActive(first, today)) ||
      second.startOn.localeCompare(first.startOn),
  );

export interface PlanOffer {
  plan: PublishedPlan;
  isCurrent: boolean;
  requestedOn: IsoDate | null;
  isWaitingToSend: boolean;
}

export function planOffers(
  { plans, memberships }: ClientSnapshot,
  events: readonly ClientEvent[],
  queue: readonly QueuedRecord[],
  today: IsoDate,
): PlanOffer[] {
  const queued = new Set(queue.map(({ id }) => id));
  const current = new Set(
    memberships.filter((membership) => isActive(membership, today)).map(({ planName }) => planName),
  );
  const oldestVisible = addDays(today, -REQUEST_VISIBLE_DAYS);
  return plans.map((plan) => {
    const request = events
      .filter((event) => event.type === 'plan-request')
      .filter(({ planId }) => planId === plan.id)
      .sort((first, second) => second.requestedAt.localeCompare(first.requestedAt))[0];
    const requestedOn = request ? localDateOf(new Date(request.requestedAt)) : null;
    return {
      plan,
      isCurrent: current.has(plan.name),
      requestedOn: requestedOn !== null && requestedOn >= oldestVisible ? requestedOn : null,
      isWaitingToSend: request !== undefined && queued.has(request.id),
    };
  });
}

export function deletionRequestedOn(events: readonly ClientEvent[]): IsoDate | null {
  const requests = events
    .filter((event) => event.type === 'deletion-request')
    .map(({ requestedAt }) => requestedAt)
    .sort();
  const [first] = requests;
  if (!first) return null;
  return localDateOf(new Date(first));
}

export function describeRecord(event: ClientEvent): string {
  switch (event.type) {
    case 'workout':
      return `Entrenamiento: ${event.dayName}`;
    case 'meal-check':
      return `Comida: ${event.mealName}`;
    case 'plan-request':
      return `Pedido del plan ${event.planName}`;
    case 'deletion-request':
      return 'Pedido de borrado de datos';
  }
}
