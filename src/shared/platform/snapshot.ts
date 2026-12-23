import type { Result } from '../result';
import type { IsoDate } from '../rules/date';
import { type Currency, parseMoney } from '../rules/money';
import {
  assertUnique,
  field,
  InputError,
  readDate,
  readInstant,
  readInteger,
  readList,
  readRecord,
  readText,
  readUuid,
  toResult,
} from './input';
import {
  type DietBody,
  PROGRAM_LIMITS,
  type ProgramDraft,
  type RoutineBody,
  readProgramDraft,
} from './programs';

export const SNAPSHOT_SCHEMA = 1;
export const MAX_REVISION = 1_000_000_000;

export const SNAPSHOT_LIMITS = {
  plans: 200,
  memberships: 200,
  charges: 600,
  name: 200,
  planName: 60,
} as const;
const MAX_ID = Number.MAX_SAFE_INTEGER;

export interface PublishedRoutine {
  id: string;
  name: string;
  body: RoutineBody;
}

export interface PublishedDiet {
  id: string;
  name: string;
  body: DietBody;
}

export interface PublishedPlan {
  id: number;
  name: string;
  priceCents: number;
  currency: Currency;
}

export interface PublishedMembership {
  id: number;
  planName: string;
  priceCents: number;
  currency: Currency;
  startOn: IsoDate;
  dayOfMonth: number;
  closedOn: IsoDate | null;
}

export interface PublishedCharge {
  id: number;
  membershipId: number;
  dueOn: IsoDate;
  amountCents: number;
  currency: Currency;
  paidOn: IsoDate | null;
}

export interface ClientSnapshot {
  schema: typeof SNAPSHOT_SCHEMA;
  clientName: string;
  coachName: string;
  publishedAt: string;
  routines: PublishedRoutine[];
  diet: PublishedDiet | null;
  plans: PublishedPlan[];
  memberships: PublishedMembership[];
  charges: PublishedCharge[];
}

export interface VersionedSnapshot {
  revision: number;
  snapshot: ClientSnapshot;
}

function readMoney(input: object, amountField: string): { cents: number; currency: Currency } {
  const money = parseMoney(field(input, amountField), field(input, 'currency'));
  if (!money.ok) throw new InputError('money-invalid', 'El monto no es válido.');
  return { cents: money.value.amountCents, currency: money.value.currency };
}

const readId = (input: object, name: string, label: string): number =>
  readInteger(field(input, name), { label, min: 1, max: MAX_ID });

const readOptionalDate = (input: unknown, label: string): IsoDate | null =>
  input === null ? null : readDate(input, label);

function readPublishedProgram(input: unknown): { id: string; draft: ProgramDraft } {
  const program = readRecord(input, 'Programa');
  return { id: readUuid(field(program, 'id'), 'Programa'), draft: readProgramDraft(program) };
}

function readRoutine(input: unknown): PublishedRoutine {
  const { id, draft } = readPublishedProgram({ ...readRecord(input, 'Rutina'), kind: 'routine' });
  if (draft.kind !== 'routine') throw new InputError('routine-invalid', 'La rutina no es válida.');
  return { id, name: draft.name, body: draft.body };
}

function readDiet(input: unknown): PublishedDiet | null {
  if (input === null) return null;
  const { id, draft } = readPublishedProgram({ ...readRecord(input, 'Dieta'), kind: 'diet' });
  if (draft.kind !== 'diet') throw new InputError('diet-invalid', 'La dieta no es válida.');
  return { id, name: draft.name, body: draft.body };
}

function readPlan(input: unknown): PublishedPlan {
  const plan = readRecord(input, 'Plan');
  const { cents, currency } = readMoney(plan, 'priceCents');
  return {
    id: readId(plan, 'id', 'Plan'),
    name: readText(field(plan, 'name'), {
      label: 'Plan',
      max: SNAPSHOT_LIMITS.planName,
      required: true,
    }),
    priceCents: cents,
    currency,
  };
}

function readMembership(input: unknown): PublishedMembership {
  const membership = readRecord(input, 'Membresía');
  const { cents, currency } = readMoney(membership, 'priceCents');
  return {
    id: readId(membership, 'id', 'Membresía'),
    planName: readText(field(membership, 'planName'), {
      label: 'Plan de la membresía',
      max: SNAPSHOT_LIMITS.planName,
      required: true,
    }),
    priceCents: cents,
    currency,
    startOn: readDate(field(membership, 'startOn'), 'Inicio de la membresía'),
    dayOfMonth: readInteger(field(membership, 'dayOfMonth'), {
      label: 'Día de la membresía',
      min: 1,
      max: 31,
    }),
    closedOn: readOptionalDate(field(membership, 'closedOn'), 'Cierre de la membresía'),
  };
}

function readCharge(input: unknown): PublishedCharge {
  const charge = readRecord(input, 'Cobro');
  const { cents, currency } = readMoney(charge, 'amountCents');
  return {
    id: readId(charge, 'id', 'Cobro'),
    membershipId: readId(charge, 'membershipId', 'Membresía del cobro'),
    dueOn: readDate(field(charge, 'dueOn'), 'Fecha límite'),
    amountCents: cents,
    currency,
    paidOn: readOptionalDate(field(charge, 'paidOn'), 'Fecha de pago'),
  };
}

export function readSnapshot(input: unknown): ClientSnapshot {
  const snapshot = readRecord(input, 'Publicación');
  if (field(snapshot, 'schema') !== SNAPSHOT_SCHEMA) {
    throw new InputError('schema-unsupported', 'La publicación es de otra versión.');
  }
  const routines = readList(
    field(snapshot, 'routines'),
    'Rutinas',
    PROGRAM_LIMITS.assignedRoutines,
  ).map(readRoutine);
  assertUnique(
    routines.map((routine) => routine.id),
    'Rutinas',
  );
  const memberships = readList(
    field(snapshot, 'memberships'),
    'Membresías',
    SNAPSHOT_LIMITS.memberships,
  ).map(readMembership);
  const charges = readList(field(snapshot, 'charges'), 'Cobros', SNAPSHOT_LIMITS.charges).map(
    readCharge,
  );
  assertUnique(
    memberships.map(({ id }) => String(id)),
    'Membresías',
  );
  assertUnique(
    charges.map(({ id }) => String(id)),
    'Cobros',
  );
  const membershipIds = new Set(memberships.map(({ id }) => id));
  if (charges.some(({ membershipId }) => !membershipIds.has(membershipId))) {
    throw new InputError('charge-orphan', 'Cobros: falta la membresía de un cobro.');
  }
  const nameRule = { max: SNAPSHOT_LIMITS.name, required: true };
  return {
    schema: SNAPSHOT_SCHEMA,
    clientName: readText(field(snapshot, 'clientName'), { ...nameRule, label: 'Cliente' }),
    coachName: readText(field(snapshot, 'coachName'), { ...nameRule, label: 'Coach' }),
    publishedAt: readInstant(field(snapshot, 'publishedAt'), 'Publicación'),
    routines,
    diet: readDiet(field(snapshot, 'diet')),
    plans: readList(field(snapshot, 'plans'), 'Planes', SNAPSHOT_LIMITS.plans).map(readPlan),
    memberships,
    charges,
  };
}

export function readVersionedSnapshot(input: unknown): VersionedSnapshot {
  const envelope = readRecord(input, 'Publicación');
  return {
    revision: readInteger(field(envelope, 'revision'), {
      label: 'Revisión',
      min: 1,
      max: MAX_REVISION,
    }),
    snapshot: readSnapshot(field(envelope, 'snapshot')),
  };
}

export const parseVersionedSnapshot = (input: unknown): Result<VersionedSnapshot> =>
  toResult(() => readVersionedSnapshot(input));
