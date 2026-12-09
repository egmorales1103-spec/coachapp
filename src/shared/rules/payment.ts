import { fail, type Result } from '../result';
import { type ChargeState, chargeStatus } from './billing';
import { trimBorderBlanks } from './contact';
import { type IsoDate, parseIsoDate } from './date';

const PAID_ON_INPUT_MAX_LENGTH = 100;

const isMissing = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' &&
    value.length <= PAID_ON_INPUT_MAX_LENGTH &&
    trimBorderBlanks(value) === '');

export function validatePaidOn(rawPaidOn: unknown, today: IsoDate): Result<IsoDate> {
  if (isMissing(rawPaidOn)) {
    return fail('paid-on-required', 'Elegí la fecha en que se recibió el pago.');
  }
  const paidOn = parseIsoDate(rawPaidOn);
  if (!paidOn.ok) return paidOn;
  if (paidOn.value > today) {
    return fail('paid-on-future', 'La fecha de pago no puede ser posterior a hoy.');
  }
  return paidOn;
}

export function validatePayment(
  charge: ChargeState,
  rawPaidOn: unknown,
  today: IsoDate,
): Result<IsoDate> {
  const paidOn = validatePaidOn(rawPaidOn, today);
  if (!paidOn.ok) return paidOn;
  const status = chargeStatus(charge, today);
  if (!status.ok) return status;
  if (status.value === 'pagado') {
    return fail('charge-already-paid', 'Este cobro ya está pagado. No se registró otro pago.');
  }
  if (status.value === 'anulado') {
    return fail(
      'charge-voided',
      'Este cobro está anulado. Para cobrarlo, primero hay que deshacer la anulación.',
    );
  }
  return paidOn;
}
