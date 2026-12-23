import type { AppDatabase } from '../db/open';

const ACCESS_COLUMNS =
  'contact_id, uid, shares_billing, revision, uploaded_revision, snapshot, published_at, joined_at, revoked_at, revoke_pending, deletion_requested_at';

const INVITATION_COLUMNS = 'id, uid, contact_id, code_hash, expires_at, uploaded_at';

export interface AccessRow {
  contact_id: number;
  uid: string;
  shares_billing: 0 | 1;
  revision: number;
  uploaded_revision: number;
  snapshot: string | null;
  published_at: string | null;
  joined_at: string | null;
  revoked_at: string | null;
  revoke_pending: 0 | 1;
  deletion_requested_at: string | null;
}

export type PublishedRow = AccessRow & { snapshot: string; published_at: string };

export interface InvitationRow {
  id: number;
  uid: string;
  contact_id: number;
  code_hash: string;
  expires_at: string;
  uploaded_at: string | null;
}

export type PendingInvitation = InvitationRow & { client_uid: string };

export function findAccess(db: AppDatabase, contactId: number): AccessRow | undefined {
  return db
    .prepare<[number], AccessRow>(`SELECT ${ACCESS_COLUMNS} FROM client_access WHERE contact_id = ?`)
    .get(contactId);
}

export function ensureAccess(db: AppDatabase, contactId: number, uid: string): AccessRow {
  db.prepare<[number, string]>(
    'INSERT INTO client_access (contact_id, uid) VALUES (?, ?) ON CONFLICT (contact_id) DO NOTHING',
  ).run(contactId, uid);
  return findAccess(db, contactId) as AccessRow;
}

export function reopenAccess(db: AppDatabase, contactId: number): void {
  db.prepare<[number]>(
    'UPDATE client_access SET revoked_at = NULL, joined_at = NULL, deletion_requested_at = NULL WHERE contact_id = ? AND revoked_at IS NOT NULL',
  ).run(contactId);
}

export function markRevoked(db: AppDatabase, contactId: number, at: string): void {
  db.prepare<[string, number]>(
    `UPDATE client_access SET revoked_at = ?, revoke_pending = 1, snapshot = NULL, published_at = NULL,
       shares_billing = 0, joined_at = NULL, deletion_requested_at = NULL
     WHERE contact_id = ? AND revoked_at IS NULL`,
  ).run(at, contactId);
}

export function setSharesBilling(db: AppDatabase, contactId: number, isShared: boolean): void {
  db.prepare<[number, number]>(
    'UPDATE client_access SET shares_billing = ? WHERE contact_id = ?',
  ).run(isShared ? 1 : 0, contactId);
}

export interface Publication {
  contactId: number;
  revision: number;
  snapshot: string;
  publishedAt: string;
}

export function savePublication(
  db: AppDatabase,
  { contactId, revision, snapshot, publishedAt }: Publication,
): void {
  db.prepare<[number, string, string, number]>(
    'UPDATE client_access SET revision = ?, snapshot = ?, published_at = ? WHERE contact_id = ?',
  ).run(revision, snapshot, publishedAt, contactId);
}

export function listPublished(db: AppDatabase): PublishedRow[] {
  return db
    .prepare<[], PublishedRow>(
      `SELECT ${ACCESS_COLUMNS} FROM client_access WHERE snapshot IS NOT NULL ORDER BY contact_id`,
    )
    .all();
}

export function cancelInvitations(db: AppDatabase, contactId: number, at: string): void {
  db.prepare<[string, number]>(
    'UPDATE client_invitations SET cancelled_at = ? WHERE contact_id = ? AND cancelled_at IS NULL',
  ).run(at, contactId);
}

export interface NewInvitation {
  uid: string;
  contactId: number;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
}

export function insertInvitation(db: AppDatabase, invitation: NewInvitation): void {
  db.prepare<[string, number, string, string, string]>(
    'INSERT INTO client_invitations (uid, contact_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(
    invitation.uid,
    invitation.contactId,
    invitation.codeHash,
    invitation.createdAt,
    invitation.expiresAt,
  );
}

export function findLatestInvitation(
  db: AppDatabase,
  contactId: number,
): InvitationRow | undefined {
  return db
    .prepare<[number], InvitationRow>(
      `SELECT ${INVITATION_COLUMNS} FROM client_invitations WHERE contact_id = ? AND cancelled_at IS NULL ORDER BY id DESC LIMIT 1`,
    )
    .get(contactId);
}

export function listPendingRevocations(db: AppDatabase): { contact_id: number; uid: string }[] {
  return db
    .prepare<[], { contact_id: number; uid: string }>(
      'SELECT contact_id, uid FROM client_access WHERE revoke_pending = 1 ORDER BY contact_id',
    )
    .all();
}

export function markRevocationSent(db: AppDatabase, contactId: number): void {
  db.prepare<[number]>('UPDATE client_access SET revoke_pending = 0 WHERE contact_id = ?').run(
    contactId,
  );
}

const PENDING_INVITATIONS = `
  FROM client_invitations i JOIN client_access a ON a.contact_id = i.contact_id
  WHERE i.uploaded_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > ?`;

export function findPendingInvitation(db: AppDatabase, now: string): PendingInvitation | undefined {
  return listPendingInvitations(db, now)[0];
}

export function listPendingInvitations(db: AppDatabase, now: string): PendingInvitation[] {
  return db
    .prepare<[string], PendingInvitation>(
      `SELECT i.id, i.uid, i.contact_id, i.code_hash, i.expires_at, i.uploaded_at, a.uid AS client_uid ${PENDING_INVITATIONS} AND a.revoke_pending = 0 ORDER BY i.id`,
    )
    .all(now);
}

export function markInvitationSent(db: AppDatabase, id: number, at: string): void {
  db.prepare<[string, number]>('UPDATE client_invitations SET uploaded_at = ? WHERE id = ?').run(
    at,
    id,
  );
}

const PENDING_SNAPSHOT = 'snapshot IS NOT NULL AND uploaded_revision < revision';

export function listContactsWithPendingSnapshot(db: AppDatabase): number[] {
  return db
    .prepare<[], number>(
      `SELECT contact_id FROM client_access WHERE ${PENDING_SNAPSHOT} AND revoke_pending = 0 ORDER BY contact_id`,
    )
    .pluck()
    .all();
}

export function findPendingSnapshot(db: AppDatabase, contactId: number): PublishedRow | undefined {
  return db
    .prepare<[number], PublishedRow>(
      `SELECT ${ACCESS_COLUMNS} FROM client_access WHERE contact_id = ? AND ${PENDING_SNAPSHOT} AND revoke_pending = 0`,
    )
    .get(contactId);
}

export function markSnapshotSent(db: AppDatabase, contactId: number, revision: number): void {
  db.prepare<[number, number, number]>(
    'UPDATE client_access SET uploaded_revision = ? WHERE contact_id = ? AND uploaded_revision < ?',
  ).run(revision, contactId, revision);
}

export function raiseRevision(db: AppDatabase, contactId: number, revision: number): void {
  db.prepare<[number, number, number]>(
    'UPDATE client_access SET revision = ? WHERE contact_id = ? AND revision < ?',
  ).run(revision, contactId, revision);
}

export function markJoined(db: AppDatabase, clientUid: string, joinedAt: string): void {
  db.prepare<[string, string]>(
    'UPDATE client_access SET joined_at = ? WHERE uid = ? AND joined_at IS NULL AND revoked_at IS NULL AND revoke_pending = 0',
  ).run(joinedAt, clientUid);
}

export function forgetUploads(db: AppDatabase): void {
  db.prepare('UPDATE client_access SET uploaded_revision = 0').run();
  db.prepare('UPDATE client_invitations SET uploaded_at = NULL WHERE cancelled_at IS NULL').run();
}

export function countPendingUploads(db: AppDatabase, now: string): number {
  return db
    .prepare<[string], number>(
      `SELECT (SELECT COUNT(*) FROM client_access WHERE revoke_pending = 1)
        + (SELECT COUNT(*) ${PENDING_INVITATIONS})
        + (SELECT COUNT(*) FROM client_access WHERE ${PENDING_SNAPSHOT})`,
    )
    .pluck()
    .get(now) as number;
}
