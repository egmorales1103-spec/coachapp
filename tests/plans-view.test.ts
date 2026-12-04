import { describe, expect, it } from 'vitest';
import { COLONES_INPUT_MESSAGE } from '../src/renderer/src/money/money-input';
import {
  ACTIVE_PLAN_LABEL,
  activationActionLabel,
  EMPTY_PLAN_FORM,
  fieldOfPlanErrorCode,
  firstErrorMessage,
  isActivePlan,
  NO_PLAN_FEEDBACK,
  PLAN_NAME_HINT,
  PLAN_SAVE_UNEXPECTED_MESSAGE,
  planCountLabel,
  planFeedbackFromErrors,
  planFieldToFocus,
  planFormValuesFrom,
  planPrice,
  planStatusLabel,
  planSubmissionFrom,
} from '../src/renderer/src/plans/plans-view';
import { DUPLICATE_PLAN_NAME_CODE, duplicatePlanName, type Plan } from '../src/shared/plan';
import type { RuleError } from '../src/shared/result';
import { PLAN_NAME_MAX_LENGTH } from '../src/shared/rules/plan';

const monthly: Plan = {
  id: 1,
  name: 'Mensual',
  price_cents: 2_500_000,
  currency: 'CRC',
  created_on: '2026-11-01',
  deactivated_on: null,
};

const deactivated: Plan = { ...monthly, id: 2, name: 'Trimestral', deactivated_on: '2026-12-04' };

const errorsOf = (result: { ok: false; errors: RuleError[] } | { ok: true }): RuleError[] =>
  result.ok ? [] : result.errors;

describe('vista de planes', () => {
  it('cuenta los planes', () => {
    expect(planCountLabel(0)).toBe('Sin planes');
    expect(planCountLabel(1)).toBe('1 plan');
    expect(planCountLabel(3)).toBe('3 planes');
  });

  it('dice el estado activo o desactivado con la fecha', () => {
    expect(planStatusLabel(monthly)).toBe(ACTIVE_PLAN_LABEL);
    expect(planStatusLabel(deactivated)).toBe('Desactivado · 4 dic 2026');
    expect(isActivePlan(monthly)).toBe(true);
    expect(isActivePlan(deactivated)).toBe(false);
  });

  it('ofrece desactivar a los activos y reactivar a los desactivados', () => {
    expect(activationActionLabel(monthly)).toBe('Desactivar');
    expect(activationActionLabel(deactivated)).toBe('Reactivar');
  });

  it('entrega el precio como monto con moneda', () => {
    expect(planPrice(monthly)).toEqual({ amountCents: 2_500_000, currency: 'CRC' });
  });

  it('anuncia el límite del nombre', () => {
    expect(PLAN_NAME_HINT).toBe(`Hasta ${PLAN_NAME_MAX_LENGTH} caracteres.`);
  });

  it('precarga el formulario de edición con el precio en colones agrupados', () => {
    expect(planFormValuesFrom(monthly)).toEqual({ name: 'Mensual', price: '25 000' });
    expect(planFormValuesFrom({ ...monthly, price_cents: 2_556_705 })).toEqual({
      name: 'Mensual',
      price: '25 567,05',
    });
  });

  it('arma el borrador en céntimos y CRC con «25 000»', () => {
    expect(planSubmissionFrom({ name: 'Mensual', price: '25 000' })).toEqual({
      ok: true,
      draft: { name: 'Mensual', amountCents: 2_500_000, currency: 'CRC' },
    });
  });

  it('el precio precargado al editar se vuelve a leer igual', () => {
    expect(planSubmissionFrom(planFormValuesFrom(monthly))).toEqual({
      ok: true,
      draft: { name: 'Mensual', amountCents: 2_500_000, currency: 'CRC' },
    });
  });

  it.each([[''], ['0'], ['-5'], ['abc'], ['25,50'], ['25.5'], ['1.0000']])(
    'no arma borrador con el precio «%s» y marca el campo precio',
    (price) => {
      const submission = planSubmissionFrom({ ...EMPTY_PLAN_FORM, price });
      expect(submission).toEqual({
        ok: false,
        feedback: { fieldErrors: { price: COLONES_INPUT_MESSAGE }, formError: null },
      });
      if (!submission.ok) expect(planFieldToFocus(submission.feedback)).toBe('price');
    },
  );

  it('ubica cada error del canal en su campo', () => {
    expect(fieldOfPlanErrorCode(DUPLICATE_PLAN_NAME_CODE)).toBe('name');
    expect(fieldOfPlanErrorCode('plan-name-empty')).toBe('name');
    expect(fieldOfPlanErrorCode('plan-name-too-long')).toBe('name');
    expect(fieldOfPlanErrorCode('price-not-positive')).toBe('price');
    expect(fieldOfPlanErrorCode('currency-invalid')).toBeNull();
    expect(fieldOfPlanErrorCode('plan-save-failed')).toBeNull();
    expect(fieldOfPlanErrorCode('plan-not-found')).toBeNull();
  });

  it('muestra el nombre repetido junto al nombre', () => {
    const feedback = planFeedbackFromErrors(
      errorsOf(duplicatePlanName()),
      PLAN_SAVE_UNEXPECTED_MESSAGE,
    );
    expect(feedback).toEqual({
      fieldErrors: { name: errorsOf(duplicatePlanName())[0]?.message },
      formError: null,
    });
    expect(planFieldToFocus(feedback)).toBe('name');
  });

  it('muestra la falla al guardar como aviso del formulario con el mensaje del canal', () => {
    const saveFailed = { code: 'plan-save-failed', message: 'No se pudo guardar el plan.' };
    expect(planFeedbackFromErrors([saveFailed], PLAN_SAVE_UNEXPECTED_MESSAGE)).toEqual({
      fieldErrors: {},
      formError: 'No se pudo guardar el plan.',
    });
  });

  it('usa el mensaje de respaldo si el canal no dice nada', () => {
    expect(planFeedbackFromErrors([], PLAN_SAVE_UNEXPECTED_MESSAGE)).toEqual({
      ...NO_PLAN_FEEDBACK,
      formError: PLAN_SAVE_UNEXPECTED_MESSAGE,
    });
    expect(firstErrorMessage([], 'respaldo')).toBe('respaldo');
    expect(firstErrorMessage([{ code: 'x', message: 'primero' }], 'respaldo')).toBe('primero');
  });

  it('enfoca el nombre si hay errores en ambos campos', () => {
    expect(planFieldToFocus({ fieldErrors: { name: 'a', price: 'b' }, formError: null })).toBe(
      'name',
    );
  });
});
