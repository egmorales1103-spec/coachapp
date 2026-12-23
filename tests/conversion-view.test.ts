import { describe, expect, it } from 'vitest';
import {
  activePlans,
  CHARGE_COUNT_CHANGED_MESSAGE,
  CONVERT_TO_CLIENT_LABEL,
  canStartConversion,
  checkConversionInput,
  conversionFailure,
  conversionLoadFailureMessage,
  conversionRequest,
  createPreviewRequests,
  firstChargeGeneratedOn,
  initialConversionValues,
  MANY_CHARGES_THRESHOLD,
  manyChargesWarning,
  NO_PLAN_OPTION,
  PLAN_MISSING_REASON,
  PREVIEW_LOADING_REASON,
  type PreviewState,
  planOptionLabel,
  planOptions,
  previewChargeRows,
  previewTitle,
  START_ON_MISSING_REASON,
  submitBlockedReason,
  submitLabel,
} from '../src/renderer/src/memberships/conversion-view';
import { formatMoney } from '../src/renderer/src/money/money-format';
import type { ContactStage } from '../src/shared/contact';
import type { ConversionPreview } from '../src/shared/membership';
import type { Plan } from '../src/shared/plan';
import { generateCharges } from '../src/shared/rules/billing';
import { type IsoDate, parseIsoDate } from '../src/shared/rules/date';
import { validateMembership } from '../src/shared/rules/membership';

const NBSP = ' ';
const TODAY = '2026-12-04' as IsoDate;

const mensual: Plan = {
  id: 1,
  name: 'Mensual',
  price_cents: 2_500_000,
  currency: 'CRC',
  created_on: '2026-11-01',
  deactivated_on: null,
};

const trimestral: Plan = {
  ...mensual,
  id: 2,
  name: 'Trimestral',
  price_cents: 6_000_000,
  deactivated_on: '2026-11-20',
};

function previewFor(startOn: string, today: IsoDate = TODAY): ConversionPreview {
  const start = parseIsoDate(startOn);
  if (!start.ok) throw new Error(`fecha de prueba inválida: ${startOn}`);
  const terms = validateMembership({
    startDate: start.value,
    amountCents: mensual.price_cents,
    currency: mensual.currency,
  });
  if (!terms.ok) throw new Error('membresía de prueba inválida');
  const { charges } = generateCharges(terms.value, [], today, null);
  return { price: terms.value.price, charges, chargeCount: charges.length };
}

function readyPreview(startOn: string, today: IsoDate = TODAY): PreviewState {
  return { status: 'ready', input: { planId: 1, startOn }, preview: previewFor(startOn, today) };
}

describe('quién puede convertirse en cliente', () => {
  it.each<[ContactStage, boolean]>([
    ['lead', true],
    ['contactado', true],
    ['negociando', true],
    ['cliente', false],
    ['ex_cliente', false],
    ['perdido', false],
  ])('%s → %s', (stage, expected) => {
    expect(canStartConversion(stage)).toBe(expected);
  });
});

describe('planes para elegir', () => {
  it('muestra solo los activos, con su precio', () => {
    const plans = activePlans([mensual, trimestral]);
    expect(plans).toEqual([mensual]);
    expect(planOptionLabel(mensual)).toBe(
      `Mensual · ${formatMoney({ amountCents: 2_500_000, currency: 'CRC' })}`,
    );
    expect(planOptionLabel(mensual)).toBe(`Mensual · ₡25${NBSP}000`);
  });

  it('empieza sin plan elegido', () => {
    expect(planOptions([mensual])).toEqual([
      NO_PLAN_OPTION,
      { value: '1', label: planOptionLabel(mensual) },
    ]);
  });

  it('precarga la fecha de inicio con el hoy del canal', () => {
    expect(initialConversionValues('2026-12-04')).toEqual({ planId: '', startOn: '2026-12-04' });
  });
});

describe('datos para pedir la vista previa', () => {
  it('sin plan no se pide y se dice por qué', () => {
    expect(checkConversionInput({ planId: '', startOn: '2026-12-04' })).toEqual({
      status: 'missing',
      reason: PLAN_MISSING_REASON,
    });
  });

  it('sin fecha (vacía o incompleta) no se pide y se dice por qué', () => {
    expect(checkConversionInput({ planId: '1', startOn: '' })).toEqual({
      status: 'missing',
      reason: START_ON_MISSING_REASON,
    });
  });

  it('un plan que no es un número positivo cuenta como faltante', () => {
    expect(checkConversionInput({ planId: 'abc', startOn: '2026-12-04' }).status).toBe('missing');
    expect(checkConversionInput({ planId: '0', startOn: '2026-12-04' }).status).toBe('missing');
  });

  it('con plan y fecha queda lista', () => {
    expect(checkConversionInput({ planId: '1', startOn: '2026-09-15' })).toEqual({
      status: 'ready',
      input: { planId: 1, startOn: '2026-09-15' },
    });
  });
});

describe('texto de la vista previa', () => {
  it('inicio 2026-09-15: se crearán 3 cobros, septiembre, octubre y noviembre', () => {
    const preview = previewFor('2026-09-15');
    expect(previewTitle(preview.charges.length, '2026-09-15')).toBe('Se crearán 3 cobros:');
    expect(previewChargeRows(preview).map((row) => [row.month, row.dueOn])).toEqual([
      ['Septiembre 2026', expect.stringMatching(/^15 sept? 2026$/)],
      ['Octubre 2026', '15 oct 2026'],
      ['Noviembre 2026', '15 nov 2026'],
    ]);
    expect(previewChargeRows(preview)[0]?.amount).toEqual({
      amountCents: 2_500_000,
      currency: 'CRC',
    });
    expect(manyChargesWarning(preview)).toBeNull();
  });

  it('inicio hoy: se creará 1 cobro', () => {
    const preview = previewFor('2026-12-04');
    expect(preview.charges).toHaveLength(1);
    expect(previewTitle(1, '2026-12-04')).toBe('Se creará 1 cobro:');
  });

  it('inicio 2026-12-20: ningún cobro todavía, el primero se genera el 13 dic 2026', () => {
    const preview = previewFor('2026-12-20');
    expect(preview.charges).toHaveLength(0);
    expect(firstChargeGeneratedOn('2026-12-20')).toBe('2026-12-13');
    expect(previewTitle(0, '2026-12-20')).toBe(
      'Todavía no se crea ningún cobro; el primero se genera el 13 dic 2026.',
    );
  });

  it('la fecha del primer cobro cruza de año y de mes', () => {
    expect(firstChargeGeneratedOn('2027-01-03')).toBe('2026-12-27');
    expect(firstChargeGeneratedOn('2027-03-05')).toBe('2027-02-26');
  });

  it('sin fecha válida, el caso 0 no inventa una fecha', () => {
    expect(firstChargeGeneratedOn('2026-02-30')).toBeNull();
    expect(previewTitle(0, '')).toBe('Todavía no se crea ningún cobro.');
  });

  it(`inicio 2024-09-15: aviso de más de ${MANY_CHARGES_THRESHOLD} cobros desde sep 2024`, () => {
    const preview = previewFor('2024-09-15');
    expect(preview.charges).toHaveLength(27);
    expect(manyChargesWarning(preview)).toMatch(
      /^Se crearán 27 cobros de una vez, desde sept? 2024\.$/,
    );
  });

  it('con exactamente 12 cobros no hay aviso; con 13 sí', () => {
    const twelve = previewFor('2025-12-15');
    expect(twelve.charges).toHaveLength(12);
    expect(manyChargesWarning(twelve)).toBeNull();
    const thirteen = previewFor('2025-11-15');
    expect(thirteen.charges).toHaveLength(13);
    expect(manyChargesWarning(thirteen)).toBe('Se crearán 13 cobros de una vez, desde nov 2025.');
  });
});

describe('botón de confirmar', () => {
  it.each([
    [0, CONVERT_TO_CLIENT_LABEL],
    [1, 'Convertir y crear 1 cobro'],
    [3, 'Convertir y crear 3 cobros'],
    [24, 'Convertir y crear 24 cobros'],
  ])('%i cobros → «%s»', (count, label) => {
    expect(submitLabel(count)).toBe(label);
  });

  it('dice por qué está desactivado sin vista previa válida', () => {
    expect(submitBlockedReason({ status: 'missing', reason: PLAN_MISSING_REASON })).toBe(
      PLAN_MISSING_REASON,
    );
    expect(submitBlockedReason({ status: 'loading' })).toBe(PREVIEW_LOADING_REASON);
    expect(submitBlockedReason(readyPreview('2026-09-15'))).toBeNull();
  });
});

describe('pedido de conversión', () => {
  it('manda la cantidad de cobros mostrada y los datos de la vista previa', () => {
    const shown = readyPreview('2026-09-15');
    expect(conversionRequest(7, shown)).toEqual({
      contactId: 7,
      planId: 1,
      startOn: '2026-09-15',
      expectedChargeCount: 3,
    });
  });

  it('con 0 cobros manda 0', () => {
    expect(conversionRequest(7, readyPreview('2026-12-20'))?.expectedChargeCount).toBe(0);
  });

  it('sin vista previa lista no hay pedido', () => {
    expect(conversionRequest(7, { status: 'loading' })).toBeNull();
    expect(conversionRequest(7, { status: 'failed', message: 'x' })).toBeNull();
    expect(conversionRequest(7, { status: 'missing', reason: PLAN_MISSING_REASON })).toBeNull();
  });

  it('si «hoy» cambia entre vista previa y conversión, la nueva vista previa da otra cantidad', () => {
    const before = conversionRequest(7, readyPreview('2026-09-15', '2026-12-04' as IsoDate));
    const after = conversionRequest(7, readyPreview('2026-09-15', '2026-12-08' as IsoDate));
    expect(before?.expectedChargeCount).toBe(3);
    expect(after?.expectedChargeCount).toBe(4);
  });
});

describe('respuestas de la vista previa fuera de orden', () => {
  it('solo vale la de la última pregunta', () => {
    const requests = createPreviewRequests();
    const first = requests.start();
    const second = requests.start();
    expect(requests.isLatest(first)).toBe(false);
    expect(requests.isLatest(second)).toBe(true);
  });

  it('una pregunta nueva sin enviar (datos incompletos) también invalida la anterior', () => {
    const requests = createPreviewRequests();
    const sent = requests.start();
    requests.start();
    expect(requests.isLatest(sent)).toBe(false);
  });
});

describe('errores al convertir', () => {
  const fallback = 'mensaje de respaldo';

  it('charge-count-changed pide revisar y confirmar de nuevo', () => {
    expect(
      conversionFailure(
        [{ code: 'charge-count-changed', message: 'ahora se crearían 4' }],
        fallback,
      ),
    ).toEqual({ kind: 'charge-count-changed', message: CHARGE_COUNT_CHANGED_MESSAGE });
  });

  it.each(['stage-unchanged', 'contact-not-found', 'contact-id-invalid'])(
    '%s recarga el contacto y muestra su mensaje',
    (code) => {
      expect(conversionFailure([{ code, message: 'Mensaje del canal' }], fallback)).toEqual({
        kind: 'contact-stale',
        message: 'Mensaje del canal',
      });
    },
  );

  it.each([
    'plan-inactive',
    'plan-not-found',
    'duplicate-membership',
    'conversion-failed',
    'plan-required',
    'start-date-required',
    'date-invalid',
    'date-out-of-range',
    'expected-charge-count-invalid',
    'stage-reentry-required',
  ])('%s se muestra con su mensaje y el formulario sigue abierto', (code) => {
    expect(conversionFailure([{ code, message: 'Mensaje del canal' }], fallback)).toEqual({
      kind: 'message',
      message: 'Mensaje del canal',
    });
  });

  it('sin errores usa el mensaje de respaldo', () => {
    expect(conversionFailure([], fallback)).toEqual({ kind: 'message', message: fallback });
  });

  it('al cargar planes, muestra el mensaje del canal o uno general', () => {
    expect(conversionLoadFailureMessage([{ code: 'x', message: 'Base bloqueada' }])).toBe(
      'Base bloqueada',
    );
    expect(conversionLoadFailureMessage([])).toBe(
      'No se pudieron cargar los planes. Intentá de nuevo.',
    );
  });
});
