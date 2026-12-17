import type { ContactCharge } from '../../shared/membership';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result, type RuleError } from '../../shared/result';
import { chargeStatus } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
import { validatePaidOn, validatePayment } from '../../shared/rules/payment';
import { type VoidReason, validateVoidReason } from '../../shared/rules/void-reason';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import type { LogArea } from '../error-log/entry';
import { logFailure } from '../error-log/error-log';
import { readId, readToday } from '../handler-input';
import { chargeStateOf, findChargeById, insertPaymentEvent, markChargePaid } from './repository';
import { undoChargeVoid, voidCharge, voidPayment } from './voids';

interface PaymentRequest {
  chargeId: number;
  paidOn: IsoDate;
}

const INVALID_CHARGE_ID: RuleError = {
  code: 'charge-id-invalid',
  message: 'El identificador del cobro no es válido.',
};

const MISSING_CHARGE_ID: RuleError = {
  code: 'charge-id-invalid',
  message: 'Falta el cobro que se va a pagar.',
};

const paymentFailed = () =>
  fail(
    'payment-failed',
    'No se pudo registrar el pago; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

function validatePaymentRequest(input: unknown, todayDate: IsoDate): Result<PaymentRequest> {
  const errors: RuleError[] = [];
  const charge = readId(input, 'chargeId', MISSING_CHARGE_ID, INVALID_CHARGE_ID);
  if (charge.error) errors.push(charge.error);
  const paidOn = validatePaidOn(readOwnField(input, 'paidOn'), todayDate);
  if (!paidOn.ok) errors.push(...paidOn.errors);
  if (charge.value === undefined || !paidOn.ok) return { ok: false, errors };
  return ok({ chargeId: charge.value, paidOn: paidOn.value });
}

export function payChargeHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactCharge> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = validatePaymentRequest(input, todayDate.value);
    if (!request.ok) return request;
    const { chargeId, paidOn } = request.value;
    return db
      .transaction((): Result<ContactCharge> => {
        const charge = findChargeById(db, chargeId);
        if (charge === undefined) return fail('charge-not-found', 'No se encontró el cobro.');
        const payment = validatePayment(chargeStateOf(charge), paidOn, todayDate.value);
        if (!payment.ok) return payment;
        if (markChargePaid(db, chargeId, payment.value) !== 1) {
          throw new Error('el cobro cambió durante el pago');
        }
        insertPaymentEvent(db, chargeId, payment.value, todayDate.value);
        const paid = { ...charge, paid_on: payment.value };
        const status = chargeStatus(chargeStateOf(paid), todayDate.value);
        if (!status.ok) throw new Error('el cobro pagado quedó en un estado inconsistente');
        return ok({ ...paid, status: status.value });
      })
      .immediate();
  } catch (error) {
    return logFailure('charges:pay', error, paymentFailed());
  }
}

type VoidOperationFn = (
  db: AppDatabase,
  chargeId: number,
  reason: VoidReason,
  today: IsoDate,
) => Result<ContactCharge>;

interface VoidRequest {
  chargeId: number;
  reason: VoidReason;
}

const MISSING_VOID_CHARGE_ID: RuleError = {
  code: 'charge-id-invalid',
  message: 'Falta el cobro que se va a cambiar.',
};

const voidFailed = () =>
  fail(
    'void-failed',
    'No se pudo guardar el cambio del cobro; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

function validateVoidRequest(input: unknown): Result<VoidRequest> {
  const errors: RuleError[] = [];
  const charge = readId(input, 'chargeId', MISSING_VOID_CHARGE_ID, INVALID_CHARGE_ID);
  if (charge.error) errors.push(charge.error);
  const reason = validateVoidReason(readOwnField(input, 'reason'));
  if (!reason.ok) errors.push(...reason.errors);
  if (charge.value === undefined || !reason.ok) return { ok: false, errors };
  return ok({ chargeId: charge.value, reason: reason.value });
}

function runVoidOperation(
  channel: LogArea,
  operation: VoidOperationFn,
  db: AppDatabase,
  input: unknown,
  today: () => string,
): Result<ContactCharge> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = validateVoidRequest(input);
    if (!request.ok) return request;
    const { chargeId, reason } = request.value;
    return db.transaction(() => operation(db, chargeId, reason, todayDate.value)).immediate();
  } catch (error) {
    return logFailure(channel, error, voidFailed());
  }
}

export const voidPaymentHandler = (
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactCharge> => runVoidOperation('charges:voidPayment', voidPayment, db, input, today);

export const voidChargeHandler = (
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactCharge> => runVoidOperation('charges:void', voidCharge, db, input, today);

export const undoChargeVoidHandler = (
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactCharge> => runVoidOperation('charges:undoVoid', undoChargeVoid, db, input, today);
