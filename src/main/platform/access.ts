import { createHash } from 'node:crypto';
import { readOwnField } from '../../shared/own-field';
import {
  INVITATION_DURATION_HOURS,
  invitationLink,
  parseInvitationCode,
} from '../../shared/platform/access';
import type { ClientSpaceStatus, Invitation } from '../../shared/platform/coach-ipc';
import { readBoolean, toResult } from '../../shared/platform/input';
import { fail, ok, type Result } from '../../shared/result';
import { findContactById } from '../contacts/repository';
import {
  type AccessRow,
  cancelInvitations,
  ensureAccess,
  findAccess,
  insertInvitation,
  renewRevokedAccess,
  revokeAccess,
  setSharesBilling,
} from './access-repository';
import {
  accessDisabled,
  contactNotFound,
  type PlatformContext,
  readPositiveId,
  saving,
} from './context';
import { refreshPublishedBilling } from './publication';
import { readClientSpace } from './queries';

const HOUR_MS = 60 * 60 * 1000;

const hashOf = (code: string): string => createHash('sha256').update(code).digest('hex');

export function inviteClientHandler(context: PlatformContext, input: unknown): Result<Invitation> {
  if (!context.isEnabled) return accessDisabled();
  const { db, serverUrl } = context;
  if (serverUrl === null) {
    return fail(
      'server-url-invalid',
      'La dirección del espacio en línea no es válida. Avisá al soporte.',
    );
  }
  return saving('platform:invite', context, () => {
    const contactId = readPositiveId(input, 'contactId');
    if (!contactId.ok) return contactId;
    const contact = findContactById(db, contactId.value);
    if (contact === undefined) return contactNotFound();
    if (contact.stage !== 'cliente') {
      return fail('contact-not-client', 'Solo se puede invitar a contactos en etapa cliente.');
    }
    const code = parseInvitationCode(context.createCode());
    if (!code.ok) return code;
    const now = context.now();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + INVITATION_DURATION_HOURS * HOUR_MS).toISOString();
    ensureAccess(db, contact.id, context.createId());
    renewRevokedAccess(db, contact.id, context.createId());
    cancelInvitations(db, contact.id, createdAt);
    insertInvitation(db, {
      uid: context.createId(),
      contactId: contact.id,
      codeHash: hashOf(code.value),
      createdAt,
      expiresAt,
    });
    const link = invitationLink(serverUrl, code.value);
    return ok({ code: code.value, link, expiresAt, isUploaded: false });
  });
}

export function revokeClientHandler(
  context: PlatformContext,
  input: unknown,
): Result<ClientSpaceStatus> {
  if (!context.isEnabled) return accessDisabled();
  return saving('platform:revoke', context, () => {
    const contactId = readPositiveId(input, 'contactId');
    if (!contactId.ok) return contactId;
    const access = findAccess(context.db, contactId.value);
    if (access === undefined) {
      return fail('access-not-found', 'Esta persona todavía no tiene acceso.');
    }
    revokeAccess(context.db, {
      uid: access.uid,
      at: context.now().toISOString(),
      uploadedAt: null,
    });
    return readClientSpace(context, contactId.value);
  });
}

export function setBillingSharedHandler(
  context: PlatformContext,
  input: unknown,
): Result<ClientSpaceStatus> {
  if (!context.isEnabled) return accessDisabled();
  const { db } = context;
  return saving('platform:shareBilling', context, () => {
    const contactId = readPositiveId(input, 'contactId');
    if (!contactId.ok) return contactId;
    const isShared = toResult(() =>
      readBoolean(readOwnField(input, 'isShared'), 'Compartir membresía y cobros'),
    );
    if (!isShared.ok) return isShared;
    if (findContactById(db, contactId.value) === undefined) return contactNotFound();
    ensureAccess(db, contactId.value, context.createId());
    setSharesBilling(db, contactId.value, isShared.value);
    const access = findAccess(db, contactId.value) as AccessRow;
    if (access.revoked_at !== null) {
      return fail('access-revoked', 'Esta persona no tiene acceso. Invitala de nuevo.');
    }
    const refreshed = refreshPublishedBilling(context, access);
    return refreshed.ok ? readClientSpace(context, contactId.value) : refreshed;
  });
}
