import type { DeletionRequest, UnconfirmedRemoval } from '../../shared/platform/coach-ipc';
import type { AppDatabase } from '../db/open';

const ACCESS_COLUMNS =
  'contact_id, uid, shares_billing, revision, uploaded_revision, snapshot, published_at, joined_at, revoked_at, deletion_requested_at';

const INVITATION_COLUMNS = 'id, uid, contact_id, code_hash, expires_at, uploaded_at';

const CURRENT = '(SELECT connection_id FROM platform_settings WHERE id = 1)';
const IS_PENDING = `r.uploaded_at IS NULL AND (r.connection_id IS NULL OR r.connection_id IS ${CURRENT})`;
const IS_UNCONFIRMED = `r.uploaded_at IS NULL AND r.connection_id IS NOT NULL AND r.connection_id IS NOT ${CURRENT}`;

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
    .prepare<[number], AccessRow>(
      `SELECT ${ACCESS_COLUMNS} FROM client_access WHERE contact_id = ?`,
    )
    .get(contactId);
}

export function ensureAccess(db: AppDatabase, contactId: number, uid: string): AccessRow {
  db.prepare<[number, string]>(
    'INSERT INTO client_access (contact_id, uid) VALUES (?, ?) ON CONFLICT (contact_id) DO NOTHING',
  ).run(contactId, uid);
  return findAccess(db, contactId) as AccessRow;
}

export function renewRevokedAccess(db: AppDatabase, contactId: number, uid: string): void {
  db.prepare<[string, number]>(
    `UPDATE client_access SET uid = ?, revision = 0, uploaded_revision = 0, snapshot = NULL,
       published_at = NULL, joined_at = NULL, revoked_at = NULL,
       deletion_requested_at = CASE WHEN EXISTS (
         SELECT 1 FROM client_revocations r
         WHERE r.contact_id = client_access.contact_id AND r.uploaded_at IS NULL
       ) THEN deletion_requested_at END
     WHERE contact_id = ? AND revoked_at IS NOT NULL`,
  ).run(uid, contactId);
}

export interface Revocation {
  uid: string;
  at: string;
  uploadedAt: string | null;
}

export function revokeAccess(db: AppDatabase, { uid, at, uploadedAt }: Revocation): void {
  const contactId = db
    .prepare<[string, string], number>(
      `UPDATE client_access SET revoked_at = ?, snapshot = NULL, published_at = NULL,
         shares_billing = 0, joined_at = NULL
       WHERE uid = ? AND revoked_at IS NULL RETURNING contact_id`,
    )
    .pluck()
    .get(at, uid);
  if (contactId === undefined) return;
  db.prepare<[string, number, string, string | null]>(
    `INSERT INTO client_revocations (uid, contact_id, revoked_at, uploaded_at, connection_id)
     VALUES (?, ?, ?, ?, ${CURRENT}) ON CONFLICT DO NOTHING`,
  ).run(uid, contactId, at, uploadedAt);
  db.prepare<[number, string, string]>(
    `INSERT INTO client_revocations (uid, contact_id, revoked_at, connection_id)
     SELECT uid, ?, ?, connection_id FROM possible_accesses WHERE uid = ? ON CONFLICT DO NOTHING`,
  ).run(contactId, at, uid);
  if (uploadedAt !== null) forgetPossibleAccess(db, uid);
  cancelInvitations(db, contactId, at);
  forgetFulfilledDeletion(db, contactId, at);
}

export function notePossibleAccess(db: AppDatabase, uid: string): void {
  db.prepare<[string]>(
    `INSERT INTO possible_accesses (connection_id, uid)
     SELECT connection_id, ? FROM platform_settings WHERE connection_id IS NOT NULL
     ON CONFLICT DO NOTHING`,
  ).run(uid);
}

function forgetPossibleAccess(db: AppDatabase, uid: string): void {
  db.prepare<[string]>(
    `DELETE FROM possible_accesses WHERE uid = ? AND connection_id = ${CURRENT}`,
  ).run(uid);
}

function forgetFulfilledDeletion(db: AppDatabase, contactId: number, revokedAt: string): void {
  db.prepare<[number, string, number]>(
    `UPDATE client_access SET deletion_requested_at = NULL
     WHERE contact_id = ? AND (revoked_at IS NOT NULL OR deletion_requested_at <= ?)
       AND NOT EXISTS (
         SELECT 1 FROM client_revocations WHERE contact_id = ? AND uploaded_at IS NULL
       )`,
  ).run(contactId, revokedAt, contactId);
}

export function findContactOfClient(db: AppDatabase, clientUid: string): number | undefined {
  return db
    .prepare<[string, string], number>(
      `SELECT contact_id FROM client_access WHERE uid = ?
       UNION SELECT contact_id FROM client_revocations WHERE uid = ? AND contact_id IS NOT NULL
       LIMIT 1`,
    )
    .pluck()
    .get(clientUid, clientUid);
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

export function listPendingRevocations(db: AppDatabase): { id: number; uid: string }[] {
  return db
    .prepare<[], { id: number; uid: string }>(
      `SELECT r.id, r.uid FROM client_revocations r WHERE ${IS_PENDING} ORDER BY r.id`,
    )
    .all();
}

export function countPendingRevocations(db: AppDatabase): number {
  return db
    .prepare<[], number>(`SELECT COUNT(*) FROM client_revocations r WHERE ${IS_PENDING}`)
    .pluck()
    .get() as number;
}

export function hasPendingRevocation(db: AppDatabase, contactId: number): boolean {
  return (
    db
      .prepare<[number], number>(
        `SELECT 1 FROM client_revocations r WHERE r.contact_id = ? AND ${IS_PENDING} LIMIT 1`,
      )
      .pluck()
      .get(contactId) !== undefined
  );
}

export function listUnconfirmedRemovals(db: AppDatabase): UnconfirmedRemoval[] {
  return db
    .prepare<[], Omit<UnconfirmedRemoval, 'canBeSent'> & { canBeSent: 0 | 1 }>(
      `SELECT r.uid, r.contact_id AS contactId, c.name AS contactName,
         MIN(r.revoked_at) AS revokedAt, s.server_url AS serverUrl,
         MIN(NOT EXISTS (
           SELECT 1 FROM server_connections newer
           WHERE newer.server_url = s.server_url AND newer.id > s.id
         )) AS canBeSent
       FROM client_revocations r
       JOIN server_connections s ON s.id = r.connection_id
       LEFT JOIN contacts c ON c.id = r.contact_id
       WHERE ${IS_UNCONFIRMED} AND r.dismissed_at IS NULL
       GROUP BY COALESCE(r.contact_id, r.uid), s.server_url ORDER BY revokedAt, r.uid`,
    )
    .all()
    .map((removal) => ({ ...removal, canBeSent: removal.canBeSent === 1 }));
}

export interface UnconfirmedState {
  revokedAt: string | null;
  dismissedAt: string | null;
}

export function findUnconfirmedState(db: AppDatabase, contactId: number): UnconfirmedState {
  return db
    .prepare<[number], UnconfirmedState>(
      `SELECT MIN(r.revoked_at) AS revokedAt,
         CASE WHEN COUNT(r.dismissed_at) = COUNT(*) THEN MAX(r.dismissed_at) END AS dismissedAt
       FROM client_revocations r WHERE r.contact_id = ? AND ${IS_UNCONFIRMED}`,
    )
    .get(contactId) as UnconfirmedState;
}

export function dismissUnconfirmedRemovals(db: AppDatabase, uid: string, at: string): boolean {
  const { changes } = db
    .prepare<[string, string, string]>(
      `UPDATE client_revocations AS r SET dismissed_at = ?
       WHERE ${IS_UNCONFIRMED} AND r.dismissed_at IS NULL AND (r.uid = ? OR r.contact_id = (
         SELECT contact_id FROM client_revocations
         WHERE uid = ? AND contact_id IS NOT NULL LIMIT 1))`,
    )
    .run(at, uid, uid);
  return changes > 0;
}

export function wasEverInvited(db: AppDatabase, contactId: number): boolean {
  return (
    db
      .prepare<[number], number>('SELECT 1 FROM client_invitations WHERE contact_id = ? LIMIT 1')
      .pluck()
      .get(contactId) !== undefined
  );
}

export function listDeletionRequests(db: AppDatabase): DeletionRequest[] {
  return db
    .prepare<[], Omit<DeletionRequest, 'isBeingRemoved' | 'unconfirmedRemovalAt'>>(
      `SELECT a.contact_id AS contactId, c.name AS contactName, a.deletion_requested_at AS requestedAt
       FROM client_access a JOIN contacts c ON c.id = a.contact_id
       WHERE a.deletion_requested_at IS NOT NULL AND NOT (
         EXISTS (
           SELECT 1 FROM client_revocations r WHERE r.contact_id = a.contact_id
             AND r.uploaded_at IS NULL AND r.dismissed_at IS NOT NULL
             AND r.revoked_at >= a.deletion_requested_at)
         AND NOT EXISTS (
           SELECT 1 FROM client_revocations r WHERE r.contact_id = a.contact_id
             AND r.uploaded_at IS NULL AND r.dismissed_at IS NULL))
       ORDER BY a.deletion_requested_at, a.contact_id`,
    )
    .all()
    .map((request) => ({
      ...request,
      isBeingRemoved: hasPendingRevocation(db, request.contactId),
      unconfirmedRemovalAt: findUnconfirmedState(db, request.contactId).revokedAt,
    }));
}

export function countAccessesOnServer(db: AppDatabase): number {
  return db
    .prepare<[], number>(
      `SELECT COUNT(*) FROM client_access a JOIN possible_accesses p ON p.uid = a.uid
       WHERE a.revoked_at IS NULL AND p.connection_id = ${CURRENT}`,
    )
    .pluck()
    .get() as number;
}

export function markRevocationSent(db: AppDatabase, id: number, at: string): void {
  db.transaction(() => {
    const sent = db
      .prepare<[string, number], { uid: string; contact_id: number | null; revoked_at: string }>(
        'UPDATE client_revocations SET uploaded_at = ? WHERE id = ? RETURNING uid, contact_id, revoked_at',
      )
      .get(at, id);
    if (sent === undefined) return;
    forgetPossibleAccess(db, sent.uid);
    if (sent.contact_id !== null) {
      forgetFulfilledDeletion(db, sent.contact_id, sent.revoked_at);
    }
  }).immediate();
}

const PENDING_INVITATIONS = `
  FROM client_invitations i JOIN client_access a ON a.contact_id = i.contact_id
  WHERE i.uploaded_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > ?`;

export function listPendingInvitations(db: AppDatabase, now: string): PendingInvitation[] {
  return db
    .prepare<[string], PendingInvitation>(
      `SELECT i.id, i.uid, i.contact_id, i.code_hash, i.expires_at, i.uploaded_at, a.uid AS client_uid ${PENDING_INVITATIONS} ORDER BY i.id`,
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

export function listPendingSnapshots(db: AppDatabase): PublishedRow[] {
  return db
    .prepare<[], PublishedRow>(
      `SELECT ${ACCESS_COLUMNS} FROM client_access WHERE ${PENDING_SNAPSHOT} ORDER BY contact_id`,
    )
    .all();
}

export function markSnapshotSent(db: AppDatabase, clientUid: string, revision: number): void {
  db.prepare<[number, string, number, number]>(
    'UPDATE client_access SET uploaded_revision = ? WHERE uid = ? AND uploaded_revision < ? AND revision >= ?',
  ).run(revision, clientUid, revision, revision);
}

export function raiseRevision(db: AppDatabase, clientUid: string, revision: number): void {
  db.prepare<[number, string, number]>(
    'UPDATE client_access SET revision = ? WHERE uid = ? AND revision < ?',
  ).run(revision, clientUid, revision);
}

export function setJoined(db: AppDatabase, clientUid: string, joinedAt: string | null): void {
  db.prepare<[string | null, string, string | null]>(
    'UPDATE client_access SET joined_at = ? WHERE uid = ? AND revoked_at IS NULL AND joined_at IS NOT ?',
  ).run(joinedAt, clientUid, joinedAt);
}

export function listCurrentAccesses(db: AppDatabase): AccessRow[] {
  return db
    .prepare<[], AccessRow>(
      `SELECT ${ACCESS_COLUMNS} FROM client_access WHERE revoked_at IS NULL ORDER BY contact_id`,
    )
    .all();
}

export function listKnownClientUids(db: AppDatabase): Set<string> {
  return new Set(
    db
      .prepare<[], string>('SELECT uid FROM client_access UNION SELECT uid FROM client_revocations')
      .pluck()
      .all(),
  );
}

export function insertUnknownRevocation(db: AppDatabase, uid: string, at: string): void {
  db.prepare<[string, string]>(
    `INSERT INTO client_revocations (uid, contact_id, revoked_at, connection_id)
     VALUES (?, NULL, ?, ${CURRENT}) ON CONFLICT DO NOTHING`,
  ).run(uid, at);
}

export function reopenRevocation(db: AppDatabase, uid: string): void {
  db.prepare<[string]>(
    `INSERT INTO client_revocations (uid, contact_id, revoked_at, connection_id)
     SELECT uid, contact_id, MIN(revoked_at), ${CURRENT} FROM client_revocations
     WHERE uid = ? GROUP BY uid
     ON CONFLICT (uid, COALESCE(connection_id, 0)) DO UPDATE SET uploaded_at = NULL`,
  ).run(uid);
}

export function forgetSentInvitations(db: AppDatabase, contactId: number): void {
  db.prepare<[number]>(
    'UPDATE client_invitations SET uploaded_at = NULL WHERE contact_id = ? AND uploaded_at IS NOT NULL',
  ).run(contactId);
}

export function assignRevocationsWithoutConnection(db: AppDatabase): void {
  db.prepare(
    `UPDATE client_revocations SET connection_id = ${CURRENT} WHERE connection_id IS NULL`,
  ).run();
}

export function forgetUploads(db: AppDatabase): void {
  db.prepare('UPDATE client_access SET uploaded_revision = 0, joined_at = NULL').run();
  db.prepare('UPDATE client_invitations SET uploaded_at = NULL').run();
}

export function countPendingUploads(db: AppDatabase, now: string): number {
  return db
    .prepare<[string], number>(
      `SELECT (SELECT COUNT(*) FROM client_revocations r WHERE ${IS_PENDING})
        + (SELECT COUNT(*) ${PENDING_INVITATIONS})
        + (SELECT COUNT(*) FROM client_access WHERE ${PENDING_SNAPSHOT})`,
    )
    .pluck()
    .get(now) as number;
}
