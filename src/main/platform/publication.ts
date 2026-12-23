import { MAX_REQUEST_BYTES } from '../../shared/platform/api';
import type { ClientSpaceStatus, Program } from '../../shared/platform/coach-ipc';
import { publishableProblem } from '../../shared/platform/programs';
import {
  type ClientSnapshot,
  type PublishedCharge,
  type PublishedMembership,
  parseVersionedSnapshot,
  SNAPSHOT_LIMITS,
  SNAPSHOT_SCHEMA,
} from '../../shared/platform/snapshot';
import { fail, ok, type Result } from '../../shared/result';
import { findContactById } from '../contacts/repository';
import { logError } from '../error-log/error-log';
import { listChargesOfContact, listMembershipsOfContact } from '../memberships/repository';
import { listPlans } from '../plans/repository';
import {
  type AccessRow,
  ensureAccess,
  findAccess,
  listPublished,
  savePublication,
} from './access-repository';
import {
  accessDisabled,
  contactNotFound,
  type PlatformContext,
  readPositiveId,
  saving,
} from './context';
import { listAssignedPrograms } from './programs-repository';
import { readClientSpace } from './queries';
import { readSettings } from './settings';

const DIRECTION_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/g;

type Billing = Pick<ClientSnapshot, 'plans' | 'memberships' | 'charges'>;
type Programs = Pick<ClientSnapshot, 'routines' | 'diet'>;

const publishedName = (name: string): string => name.replace(DIRECTION_CONTROLS, '');

function readBilling({ db }: PlatformContext, contactId: number, sharesBilling: boolean): Billing {
  const plans = listPlans(db)
    .filter((plan) => plan.deactivated_on === null)
    .slice(0, SNAPSHOT_LIMITS.plans)
    .map((plan) => ({
      id: plan.id,
      name: publishedName(plan.name),
      priceCents: plan.price_cents,
      currency: plan.currency,
    }));
  if (!sharesBilling) return { plans, memberships: [], charges: [] };
  const memberships = listMembershipsOfContact(db, contactId)
    .slice(0, SNAPSHOT_LIMITS.memberships)
    .map((membership) => ({
      id: membership.id,
      planName: publishedName(membership.plan_name),
      priceCents: membership.price_cents,
      currency: membership.currency,
      startOn: membership.start_on as PublishedMembership['startOn'],
      dayOfMonth: membership.day_of_month,
      closedOn: membership.closed_on as PublishedMembership['closedOn'],
    }));
  const membershipIds = new Set(memberships.map(({ id }) => id));
  const charges = listChargesOfContact(db, contactId)
    .filter((charge) => charge.voided_on === null && membershipIds.has(charge.membership_id))
    .slice(0, SNAPSHOT_LIMITS.charges)
    .map((charge) => ({
      id: charge.id,
      membershipId: charge.membership_id,
      dueOn: charge.due_on as PublishedCharge['dueOn'],
      amountCents: charge.amount_cents,
      currency: charge.currency,
      paidOn: charge.paid_on as PublishedCharge['paidOn'],
    }));
  return { plans, memberships, charges };
}

function toPublishedPrograms(assigned: readonly Program[]): Programs {
  const programs: Programs = { routines: [], diet: null };
  for (const program of assigned) {
    if (program.kind === 'routine') {
      programs.routines.push({ id: program.uid, name: program.name, body: program.body });
    } else {
      programs.diet = { id: program.uid, name: program.name, body: program.body };
    }
  }
  return programs;
}

export const readPublishedSnapshot = (access: AccessRow | undefined): ClientSnapshot | null =>
  access?.snapshot ? (JSON.parse(access.snapshot) as ClientSnapshot) : null;

const isSame = (first: unknown, second: unknown): boolean =>
  JSON.stringify(first) === JSON.stringify(second);

const isEmpty = ({ routines, diet }: Programs): boolean => routines.length === 0 && diet === null;

export function hasUnpublishedChanges(
  { db }: PlatformContext,
  contactName: string,
  assigned: readonly Program[],
  published: ClientSnapshot | null,
): boolean {
  const programs = toPublishedPrograms(assigned);
  if (published === null) return !isEmpty(programs);
  const { routines, diet, clientName, coachName } = published;
  return !isSame(
    [programs.routines, programs.diet, publishedName(contactName), readSettings(db).coach_name],
    [routines, diet, clientName, coachName],
  );
}

function saveNextRevision(
  { db }: PlatformContext,
  access: AccessRow,
  content: ClientSnapshot,
): Result<null> {
  const next = parseVersionedSnapshot({ revision: access.revision + 1, snapshot: content });
  if (!next.ok) return next;
  if (Buffer.byteLength(JSON.stringify(next.value)) > MAX_REQUEST_BYTES) {
    return fail(
      'publication-too-large',
      'Las rutinas y la dieta juntas son demasiado grandes para publicarlas. Acortá las indicaciones o quitá una rutina.',
    );
  }
  savePublication(db, {
    contactId: access.contact_id,
    revision: next.value.revision,
    snapshot: JSON.stringify(next.value.snapshot),
    publishedAt: next.value.snapshot.publishedAt,
  });
  return ok(null);
}

function publish(context: PlatformContext, contactId: number): Result<ClientSpaceStatus> {
  const { db } = context;
  const contact = findContactById(db, contactId);
  if (contact === undefined) return contactNotFound();
  if (contact.stage !== 'cliente') {
    return fail('contact-not-client', 'Solo se puede publicar para contactos en etapa cliente.');
  }
  const current = findAccess(db, contactId);
  if (current !== undefined && current.revoked_at !== null) {
    return fail('access-revoked', 'Esta persona no tiene acceso. Invitala de nuevo para publicar.');
  }
  const coachName = readSettings(db).coach_name;
  if (coachName === '') {
    return fail('coach-name-empty', 'Escribí tu nombre de coach antes de publicar.');
  }
  const assigned = listAssignedPrograms(db, contactId);
  const programs = toPublishedPrograms(assigned);
  const published = readPublishedSnapshot(current);
  if (isEmpty(programs) && published === null) {
    return fail(
      'nothing-to-publish',
      'Todavía no hay nada que publicar. Asigná una rutina o una dieta.',
    );
  }
  for (const program of assigned) {
    const problem = publishableProblem(program);
    if (problem) return fail('program-incomplete', `«${program.name}»: ${problem}`);
  }
  const access = current ?? ensureAccess(db, contactId, context.createId());
  const content: ClientSnapshot = {
    schema: SNAPSHOT_SCHEMA,
    clientName: publishedName(contact.name),
    coachName,
    publishedAt: context.now().toISOString(),
    ...programs,
    ...readBilling(context, contactId, access.shares_billing === 1),
  };
  const isUnchanged =
    published !== null && isSame({ ...content, publishedAt: published.publishedAt }, published);
  if (!isUnchanged) {
    const saved = saveNextRevision(context, access, content);
    if (!saved.ok) return saved;
  }
  return readClientSpace(context, contactId);
}

export function publishClientHandler(
  context: PlatformContext,
  input: unknown,
): Result<ClientSpaceStatus> {
  if (!context.isEnabled) return accessDisabled();
  return saving('platform:publish', context, () => {
    const contactId = readPositiveId(input, 'contactId');
    return contactId.ok ? publish(context, contactId.value) : contactId;
  });
}

export function publishEmptySpace(context: PlatformContext, access: AccessRow): Result<null> {
  const { db } = context;
  const contact = findContactById(db, access.contact_id);
  if (contact === undefined) return contactNotFound();
  return saveNextRevision(context, access, {
    schema: SNAPSHOT_SCHEMA,
    clientName: publishedName(contact.name),
    coachName: readSettings(db).coach_name,
    publishedAt: context.now().toISOString(),
    routines: [],
    diet: null,
    ...readBilling(context, access.contact_id, access.shares_billing === 1),
  });
}

export function refreshPublishedBilling(context: PlatformContext, access: AccessRow): Result<null> {
  const published = readPublishedSnapshot(access);
  if (published === null) return ok(null);
  const billing = readBilling(context, access.contact_id, access.shares_billing === 1);
  const { plans, memberships, charges } = published;
  return isSame(billing, { plans, memberships, charges })
    ? ok(null)
    : saveNextRevision(context, access, { ...published, ...billing });
}

export function refreshAllPublishedBilling(context: PlatformContext): void {
  const { db } = context;
  db.transaction(() => {
    for (const access of listPublished(db)) {
      if (!refreshPublishedBilling(context, access).ok) {
        logError('platform:sync', 'billing-refresh-rejected');
      }
    }
  }).immediate();
}
