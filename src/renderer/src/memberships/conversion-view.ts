import type { ContactStage } from '../../../shared/contact';
import type { ConversionDraft } from '../../../shared/ipc';
import type { ConversionPreview } from '../../../shared/membership';
import type { Plan } from '../../../shared/plan';
import type { RuleError } from '../../../shared/result';
import { DAYS_BEFORE_DUE } from '../../../shared/rules/billing';
import { addDays, dateParts, parseIsoDate } from '../../../shared/rules/date';
import type { Money } from '../../../shared/rules/money';
import { allowedNextStages } from '../../../shared/rules/stage';
import { formatCreatedOn } from '../contacts/contacts-view';
import { formatMoney } from '../money/money-format';
import { isActivePlan, planPrice } from '../plans/plans-view';
import { formatPeriod } from './memberships-view';

export type PlanOption = { value: string; label: string };

export const CONVERT_TO_CLIENT_LABEL = 'Convertir a cliente';
export const CONVERSION_FORM_TITLE = 'Convertir a cliente';
export const CONVERTING_LABEL = 'Convirtiendo…';
export const CONVERTED_MESSAGE = 'Ahora es cliente.';
export const NO_ACTIVE_PLANS_LABEL = 'No hay planes activos.';
export const GO_TO_PLANS_LABEL = 'Ir a Planes';
export const PLAN_FIELD_LABEL = 'Plan';
export const START_ON_FIELD_LABEL = 'Fecha de inicio';
export const NO_PLAN_OPTION: PlanOption = { value: '', label: 'Elegí un plan' };
export const CHARGE_COUNT_CHANGED_MESSAGE =
  'La cantidad de cobros cambió. Revisá y confirmá de nuevo.';
export const PLAN_MISSING_REASON = 'Elegí un plan para ver los cobros que se crearán.';
export const START_ON_MISSING_REASON =
  'Elegí la fecha de inicio para ver los cobros que se crearán.';
export const PREVIEW_LOADING_REASON = 'Calculando los cobros…';
export const PREVIEW_UNEXPECTED_MESSAGE = 'No se pudo calcular la vista previa. Intentá de nuevo.';
export const CONVERSION_UNEXPECTED_MESSAGE = 'No se pudo convertir a cliente. Intentá de nuevo.';
export const CONVERSION_LOAD_UNEXPECTED_MESSAGE =
  'No se pudieron cargar los planes. Intentá de nuevo.';
export const PREVIEW_CHARGE_HEADERS = ['Mes', 'Fecha límite', 'Monto'];
export const MANY_CHARGES_THRESHOLD = 12;

const ERRORS_THAT_MAKE_CONTACT_STALE: readonly string[] = [
  'stage-unchanged',
  'contact-not-found',
  'contact-id-invalid',
];

const monthYearFormat = new Intl.DateTimeFormat('es-CR', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function canStartConversion(stage: ContactStage): boolean {
  return allowedNextStages(stage, 'conversion').includes('cliente');
}

export function activePlans(plans: readonly Plan[]): Plan[] {
  return plans.filter(isActivePlan);
}

export function planOptionLabel(plan: Plan): string {
  return `${plan.name} · ${formatMoney(planPrice(plan))}`;
}

export function planOptions(plans: readonly Plan[]): PlanOption[] {
  return [
    NO_PLAN_OPTION,
    ...plans.map((plan) => ({ value: String(plan.id), label: planOptionLabel(plan) })),
  ];
}

export type ConversionFormValues = { planId: string; startOn: string };

export function initialConversionValues(today: string): ConversionFormValues {
  return { planId: '', startOn: today };
}

export type ConversionInput = { planId: number; startOn: string };

export type ConversionInputCheck =
  | { status: 'ready'; input: ConversionInput }
  | { status: 'missing'; reason: string };

export function checkConversionInput(values: ConversionFormValues): ConversionInputCheck {
  const planId = Number(values.planId);
  if (values.planId === '' || !Number.isSafeInteger(planId) || planId <= 0) {
    return { status: 'missing', reason: PLAN_MISSING_REASON };
  }
  if (values.startOn === '') return { status: 'missing', reason: START_ON_MISSING_REASON };
  return { status: 'ready', input: { planId, startOn: values.startOn } };
}

export type PreviewState =
  | { status: 'missing'; reason: string }
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; input: ConversionInput; preview: ConversionPreview };

export type PreviewRequests = {
  start: () => number;
  isLatest: (requestId: number) => boolean;
};

export function createPreviewRequests(): PreviewRequests {
  let latest = 0;
  return {
    start: () => {
      latest += 1;
      return latest;
    },
    isLatest: (requestId) => requestId === latest,
  };
}

export type PreviewChargeRow = { period: string; month: string; dueOn: string; amount: Money };

export function previewChargeRows(preview: ConversionPreview): PreviewChargeRow[] {
  return preview.charges.map((charge) => ({
    period: charge.period,
    month: formatPeriod(charge.period),
    dueOn: formatCreatedOn(charge.dueDate),
    amount: charge.amount,
  }));
}

export function firstChargeGeneratedOn(startOn: string): string | null {
  const parsed = parseIsoDate(startOn);
  return parsed.ok ? addDays(parsed.value, -DAYS_BEFORE_DUE) : null;
}

export function previewTitle(chargeCount: number, startOn: string): string {
  if (chargeCount === 1) return 'Se creará 1 cobro:';
  if (chargeCount > 1) return `Se crearán ${chargeCount} cobros:`;
  const generatedOn = firstChargeGeneratedOn(startOn);
  return generatedOn === null
    ? 'Todavía no se crea ningún cobro.'
    : `Todavía no se crea ningún cobro; el primero se genera el ${formatCreatedOn(generatedOn)}.`;
}

function formatMonthYear(period: string): string {
  const parsed = parseIsoDate(`${period}-01`);
  if (!parsed.ok) return period;
  const { year, month } = dateParts(parsed.value);
  return monthYearFormat.format(Date.UTC(year, month - 1, 1));
}

export function manyChargesWarning(preview: ConversionPreview): string | null {
  const [firstCharge] = preview.charges;
  if (preview.charges.length <= MANY_CHARGES_THRESHOLD || firstCharge === undefined) return null;
  return `Se crearán ${preview.charges.length} cobros de una vez, desde ${formatMonthYear(firstCharge.period)}.`;
}

export function submitLabel(chargeCount: number): string {
  if (chargeCount === 0) return CONVERT_TO_CLIENT_LABEL;
  if (chargeCount === 1) return 'Convertir y crear 1 cobro';
  return `Convertir y crear ${chargeCount} cobros`;
}

export function submitBlockedReason(preview: PreviewState): string | null {
  if (preview.status === 'missing') return preview.reason;
  if (preview.status === 'loading') return PREVIEW_LOADING_REASON;
  return null;
}

export function conversionRequest(
  contactId: number,
  preview: PreviewState,
): (ConversionDraft & { expectedChargeCount: number }) | null {
  if (preview.status !== 'ready') return null;
  return {
    contactId,
    planId: preview.input.planId,
    startOn: preview.input.startOn,
    expectedChargeCount: preview.preview.charges.length,
  };
}

export type ConversionFailure =
  | { kind: 'charge-count-changed'; message: string }
  | { kind: 'contact-stale'; message: string }
  | { kind: 'message'; message: string };

export function conversionFailure(
  errors: readonly RuleError[],
  fallbackMessage: string,
): ConversionFailure {
  const [firstError] = errors;
  if (firstError === undefined) return { kind: 'message', message: fallbackMessage };
  if (firstError.code === 'charge-count-changed') {
    return { kind: 'charge-count-changed', message: CHARGE_COUNT_CHANGED_MESSAGE };
  }
  if (ERRORS_THAT_MAKE_CONTACT_STALE.includes(firstError.code)) {
    return { kind: 'contact-stale', message: firstError.message };
  }
  return { kind: 'message', message: firstError.message };
}

export function conversionLoadFailureMessage(errors: readonly RuleError[]): string {
  return errors[0]?.message ?? CONVERSION_LOAD_UNEXPECTED_MESSAGE;
}
