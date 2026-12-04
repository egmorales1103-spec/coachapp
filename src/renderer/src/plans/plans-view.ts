import type { PlanDraft } from '../../../shared/ipc';
import { DUPLICATE_PLAN_NAME_CODE, type Plan } from '../../../shared/plan';
import type { RuleError } from '../../../shared/result';
import type { Money } from '../../../shared/rules/money';
import { PLAN_NAME_MAX_LENGTH } from '../../../shared/rules/plan';
import { formatCreatedOn } from '../contacts/contacts-view';
import { groupThousands, parseColonesInput } from '../money/money-input';

export const PLANS_TITLE = 'Planes';
export const CREATE_PLAN_LABEL = 'Crear plan';
export const EMPTY_PLANS_TITLE = 'Todavía no hay planes';
export const EMPTY_PLANS_DESCRIPTION =
  'Creá un plan con su precio mensual para poder convertir contactos en clientes.';
export const PLANS_LIST_ERROR_TITLE = 'No se pudo cargar la lista de planes.';
export const PLANS_LIST_UNEXPECTED_MESSAGE =
  'Los planes siguen guardados en tu computadora. Probá de nuevo.';
export const PLAN_SAVE_UNEXPECTED_MESSAGE = 'No se pudo guardar el plan. Intentá de nuevo.';
export const PLAN_ACTIVATION_UNEXPECTED_MESSAGE =
  'No se pudo cambiar el estado del plan. Intentá de nuevo.';
export const NEW_PLAN_FORM_TITLE = 'Nuevo plan';
export const EDIT_PLAN_FORM_TITLE = 'Editar plan';
export const PLAN_NAME_HINT = `Hasta ${PLAN_NAME_MAX_LENGTH} caracteres.`;
export const PLAN_PRICE_LABEL = 'Precio mensual (₡)';
export const PLAN_PRICE_HINT = 'En colones, sin céntimos.';
export const EXISTING_MEMBERSHIPS_KEEP_PRICE = 'Las membresías que ya existen conservan su precio.';
export const DEACTIVATED_PLAN_HELP = 'No aparece al convertir a cliente.';
export const ACTIVE_PLAN_LABEL = 'Activo';
export const PLANS_TABLE_HEADERS = ['Plan', 'Precio mensual', 'Estado', 'Acciones'];

export function planCountLabel(count: number): string {
  if (count === 0) return 'Sin planes';
  if (count === 1) return '1 plan';
  return `${count} planes`;
}

export function planPrice(plan: Plan): Money {
  return { amountCents: plan.price_cents, currency: plan.currency };
}

export function isActivePlan(plan: Plan): boolean {
  return plan.deactivated_on === null;
}

export function planStatusLabel(plan: Plan): string {
  if (plan.deactivated_on === null) return ACTIVE_PLAN_LABEL;
  return `Desactivado · ${formatCreatedOn(plan.deactivated_on)}`;
}

export function activationActionLabel(plan: Plan): string {
  return isActivePlan(plan) ? 'Desactivar' : 'Reactivar';
}

export type PlanFormValues = { name: string; price: string };

export const EMPTY_PLAN_FORM: PlanFormValues = { name: '', price: '' };

export function planFormValuesFrom(plan: Plan): PlanFormValues {
  const wholeColones = Math.trunc(plan.price_cents / 100);
  const cents = plan.price_cents % 100;
  const centsText = cents === 0 ? '' : `,${String(cents).padStart(2, '0')}`;
  return { name: plan.name, price: `${groupThousands(wholeColones)}${centsText}` };
}

export type PlanField = keyof PlanFormValues;

const PLAN_FIELDS: readonly PlanField[] = ['name', 'price'];

export type PlanFormFeedback = {
  fieldErrors: Partial<Record<PlanField, string>>;
  formError: string | null;
};

export const NO_PLAN_FEEDBACK: PlanFormFeedback = { fieldErrors: {}, formError: null };

export function fieldOfPlanErrorCode(code: string): PlanField | null {
  if (code === DUPLICATE_PLAN_NAME_CODE || code.startsWith('plan-name-')) return 'name';
  if (code.startsWith('price-')) return 'price';
  return null;
}

export function planFeedbackFromErrors(
  errors: readonly RuleError[],
  fallback: string,
): PlanFormFeedback {
  const fieldErrors: Partial<Record<PlanField, string>> = {};
  let formError: string | null = null;
  for (const error of errors) {
    const field = fieldOfPlanErrorCode(error.code);
    if (field) fieldErrors[field] ??= error.message;
    else formError ??= error.message;
  }
  const hasFeedback = formError !== null || Object.keys(fieldErrors).length > 0;
  return { fieldErrors, formError: hasFeedback ? formError : fallback };
}

export function planFieldToFocus(feedback: PlanFormFeedback): PlanField {
  return PLAN_FIELDS.find((field) => feedback.fieldErrors[field] !== undefined) ?? 'name';
}

export type PlanSubmission =
  | { ok: true; draft: PlanDraft }
  | { ok: false; feedback: PlanFormFeedback };

export function planSubmissionFrom(values: PlanFormValues): PlanSubmission {
  const amountCents = parseColonesInput(values.price);
  if (!amountCents.ok) {
    return { ok: false, feedback: planFeedbackFromErrors(amountCents.errors, '') };
  }
  return {
    ok: true,
    draft: { name: values.name, amountCents: amountCents.value, currency: 'CRC' },
  };
}

export function firstErrorMessage(errors: readonly RuleError[], fallback: string): string {
  return errors[0]?.message ?? fallback;
}
