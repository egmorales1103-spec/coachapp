import type { Contact } from '../../shared/contact';
import type {
  ContactCharge,
  ContactMemberships,
  Conversion,
  ConversionPreview,
} from '../../shared/membership';
import { readOwnField } from '../../shared/own-field';
import type { Plan } from '../../shared/plan';
import { fail, ok, type Result, type RuleError } from '../../shared/result';
import { chargeStatus, generateCharges, type PlannedCharge } from '../../shared/rules/billing';
import { type IsoDate, parseIsoDate } from '../../shared/rules/date';
import {
  type Membership as MembershipTerms,
  validateMembership,
} from '../../shared/rules/membership';
import { canChangeStage } from '../../shared/rules/stage';
import { localToday } from '../clock';
import { findContactById, insertStageChange, updateContactStage } from '../contacts/repository';
import type { AppDatabase } from '../db/open';
import { findPlanById } from '../plans/repository';
import {
  hasActiveMembershipForPlan,
  insertCharge,
  insertMembership,
  listChargesOfContact,
  listMembershipsOfContact,
} from './repository';

interface ConversionRequest {
  contactId: number;
  planId: number;
  startOn: IsoDate;
}

interface ConversionPlan {
  contact: Contact;
  plan: Plan;
  terms: MembershipTerms;
  charges: PlannedCharge[];
}

const contactNotFound = () => fail('contact-not-found', 'No se encontró el contacto.');

const conversionFailed = () =>
  fail(
    'conversion-failed',
    'No se pudo convertir a cliente; no se guardó nada. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const membershipsLoadFailed = () =>
  fail(
    'memberships-load-failed',
    'No se pudieron cargar las membresías y los cobros. Intentá de nuevo; si sigue pasando, revisá que el archivo no esté abierto en otro programa.',
  );

const INVALID_CONTACT_ID: RuleError = {
  code: 'contact-id-invalid',
  message: 'El identificador del contacto no es válido.',
};

const isPositiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

function readId(input: unknown, field: string, missing: RuleError, invalid: RuleError) {
  const value = readOwnField(input, field);
  if (value === undefined || value === null) return { value: undefined, error: missing };
  return isPositiveId(value) ? { value, error: undefined } : { value: undefined, error: invalid };
}

function validateConversionRequest(input: unknown): Result<ConversionRequest> {
  const errors: RuleError[] = [];
  const contact = readId(
    input,
    'contactId',
    { code: 'contact-id-invalid', message: 'Falta el contacto que se va a convertir.' },
    INVALID_CONTACT_ID,
  );
  if (contact.error) errors.push(contact.error);
  const plan = readId(
    input,
    'planId',
    { code: 'plan-required', message: 'Elegí un plan para la membresía.' },
    { code: 'plan-id-invalid', message: 'El identificador del plan no es válido.' },
  );
  if (plan.error) errors.push(plan.error);
  const rawStart = readOwnField(input, 'startOn');
  const start =
    rawStart === undefined || rawStart === null || rawStart === ''
      ? fail('start-date-required', 'Elegí la fecha de inicio de la membresía.')
      : parseIsoDate(rawStart);
  if (!start.ok) errors.push(...start.errors);
  if (contact.value === undefined || plan.value === undefined || !start.ok) {
    return { ok: false, errors };
  }
  return ok({ contactId: contact.value, planId: plan.value, startOn: start.value });
}

function validateExpectedChargeCount(input: unknown): Result<number> {
  const value = readOwnField(input, 'expectedChargeCount');
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return fail(
      'expected-charge-count-invalid',
      'Falta la cantidad de cobros de la vista previa. Volvé a pedir la vista previa antes de confirmar.',
    );
  }
  return ok(value);
}

function readToday(today: () => string): Result<IsoDate> {
  const parsed = parseIsoDate(today());
  return parsed.ok
    ? parsed
    : fail('today-invalid', 'No se pudo leer la fecha de la computadora. Revisá el reloj.');
}

function planConversion(
  db: AppDatabase,
  request: ConversionRequest,
  todayDate: IsoDate,
): Result<ConversionPlan> {
  const contact = findContactById(db, request.contactId);
  if (contact === undefined) return contactNotFound();
  const allowed = canChangeStage(contact.stage, 'cliente', 'conversion');
  if (!allowed.ok) return allowed;
  const plan = findPlanById(db, request.planId);
  if (plan === undefined) return fail('plan-not-found', 'No se encontró el plan.');
  if (plan.deactivated_on !== null) {
    return fail('plan-inactive', 'El plan está desactivado. Elegí un plan activo o reactivalo.');
  }
  if (hasActiveMembershipForPlan(db, contact.id, plan.id)) {
    return fail(
      'duplicate-membership',
      'Esta persona ya tiene una membresía activa con este plan. No se creó otra.',
    );
  }
  const terms = validateMembership({
    startDate: request.startOn,
    amountCents: plan.price_cents,
    currency: plan.currency,
  });
  if (!terms.ok) return terms;
  const { charges } = generateCharges(terms.value, [], todayDate, null);
  return ok({ contact, plan, terms: terms.value, charges });
}

export function previewConversionHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ConversionPreview> {
  try {
    const request = validateConversionRequest(input);
    if (!request.ok) return request;
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const planned = planConversion(db, request.value, todayDate.value);
    if (!planned.ok) return planned;
    const { terms, charges } = planned.value;
    return ok({ price: terms.price, charges, chargeCount: charges.length });
  } catch {
    return fail(
      'conversion-preview-failed',
      'No se pudo calcular la vista previa. Intentá de nuevo.',
    );
  }
}

export function convertToClientHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Conversion> {
  try {
    const request = validateConversionRequest(input);
    if (!request.ok) return request;
    const expectedChargeCount = validateExpectedChargeCount(input);
    if (!expectedChargeCount.ok) return expectedChargeCount;
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const createdOn = todayDate.value;
    return db
      .transaction((): Result<Conversion> => {
        const planned = planConversion(db, request.value, createdOn);
        if (!planned.ok) return planned;
        const { contact, plan, terms, charges } = planned.value;
        if (charges.length !== expectedChargeCount.value) {
          return fail(
            'charge-count-changed',
            `La cantidad de cobros cambió: ahora se crearían ${charges.length}. Revisá la vista previa y confirmá de nuevo.`,
          );
        }
        const membership = insertMembership(db, contact.id, plan.id, terms, createdOn);
        const savedCharges = charges.map((charge) =>
          insertCharge(db, membership.id, charge, createdOn),
        );
        const updated = updateContactStage(db, contact.id, 'cliente');
        if (updated === undefined) throw new Error('el contacto desapareció durante la conversión');
        insertStageChange(db, contact.id, contact.stage, 'cliente', createdOn);
        return ok({ contact: updated, membership, charges: savedCharges });
      })
      .immediate();
  } catch {
    return conversionFailed();
  }
}

function chargesByMembership(
  db: AppDatabase,
  contactId: number,
  todayDate: IsoDate,
): Result<Map<number, ContactCharge[]>> {
  const grouped = new Map<number, ContactCharge[]>();
  for (const charge of listChargesOfContact(db, contactId)) {
    const status = chargeStatus(
      {
        dueDate: charge.due_on as IsoDate,
        paidOn: charge.paid_on as IsoDate | null,
        voided: charge.voided_on !== null,
      },
      todayDate,
    );
    if (!status.ok) return status;
    const charges = grouped.get(charge.membership_id) ?? [];
    charges.push({ ...charge, status: status.value });
    grouped.set(charge.membership_id, charges);
  }
  return ok(grouped);
}

export function listMembershipsForContactHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactMemberships> {
  try {
    const contactId = readId(input, 'contactId', INVALID_CONTACT_ID, INVALID_CONTACT_ID);
    if (contactId.value === undefined) return { ok: false, errors: [contactId.error] };
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    if (findContactById(db, contactId.value) === undefined) return contactNotFound();
    const charges = chargesByMembership(db, contactId.value, todayDate.value);
    if (!charges.ok) return charges;
    const memberships = listMembershipsOfContact(db, contactId.value).map((membership) => ({
      ...membership,
      charges: charges.value.get(membership.id) ?? [],
    }));
    return ok({ today: todayDate.value, memberships });
  } catch {
    return membershipsLoadFailed();
  }
}
