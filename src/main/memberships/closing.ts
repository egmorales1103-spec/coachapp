import type { Contact } from '../../shared/contact';
import type {
  Charge,
  ClosingPreview,
  ContactCharge,
  Membership,
  MembershipClosing,
} from '../../shared/membership';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result, type RuleError } from '../../shared/result';
import { chargeStatus, generateCharges, type PlannedCharge } from '../../shared/rules/billing';
import type { IsoDate, Period } from '../../shared/rules/date';
import { validateClosingDate, validateMembership } from '../../shared/rules/membership';
import { canChangeStage } from '../../shared/rules/stage';
import { type VoidReason, validateVoidReason } from '../../shared/rules/void-reason';
import { chargeStateOf } from '../charges/repository';
import { voidCharge } from '../charges/voids';
import { localToday } from '../clock';
import { findContactById, insertStageChange, updateContactStage } from '../contacts/repository';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { readId, readToday } from '../handler-input';
import {
  closeMembership,
  countActiveMembershipsOfContact,
  findMembershipById,
  insertCharge,
  listChargesOfMembership,
} from './repository';

interface ClosingRequest {
  membershipId: number;
  closedOn: IsoDate;
}

interface CloseRequest extends ClosingRequest {
  voidChargeIds: number[];
  voidReason: VoidReason | null;
  becomeFormerClient: boolean;
  expectedPosteriorChargeIds: number[];
}

interface ClosingPlan {
  membership: Membership;
  contact: Contact;
  generated: PlannedCharge[];
  existing: Charge[];
  posterior: Charge[];
}

const MEMBERSHIP_ID_INVALID: RuleError = {
  code: 'membership-id-invalid',
  message: 'El identificador de la membresía no es válido.',
};

const VOID_CHARGE_IDS_INVALID: RuleError = {
  code: 'void-charge-ids-invalid',
  message: 'La lista de cobros a anular no es válida.',
};

const EXPECTED_POSTERIOR_INVALID: RuleError = {
  code: 'expected-posterior-invalid',
  message:
    'Faltan los cobros posteriores de la vista previa. Volvé a pedir la vista previa antes de confirmar.',
};

const FORMER_CLIENT_NOT_ALLOWED_MESSAGE =
  'La persona no puede pasar a ex cliente: tiene que estar en cliente y sin otras membresías activas.';

const closingFailed = () =>
  fail(
    'closing-failed',
    'No se pudo cerrar la membresía; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const closingPreviewFailed = () =>
  fail(
    'closing-preview-failed',
    'No se pudo calcular la vista previa del cierre. Intentá de nuevo.',
  );

const formerClientNotAllowed = () =>
  fail('former-client-not-allowed', FORMER_CLIENT_NOT_ALLOWED_MESSAGE);

function readIdList(input: unknown, field: string, invalid: RuleError): Result<number[]> {
  const value = readOwnField(input, field);
  if (!Array.isArray(value)) return { ok: false, errors: [invalid] };
  const ids: unknown[] = value;
  const valid = ids.every((id) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0);
  if (!valid || new Set(ids).size !== ids.length) return { ok: false, errors: [invalid] };
  return ok(ids as number[]);
}

function readClosingRequest(input: unknown, today: IsoDate): Result<ClosingRequest> {
  const errors: RuleError[] = [];
  const membership = readId(input, 'membershipId', MEMBERSHIP_ID_INVALID, MEMBERSHIP_ID_INVALID);
  if (membership.error) errors.push(membership.error);
  const closedOn = validateClosingDate(readOwnField(input, 'closedOn'), today);
  if (!closedOn.ok) errors.push(...closedOn.errors);
  if (membership.value === undefined || !closedOn.ok) return { ok: false, errors };
  return ok({ membershipId: membership.value, closedOn: closedOn.value });
}

function readCloseRequest(input: unknown, today: IsoDate): Result<CloseRequest> {
  const base = readClosingRequest(input, today);
  const errors: RuleError[] = base.ok ? [] : [...base.errors];
  const voidIds = readIdList(input, 'voidChargeIds', VOID_CHARGE_IDS_INVALID);
  if (!voidIds.ok) errors.push(...voidIds.errors);
  const expected = readIdList(input, 'expectedPosteriorChargeIds', EXPECTED_POSTERIOR_INVALID);
  if (!expected.ok) errors.push(...expected.errors);
  const becomeFormerClient = readOwnField(input, 'becomeFormerClient');
  if (typeof becomeFormerClient !== 'boolean') {
    errors.push({
      code: 'become-former-client-invalid',
      message: 'Indicá si la persona pasa a ex cliente.',
    });
  }
  let voidReason: VoidReason | null = null;
  if (voidIds.ok && voidIds.value.length > 0) {
    const reason = validateVoidReason(readOwnField(input, 'voidReason'));
    if (reason.ok) voidReason = reason.value;
    else errors.push(...reason.errors);
  }
  if (errors.length > 0 || !base.ok || !voidIds.ok || !expected.ok) return { ok: false, errors };
  return ok({
    ...base.value,
    voidChargeIds: voidIds.value,
    voidReason,
    becomeFormerClient: becomeFormerClient === true,
    expectedPosteriorChargeIds: expected.value,
  });
}

export function checkFormerClientAllowed(
  db: AppDatabase,
  contact: Contact,
  ignoredMembershipId: number | null,
): Result<void> {
  const allowed = canChangeStage(contact.stage, 'ex_cliente', 'membership-closed');
  if (!allowed.ok) return formerClientNotAllowed();
  if (countActiveMembershipsOfContact(db, contact.id, ignoredMembershipId) > 0) {
    return formerClientNotAllowed();
  }
  return ok(undefined);
}

function planClosing(db: AppDatabase, request: ClosingRequest): Result<ClosingPlan> {
  const membership = findMembershipById(db, request.membershipId);
  if (membership === undefined) {
    return fail('membership-not-found', 'No se encontró la membresía.');
  }
  if (membership.closed_on !== null) {
    return fail('membership-already-closed', 'Esta membresía ya está cerrada.');
  }
  const contact = findContactById(db, membership.contact_id);
  if (contact === undefined) throw new Error('la membresía no tiene contacto');
  const terms = validateMembership({
    startDate: membership.start_on,
    dayOfMonth: membership.day_of_month,
    amountCents: membership.price_cents,
    currency: membership.currency,
  });
  if (!terms.ok) return terms;
  const existing = listChargesOfMembership(db, membership.id);
  const { charges } = generateCharges(
    terms.value,
    existing.map((charge) => charge.period as Period),
    request.closedOn,
    null,
  );
  return ok({
    membership,
    contact,
    existing,
    generated: charges.filter((charge) => charge.dueDate <= request.closedOn),
    posterior: existing.filter((charge) => charge.due_on > request.closedOn),
  });
}

function withStatus(charge: Charge, today: IsoDate): ContactCharge {
  const status = chargeStatus(chargeStateOf(charge), today);
  if (!status.ok) throw new Error('el cobro está en un estado inconsistente');
  return { ...charge, status: status.value };
}

function debtOf(plan: ClosingPlan, closedOn: IsoDate): ClosingPreview['debt'] {
  const owed = plan.existing.filter(
    (charge) => charge.paid_on === null && charge.voided_on === null && charge.due_on <= closedOn,
  );
  const totalCents =
    owed.reduce((sum, charge) => sum + charge.amount_cents, 0) +
    plan.generated.reduce((sum, charge) => sum + charge.amount.amountCents, 0);
  return {
    chargeCount: owed.length + plan.generated.length,
    total: { amountCents: totalCents, currency: plan.membership.currency },
  };
}

const asksFormerClient = (db: AppDatabase, plan: ClosingPlan): boolean =>
  checkFormerClientAllowed(db, plan.contact, plan.membership.id).ok;

export function previewCloseHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ClosingPreview> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = readClosingRequest(input, todayDate.value);
    if (!request.ok) return request;
    const plan = planClosing(db, request.value);
    if (!plan.ok) return plan;
    return ok({
      closedOn: request.value.closedOn,
      generatedCharges: plan.value.generated,
      posteriorCharges: plan.value.posterior.map((charge) => withStatus(charge, todayDate.value)),
      debt: debtOf(plan.value, request.value.closedOn),
      asksFormerClient: asksFormerClient(db, plan.value),
    });
  } catch (error) {
    return logFailure('memberships:previewClose', error, closingPreviewFailed());
  }
}

const sameIds = (first: readonly number[], second: readonly number[]): boolean =>
  first.length === second.length && [...first].sort().join() === [...second].sort().join();

function checkVoidTargets(plan: ClosingPlan, request: CloseRequest): Result<void> {
  if (
    !sameIds(
      plan.posterior.map((charge) => charge.id),
      request.expectedPosteriorChargeIds,
    )
  ) {
    return fail(
      'posterior-charges-changed',
      'Los cobros posteriores al cierre cambiaron. Revisá la vista previa y confirmá de nuevo.',
    );
  }
  const voidable = new Set(
    plan.posterior
      .filter((charge) => charge.paid_on === null && charge.voided_on === null)
      .map((charge) => charge.id),
  );
  if (!request.voidChargeIds.every((id) => voidable.has(id))) {
    return fail(
      'void-charge-not-allowed',
      'Solo se pueden anular cobros posteriores al cierre de esta membresía que no estén pagados ni anulados.',
    );
  }
  return ok(undefined);
}

function applyClosing(
  db: AppDatabase,
  plan: ClosingPlan,
  request: CloseRequest,
  today: IsoDate,
): MembershipClosing {
  const generatedCharges = plan.generated.map((charge) =>
    insertCharge(db, plan.membership.id, charge, today),
  );
  if (closeMembership(db, plan.membership.id, request.closedOn) !== 1) {
    throw new Error('la membresía cambió durante el cierre');
  }
  const voidedCharges = request.voidChargeIds.map((chargeId) => {
    if (request.voidReason === null) throw new Error('falta el motivo de la anulación');
    const voided = voidCharge(db, chargeId, request.voidReason, today);
    if (!voided.ok) throw new Error('no se pudo anular un cobro posterior');
    return voided.value;
  });
  let contact = plan.contact;
  if (request.becomeFormerClient) {
    const updated = updateContactStage(db, contact.id, 'ex_cliente');
    if (updated === undefined) throw new Error('el contacto desapareció durante el cierre');
    insertStageChange(db, contact.id, contact.stage, 'ex_cliente', today);
    contact = updated;
  }
  const membership = findMembershipById(db, plan.membership.id);
  if (membership === undefined) throw new Error('la membresía desapareció durante el cierre');
  return { membership, generatedCharges, voidedCharges, contact };
}

export function closeMembershipHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<MembershipClosing> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = readCloseRequest(input, todayDate.value);
    if (!request.ok) return request;
    return db
      .transaction((): Result<MembershipClosing> => {
        const plan = planClosing(db, request.value);
        if (!plan.ok) return plan;
        const targets = checkVoidTargets(plan.value, request.value);
        if (!targets.ok) return targets;
        if (request.value.becomeFormerClient) {
          const allowed = checkFormerClientAllowed(
            db,
            plan.value.contact,
            plan.value.membership.id,
          );
          if (!allowed.ok) return allowed;
        }
        return ok(applyClosing(db, plan.value, request.value, todayDate.value));
      })
      .immediate();
  } catch (error) {
    return logFailure('memberships:close', error, closingFailed());
  }
}
