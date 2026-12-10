import type { ContactStage } from '../../../shared/contact';
import type {
  ClosingDebt,
  ClosingPreview,
  ContactCharge,
  ContactMembership,
  MembershipClosing,
} from '../../../shared/membership';
import type { RuleError } from '../../../shared/result';
import type { IsoDate } from '../../../shared/rules/date';
import { validateClosingDate } from '../../../shared/rules/membership';
import type { Currency } from '../../../shared/rules/money';
import { reasonError } from '../charges/charges-view';
import { formatCreatedOn } from '../contacts/contacts-view';
import { formatPeriod } from './memberships-view';

export const CLOSE_LABEL = 'Cerrar membresía';
export const CLOSED_ON_LABEL = 'Fecha de cierre';
export const UP_TO_DATE_LABEL = 'Al día';
export const DEBT_LABEL = 'Deuda';
export const UP_TO_CLOSING_DEBT_LABEL = 'Deuda hasta el cierre';
export const POSTERIOR_DEBT_LABEL = 'Posteriores que quedan por cobrar';
export const NO_POSTERIOR_LABEL = 'No hay cobros posteriores al cierre.';
export const POSTERIOR_HEADING = 'Cobros posteriores al cierre:';
export const PAID_POSTERIOR_HINT = 'Un pago se anula desde Cobros.';
export const FORMER_CLIENT_LABEL = 'Pasar a ex cliente';
export const NO_ACTIVE_MEMBERSHIP_HINT = 'No le queda ninguna membresía activa.';
export const FORMER_CLIENT_DONE_MESSAGE = 'Ahora es ex cliente.';
export const FORMER_CLIENT_UNEXPECTED_MESSAGE =
  'No se pudo confirmar el cambio de etapa. Revisá el contacto antes de intentar de nuevo.';
export const CLOSING_PREVIEW_UNEXPECTED_MESSAGE =
  'No se pudo calcular la vista previa del cierre. Intentá de nuevo.';
export const CLOSING_UNEXPECTED_MESSAGE =
  'No se pudo confirmar el cierre. Revisá la membresía antes de intentar de nuevo.';

export function isActiveMembership(membership: ContactMembership): boolean {
  return membership.closed_on === null;
}

export function closeButtonName(planName: string): string {
  return `${CLOSE_LABEL}: ${planName}`;
}

export function closedOnText(closedOn: string): string {
  return `Cerrada el ${formatCreatedOn(closedOn)}`;
}

export function chargeCountLabel(count: number): string {
  return count === 1 ? '1 cobro' : `${count} cobros`;
}

export function isOwed(charge: ContactCharge): boolean {
  return charge.status === 'pendiente' || charge.status === 'vencido';
}

export function owedDebt(charges: readonly ContactCharge[], currency: Currency): ClosingDebt {
  const owed = charges.filter(isOwed);
  const amountCents = owed.reduce((sum, charge) => sum + charge.amount_cents, 0);
  return { chargeCount: owed.length, total: { amountCents, currency } };
}

export function remainingPosteriorDebt(
  preview: ClosingPreview,
  voidChargeIds: readonly number[],
): ClosingDebt {
  const kept = preview.posteriorCharges.filter((charge) => !voidChargeIds.includes(charge.id));
  return owedDebt(kept, preview.debt.total.currency);
}

export function canBecomeFormerClient(
  stage: ContactStage,
  memberships: readonly ContactMembership[],
): boolean {
  return stage === 'cliente' && !memberships.some(isActiveMembership);
}

export function closedOnError(closedOn: string, today: IsoDate): string | null {
  const validation = validateClosingDate(closedOn, today);
  return validation.ok ? null : (validation.errors[0]?.message ?? null);
}

export function generatedChargesHeading(count: number): string {
  if (count === 0) return 'Al confirmar no se genera ningún cobro hasta el cierre.';
  return count === 1
    ? 'Al confirmar se genera 1 cobro hasta el cierre:'
    : `Al confirmar se generan ${count} cobros hasta el cierre:`;
}

export function voidCheckboxLabel(period: string): string {
  return `Anular ${formatPeriod(period)}`;
}

export function canConfirmClosing(voidChargeIds: readonly number[], reason: string): boolean {
  return voidChargeIds.length === 0 || reasonError(reason) === null;
}

export type ClosingChoices = {
  voidChargeIds: number[];
  reason: string;
  becomeFormerClient: boolean;
};

export function keptChoices(choices: ClosingChoices, preview: ClosingPreview): ClosingChoices {
  const voidableIds = preview.posteriorCharges.filter(isOwed).map((charge) => charge.id);
  return {
    voidChargeIds: choices.voidChargeIds.filter((id) => voidableIds.includes(id)),
    reason: choices.reason,
    becomeFormerClient: preview.asksFormerClient && choices.becomeFormerClient,
  };
}

export function closingRequest(
  membershipId: number,
  preview: ClosingPreview,
  { voidChargeIds, reason, becomeFormerClient }: ClosingChoices,
) {
  return {
    membershipId,
    closedOn: preview.closedOn,
    voidChargeIds,
    voidReason: voidChargeIds.length > 0 ? reason : null,
    becomeFormerClient: preview.asksFormerClient && becomeFormerClient,
    expectedPosteriorChargeIds: preview.posteriorCharges.map((charge) => charge.id),
  };
}

export function closedMessage(closing: MembershipClosing): {
  title: string;
  detail: string | null;
} {
  const generated = closing.generatedCharges.length;
  const voided = closing.voidedCharges.length;
  const sentences = [
    generated > 0 && `Cobros generados: ${generated}.`,
    voided > 0 && `Cobros anulados: ${voided}.`,
    closing.contact.stage === 'ex_cliente' && FORMER_CLIENT_DONE_MESSAGE,
  ].filter(Boolean);
  return { title: 'Membresía cerrada.', detail: sentences.join(' ') || null };
}

export type ClosingErrorView = {
  dateMessage: string | null;
  reasonMessage: string | null;
  generalMessage: string | null;
  isPreviewOutdated: boolean;
};

const OUTDATED_PREVIEW_CODES: readonly string[] = [
  'posterior-charges-changed',
  'void-charge-not-allowed',
  'former-client-not-allowed',
];

export function closingErrorView(
  errors: readonly RuleError[],
  fallbackMessage: string,
): ClosingErrorView {
  const view: ClosingErrorView = {
    dateMessage: null,
    reasonMessage: null,
    generalMessage: null,
    isPreviewOutdated: false,
  };
  for (const { code, message } of errors) {
    if (code.startsWith('closed-on-') || code.startsWith('date-')) {
      view.dateMessage ??= message;
    } else if (code.startsWith('reason-')) {
      view.reasonMessage ??= message;
    } else {
      view.generalMessage ??= message;
      view.isPreviewOutdated ||= OUTDATED_PREVIEW_CODES.includes(code);
    }
  }
  if (errors.length === 0) view.generalMessage = fallbackMessage;
  return view;
}
