import type { ContactMembership, DayChange, DayChangePreview } from '../../../shared/membership';
import type { RuleError } from '../../../shared/result';
import { chargeStatus, type PlannedCharge } from '../../../shared/rules/billing';
import type { IsoDate } from '../../../shared/rules/date';
import { MEMBERSHIP_DAY_MAX } from '../../../shared/rules/membership';

export const CHANGE_DAY_LABEL = 'Cambiar día';
export const NEW_DAY_LABEL = 'Nuevo día de vencimiento';
export const NEW_DAY_HINT = `Del 1 al ${MEMBERSHIP_DAY_MAX}. En los meses más cortos vence el último día.`;
export const DAY_FORMAT_MESSAGE = `Escribí un día entre 1 y ${MEMBERSHIP_DAY_MAX}, sin decimales.`;
export const CURRENT_DAY_MESSAGE = 'Es el día actual';
export const EXISTING_CHARGES_UNCHANGED_LABEL = 'Los cobros que ya existen no cambian.';
export const DAY_PREVIEW_UNEXPECTED_MESSAGE =
  'No se pudo calcular la vista previa del cambio de día. Intentá de nuevo.';
export const DAY_CHANGE_UNEXPECTED_MESSAGE =
  'No se pudo confirmar el cambio de día. Revisá la membresía antes de intentar de nuevo.';
export const REFRESH_FAILED_TITLE =
  'No se pudo actualizar la pantalla; puede mostrar datos anteriores.';

export function canChangeDay(membership: ContactMembership): boolean {
  return membership.closed_on === null;
}

export function changeDayButtonName(planName: string): string {
  return `${CHANGE_DAY_LABEL}: ${planName}`;
}

export type DayInput = { day: number; error: null } | { day: null; error: string };

export function readDayInput(text: string): DayInput {
  const trimmed = text.trim();
  const day = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || day < 1 || day > MEMBERSHIP_DAY_MAX) {
    return { day: null, error: DAY_FORMAT_MESSAGE };
  }
  return { day, error: null };
}

export function currentDayMessage(preview: DayChangePreview): string | null {
  return preview.currentDay === preview.newDay ? CURRENT_DAY_MESSAGE : null;
}

export function isChangeDayBlocked(savingId: number | null, membershipId: number): boolean {
  return savingId !== null && savingId !== membershipId;
}

export function dayComparisonLabel(currentDay: number, newDay: number): string {
  return `Día actual: ${currentDay}. Día nuevo: ${newDay}.`;
}

export function createdChargesHeading(count: number): string {
  if (count === 0) return 'Al confirmar no se crea ningún cobro.';
  return count === 1 ? 'Al confirmar se crea 1 cobro:' : `Al confirmar se crean ${count} cobros:`;
}

export type BornStatus = 'pendiente' | 'vencido';

export function bornStatus(charge: PlannedCharge, today: IsoDate): BornStatus {
  const status = chargeStatus({ dueDate: charge.dueDate, paidOn: null, voided: false }, today);
  return status.ok && status.value === 'vencido' ? 'vencido' : 'pendiente';
}

export const BORN_STATUS_LABELS: Record<BornStatus, string> = {
  pendiente: 'Nace pendiente',
  vencido: 'Nace vencido',
};

export function dayChangedMessage(change: DayChange): { title: string; detail: string | null } {
  const created = change.generatedCharges.length;
  const detail =
    created === 0
      ? null
      : created === 1
        ? 'Se creó 1 cobro nuevo.'
        : `Se crearon ${created} cobros nuevos.`;
  return { title: `Ahora vence el día ${change.membership.day_of_month}.`, detail };
}

export type DayChangeErrorView = {
  dayMessage: string | null;
  generalMessage: string | null;
  isPreviewOutdated: boolean;
};

export function dayChangeErrorView(
  errors: readonly RuleError[],
  fallbackMessage: string,
): DayChangeErrorView {
  const view: DayChangeErrorView = {
    dayMessage: null,
    generalMessage: null,
    isPreviewOutdated: false,
  };
  for (const { code, message } of errors) {
    if (code === 'day-invalid') {
      view.dayMessage ??= message;
      continue;
    }
    view.generalMessage ??= message;
    view.isPreviewOutdated ||= code === 'charge-count-changed';
  }
  if (errors.length === 0) view.generalMessage = fallbackMessage;
  return view;
}
