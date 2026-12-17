import type { DayChange, DayChangePreview, Membership } from '../../shared/membership';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result, type RuleError } from '../../shared/result';
import { generateCharges, nextDueDate, type PlannedCharge } from '../../shared/rules/billing';
import type { IsoDate, Period } from '../../shared/rules/date';
import { MEMBERSHIP_DAY_MAX, validateMembership } from '../../shared/rules/membership';
import { parseLastSeenOn } from '../charge-generation/generate';
import { readLastSeenOn } from '../charge-generation/repository';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { readId, readToday } from '../handler-input';
import {
  findMembershipById,
  insertCharge,
  listChargesOfMembership,
  updateMembershipDay,
} from './repository';

interface DayChangeRequest {
  membershipId: number;
  dayOfMonth: number;
}

interface UpdateDayRequest extends DayChangeRequest {
  expectedChargeCount: number;
}

interface DayChangePlan {
  membership: Membership;
  preview: DayChangePreview;
  unchanged: boolean;
}

const MEMBERSHIP_ID_INVALID: RuleError = {
  code: 'membership-id-invalid',
  message: 'El identificador de la membresía no es válido.',
};

const DAY_INVALID: RuleError = {
  code: 'day-invalid',
  message: `El día de la membresía debe ser un entero entre 1 y ${MEMBERSHIP_DAY_MAX}.`,
};

const LAST_SEEN_INVALID: RuleError = {
  code: 'last-seen-invalid',
  message:
    'La fecha guardada de la última apertura no es válida. No se cambió nada; avisá al soporte.',
};

const EXPECTED_INVALID: RuleError = {
  code: 'expected-charge-count-invalid',
  message:
    'Falta la cantidad de cobros de la vista previa. Volvé a pedir la vista previa antes de confirmar.',
};

const dayChangeFailed = () =>
  fail(
    'day-change-failed',
    'No se pudo cambiar el día; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const dayChangePreviewFailed = () =>
  fail(
    'day-change-preview-failed',
    'No se pudo calcular la vista previa del cambio de día. Intentá de nuevo.',
  );

function readDayChangeRequest(input: unknown): Result<DayChangeRequest> {
  const errors: RuleError[] = [];
  const membership = readId(input, 'membershipId', MEMBERSHIP_ID_INVALID, MEMBERSHIP_ID_INVALID);
  if (membership.error) errors.push(membership.error);
  const day = readOwnField(input, 'dayOfMonth');
  const dayValid =
    typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= MEMBERSHIP_DAY_MAX;
  if (!dayValid) errors.push(DAY_INVALID);
  if (membership.value === undefined || !dayValid) return { ok: false, errors };
  return ok({ membershipId: membership.value, dayOfMonth: day });
}

function readUpdateDayRequest(input: unknown): Result<UpdateDayRequest> {
  const base = readDayChangeRequest(input);
  const expected = readOwnField(input, 'expectedChargeCount');
  const expectedValid =
    typeof expected === 'number' && Number.isSafeInteger(expected) && expected >= 0;
  if (!base.ok) {
    return expectedValid ? base : { ok: false, errors: [...base.errors, EXPECTED_INVALID] };
  }
  if (!expectedValid) return { ok: false, errors: [EXPECTED_INVALID] };
  return ok({ ...base.value, expectedChargeCount: expected });
}

function planDayChange(
  db: AppDatabase,
  request: DayChangeRequest,
  today: IsoDate,
): Result<DayChangePlan> {
  const membership = findMembershipById(db, request.membershipId);
  if (membership === undefined) {
    return fail('membership-not-found', 'No se encontró la membresía.');
  }
  if (membership.closed_on !== null) {
    return fail(
      'membership-closed',
      'La membresía está cerrada: ya no genera cobros, así que su día no se puede cambiar.',
    );
  }
  const terms = validateMembership({
    startDate: membership.start_on,
    dayOfMonth: request.dayOfMonth,
    amountCents: membership.price_cents,
    currency: membership.currency,
  });
  if (!terms.ok) return terms;
  const lastSeenOn = parseLastSeenOn(readLastSeenOn(db));
  if (!lastSeenOn.ok) return { ok: false, errors: [LAST_SEEN_INVALID] };
  const existingPeriods = listChargesOfMembership(db, membership.id).map(
    (charge) => charge.period as Period,
  );
  const unchanged = membership.day_of_month === request.dayOfMonth;
  const generation = unchanged
    ? { charges: [] as PlannedCharge[], warning: null }
    : generateCharges(terms.value, existingPeriods, today, lastSeenOn.value);
  const periodsAfter = [...existingPeriods, ...generation.charges.map((charge) => charge.period)];
  return ok({
    membership,
    unchanged,
    preview: {
      currentDay: membership.day_of_month,
      newDay: request.dayOfMonth,
      nextDueDate: nextDueDate(terms.value, periodsAfter, today),
      createdCharges: generation.charges,
      chargeCount: generation.charges.length,
      warning: generation.warning,
    },
  });
}

export function previewDayChangeHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<DayChangePreview> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = readDayChangeRequest(input);
    if (!request.ok) return request;
    const plan = planDayChange(db, request.value, todayDate.value);
    if (!plan.ok) return plan;
    return ok(plan.value.preview);
  } catch (error) {
    return logFailure('memberships:previewDayChange', error, dayChangePreviewFailed());
  }
}

function applyDayChange(db: AppDatabase, plan: DayChangePlan, today: IsoDate): DayChange {
  if (updateMembershipDay(db, plan.membership.id, plan.preview.newDay) !== 1) {
    throw new Error('la membresía cambió durante el cambio de día');
  }
  const generatedCharges = plan.preview.createdCharges.map((charge) =>
    insertCharge(db, plan.membership.id, charge, today),
  );
  const membership = findMembershipById(db, plan.membership.id);
  if (membership === undefined) throw new Error('la membresía desapareció durante el cambio');
  return { membership, generatedCharges, warning: plan.preview.warning };
}

export function updateMembershipDayHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<DayChange> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const request = readUpdateDayRequest(input);
    if (!request.ok) return request;
    return db
      .transaction((): Result<DayChange> => {
        const plan = planDayChange(db, request.value, todayDate.value);
        if (!plan.ok) return plan;
        if (plan.value.unchanged) {
          return ok({
            membership: plan.value.membership,
            generatedCharges: [],
            warning: null,
          });
        }
        if (plan.value.preview.chargeCount !== request.value.expectedChargeCount) {
          return fail(
            'charge-count-changed',
            'Los cobros que se crearían cambiaron desde la vista previa. Revisala y confirmá de nuevo.',
          );
        }
        return ok(applyDayChange(db, plan.value, todayDate.value));
      })
      .immediate();
  } catch (error) {
    return logFailure('memberships:updateDay', error, dayChangeFailed());
  }
}
