import type { ContactStage } from '../../../shared/contact';
import type { ContactMembership } from '../../../shared/membership';
import type { RuleError } from '../../../shared/result';
import { type ChargeStatus, DAYS_BEFORE_DUE } from '../../../shared/rules/billing';
import type { Money } from '../../../shared/rules/money';
import { formatCreatedOn } from '../contacts/contacts-view';

export const MEMBERSHIPS_SECTION_TITLE = 'Membresías y cobros';
export const NO_MEMBERSHIPS_LABEL = 'Sin membresías';
export const NO_CHARGES_YET_LABEL = `Todavía no tiene cobros. El primero se genera ${DAYS_BEFORE_DUE} días antes de su fecha límite.`;
export const MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE =
  'No se pudieron cargar las membresías y los cobros. Intentá de nuevo.';
export const CHARGE_TABLE_HEADERS = ['Mes', 'Fecha límite', 'Monto', 'Estado'];
export const TODAY_LABEL = 'Hoy';

const STAGES_THAT_WERE_CLIENTS: readonly ContactStage[] = ['cliente', 'ex_cliente'];

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export type ChargeStatusView = {
  label: string;
  icon: 'clock-3' | 'circle-alert' | 'circle-check' | 'circle-slash';
  tone: 'info' | 'danger' | 'success' | 'neutral';
};

const CHARGE_STATUS_VIEWS: Record<ChargeStatus, ChargeStatusView> = {
  pendiente: { label: 'Pendiente', icon: 'clock-3', tone: 'info' },
  vencido: { label: 'Vencido', icon: 'circle-alert', tone: 'danger' },
  pagado: { label: 'Pagado', icon: 'circle-check', tone: 'success' },
  anulado: { label: 'Anulado', icon: 'circle-slash', tone: 'neutral' },
};

export function chargeStatusView(status: ChargeStatus): ChargeStatusView {
  return CHARGE_STATUS_VIEWS[status];
}

export type MembershipsLoad =
  | { status: 'loading'; isRetry: boolean }
  | { status: 'failed' }
  | { status: 'loaded'; membershipCount: number };

export function isMembershipsSectionVisible(stage: ContactStage, load: MembershipsLoad): boolean {
  if (STAGES_THAT_WERE_CLIENTS.includes(stage)) return true;
  if (load.status === 'failed') return true;
  if (load.status === 'loading') return load.isRetry;
  return load.membershipCount > 0;
}

export type RetryFocusTarget = 'retry-button' | 'section-title' | 'contact-title';

export function focusTargetAfterRetry(
  stage: ContactStage,
  load: MembershipsLoad,
): RetryFocusTarget | null {
  if (load.status === 'loading') return null;
  if (load.status === 'failed') return 'retry-button';
  return isMembershipsSectionVisible(stage, load) ? 'section-title' : 'contact-title';
}

export type OpenPanel = { membershipId: number; kind: 'day' | 'close' };

export function isPanelButtonBlocked(
  saving: OpenPanel | null,
  membershipId: number,
  kind: OpenPanel['kind'],
): boolean {
  return saving !== null && (saving.membershipId !== membershipId || saving.kind !== kind);
}

export function membershipsLoadFailureMessage(errors: readonly RuleError[]): string {
  return errors[0]?.message ?? MEMBERSHIPS_LOAD_UNEXPECTED_MESSAGE;
}

export function formatPeriod(period: string): string {
  const year = period.slice(0, 4);
  const monthName = MONTH_NAMES[Number(period.slice(5, 7)) - 1];
  return monthName === undefined ? period : `${monthName} ${year}`;
}

export function formatDueOn(dueOn: string, today: string): string {
  return dueOn === today ? TODAY_LABEL : formatCreatedOn(dueOn);
}

export function membershipPrice(membership: ContactMembership): Money {
  return { amountCents: membership.price_cents, currency: membership.currency };
}

export function formatStartOn(startOn: string): string {
  return `Desde ${formatCreatedOn(startOn)}`;
}

export function formatDayOfMonth(dayOfMonth: number): string {
  return `Vence el día ${dayOfMonth}`;
}

export function chargesTableLabel(planName: string): string {
  return `Cobros de ${planName}`;
}
