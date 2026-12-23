import { readOwnField } from '../../shared/own-field';
import type {
  AccessStatus,
  ClientSpaceStatus,
  PlatformActivity,
} from '../../shared/platform/coach-ipc';
import { readUuid, toResult } from '../../shared/platform/input';
import { fail, ok, type Result } from '../../shared/result';
import { localToday } from '../clock';
import { findContactById } from '../contacts/repository';
import { readToday } from '../handler-input';
import {
  type AccessRow,
  findAccess,
  findLatestInvitation,
  findUnconfirmedState,
  hasPendingRevocation,
  wasEverInvited,
} from './access-repository';
import {
  accessDisabled,
  contactNotFound,
  loading,
  type PlatformContext,
  readPositiveId,
  saving,
} from './context';
import {
  listMealChecks,
  listPlanRequestOwners,
  listPlanRequests,
  listWorkouts,
  resolvePlanRequest,
} from './events-repository';
import { firstComplianceDay, readMealCompliance } from './meal-compliance';
import { listAssignedPrograms, listDietsOf } from './programs-repository';
import { hasUnpublishedChanges, readPublishedSnapshot } from './publication';

const ACTIVITY_LIMIT = 30;
const CLIENT_WORKOUTS_LIMIT = 100;
const CLIENT_REQUESTS_LIMIT = 50;

function accessStatusOf(access: AccessRow | undefined, hasInvitation: boolean): AccessStatus {
  if (access === undefined) return 'not-invited';
  if (access.revoked_at !== null) return 'revoked';
  if (access.joined_at !== null) return 'active';
  return hasInvitation ? 'invited' : 'not-invited';
}

const isUploaded = (access: AccessRow | undefined): boolean =>
  access !== undefined && access.snapshot !== null && access.uploaded_revision >= access.revision;

export function readClientSpace(
  context: PlatformContext,
  contactId: number,
): Result<ClientSpaceStatus> {
  const { db } = context;
  const contact = findContactById(db, contactId);
  if (contact === undefined) return contactNotFound();
  const today = readToday(() => localToday(context.now()));
  if (!today.ok) return today;
  const access = findAccess(db, contactId);
  const invitation = findLatestInvitation(db, contactId);
  const published = readPublishedSnapshot(access);
  const unconfirmed = findUnconfirmedState(db, contactId);
  const assigned = listAssignedPrograms(db, contactId);
  return ok({
    contactId,
    access: accessStatusOf(access, invitation !== undefined),
    hasPendingRevocation: hasPendingRevocation(db, contactId),
    unconfirmedRemovalAt: unconfirmed.revokedAt,
    unconfirmedRemovalDismissedAt: unconfirmed.dismissedAt,
    wasInvited: wasEverInvited(db, contactId),
    invitationExpiresAt: invitation?.expires_at ?? null,
    isInvitationUploaded: (invitation?.uploaded_at ?? null) !== null,
    sharesBilling: access?.shares_billing === 1,
    publishedAt: access?.published_at ?? null,
    isUploaded: isUploaded(access),
    hasUnpublishedChanges: hasUnpublishedChanges(context, contact.name, assigned, published),
    asksDeletion: (access?.deletion_requested_at ?? null) !== null,
    deletionRequestedAt: access?.deletion_requested_at ?? null,
    routines: assigned.filter(({ kind }) => kind === 'routine'),
    diet: assigned.find(({ kind }) => kind === 'diet') ?? null,
    workouts: listWorkouts(db, CLIENT_WORKOUTS_LIMIT, contactId),
    meals: readMealCompliance({
      today: today.value,
      checks: listMealChecks(db, contactId, firstComplianceDay(today.value), today.value),
      published: published?.diet ?? null,
      diets: listDietsOf(db, contactId),
    }),
    planRequests: listPlanRequests(db, CLIENT_REQUESTS_LIMIT, contactId),
  });
}

export function getClientSpaceHandler(
  context: PlatformContext,
  input: unknown,
): Result<ClientSpaceStatus> {
  if (!context.isEnabled) return accessDisabled();
  return loading('platform:client', context, () => {
    const contactId = readPositiveId(input, 'contactId');
    return contactId.ok ? readClientSpace(context, contactId.value) : contactId;
  });
}

export function getPlatformActivityHandler(context: PlatformContext): Result<PlatformActivity> {
  if (!context.isEnabled) return accessDisabled();
  return loading('platform:activity', context, () =>
    ok({
      workouts: listWorkouts(context.db, ACTIVITY_LIMIT),
      planRequests: listPlanRequests(context.db, ACTIVITY_LIMIT),
    }),
  );
}

export function resolvePlanRequestHandler(
  context: PlatformContext,
  input: unknown,
): Result<ClientSpaceStatus> {
  if (!context.isEnabled) return accessDisabled();
  return saving('platform:resolveRequest', context, () => {
    const uid = toResult(() => readUuid(readOwnField(input, 'uid'), 'Solicitud'));
    if (!uid.ok) return uid;
    const isForContact = readOwnField(input, 'contactId') !== undefined;
    const requested = isForContact ? readPositiveId(input, 'contactId') : ok(null);
    if (!requested.ok) return requested;
    const owners = listPlanRequestOwners(context.db, uid.value).filter(
      (owner) => requested.value === null || owner === requested.value,
    );
    const [contactId] = owners;
    if (contactId === undefined) {
      return fail('plan-request-not-found', 'No se encontró la solicitud.');
    }
    if (owners.length > 1) {
      return fail(
        'plan-request-ambiguous',
        'Dos personas tienen esa solicitud. Abrila desde el contacto que corresponde.',
      );
    }
    resolvePlanRequest(context.db, {
      uid: uid.value,
      contactId,
      at: context.now().toISOString(),
    });
    return readClientSpace(context, contactId);
  });
}
