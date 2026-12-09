import type { ContactCharge } from '../../shared/membership';
import { fail, ok, type Result } from '../../shared/result';
import { chargeStatus, checkVoidOperation, type VoidOperation } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
import type { VoidReason } from '../../shared/rules/void-reason';
import type { AppDatabase } from '../db/open';
import {
  chargeStateOf,
  clearChargePayment,
  clearChargeVoid,
  findChargeById,
  insertReasonedEvent,
  markChargeVoided,
  type ReasonedEventKind,
} from './repository';

interface VoidTransition {
  operation: VoidOperation;
  eventKind: ReasonedEventKind;
  updateCharge: (db: AppDatabase, chargeId: number, today: IsoDate) => number;
}

const PAYMENT_VOID: VoidTransition = {
  operation: 'void-payment',
  eventKind: 'payment_voided',
  updateCharge: (db, chargeId) => clearChargePayment(db, chargeId),
};

const CHARGE_VOID: VoidTransition = {
  operation: 'void-charge',
  eventKind: 'charge_voided',
  updateCharge: markChargeVoided,
};

const VOID_UNDO: VoidTransition = {
  operation: 'undo-void',
  eventKind: 'charge_void_undone',
  updateCharge: (db, chargeId) => clearChargeVoid(db, chargeId),
};

function applyVoidTransition(
  transition: VoidTransition,
  db: AppDatabase,
  chargeId: number,
  reason: VoidReason,
  today: IsoDate,
): Result<ContactCharge> {
  const charge = findChargeById(db, chargeId);
  if (charge === undefined) return fail('charge-not-found', 'No se encontró el cobro.');
  const allowed = checkVoidOperation(transition.operation, chargeStateOf(charge), today);
  if (!allowed.ok) return allowed;
  if (transition.updateCharge(db, chargeId, today) !== 1) {
    throw new Error('el cobro cambió durante la anulación');
  }
  insertReasonedEvent(db, chargeId, transition.eventKind, reason, today);
  const updated = findChargeById(db, chargeId);
  if (updated === undefined) throw new Error('el cobro desapareció durante la anulación');
  const status = chargeStatus(chargeStateOf(updated), today);
  if (!status.ok) throw new Error('el cobro quedó en un estado inconsistente');
  return ok({ ...updated, status: status.value });
}

export const voidPayment = (
  db: AppDatabase,
  chargeId: number,
  reason: VoidReason,
  today: IsoDate,
): Result<ContactCharge> => applyVoidTransition(PAYMENT_VOID, db, chargeId, reason, today);

export const voidCharge = (
  db: AppDatabase,
  chargeId: number,
  reason: VoidReason,
  today: IsoDate,
): Result<ContactCharge> => applyVoidTransition(CHARGE_VOID, db, chargeId, reason, today);

export const undoChargeVoid = (
  db: AppDatabase,
  chargeId: number,
  reason: VoidReason,
  today: IsoDate,
): Result<ContactCharge> => applyVoidTransition(VOID_UNDO, db, chargeId, reason, today);
