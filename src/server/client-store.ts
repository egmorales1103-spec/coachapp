import { INVITATION_MAX_DEVICES } from '../shared/platform/access';
import type { ClientEvent } from '../shared/platform/client-events';
import type { ClientSnapshot, VersionedSnapshot } from '../shared/platform/snapshot';
import type { ServerDatabase } from './database';

const MAX_RESERVED_DELETION_REQUESTS = 20;

export interface ClientSession {
  id: number;
  clientId: number;
  workspaceId: number;
  consentVersion: number | null;
  expiresAt: string;
}

export interface NewSession {
  tokenHash: string;
  now: string;
  expiresAt: string;
}

export interface StoredEvent {
  receivedAt: string;
  event: ClientEvent;
}

export interface ClientExport {
  joinedAt: string | null;
  consent: { version: number; acceptedAt: string } | null;
  published: VersionedSnapshot | null;
  events: StoredEvent[];
  sessions: { createdAt: string; expiresAt: string }[];
}

export interface ClientStore {
  redeem(
    codeHash: string,
    current: ClientSession | undefined,
    session: NewSession,
  ): 'created' | 'kept' | 'rejected';
  findSession(tokenHash: string, now: string): ClientSession | undefined;
  renewSession(sessionId: number, expiresAt: string): void;
  deleteSession(tokenHash: string): void;
  deleteExpiredSessions(now: string): void;
  saveConsent(clientId: number, version: number, now: string): void;
  saveEvents(
    session: ClientSession,
    events: readonly ClientEvent[],
    now: string,
    maxBytes: number,
  ): string[];
  readSpace(clientId: number): { published: VersionedSnapshot | null; events: ClientEvent[] };
  readExport(clientId: number): ClientExport;
}

interface ClientRow {
  revision: number | null;
  snapshot: string | null;
  consentVersion: number | null;
  consentedAt: string | null;
  joinedAt: string | null;
}

const toPublished = ({ revision, snapshot }: ClientRow): VersionedSnapshot | null =>
  revision === null || snapshot === null
    ? null
    : { revision, snapshot: JSON.parse(snapshot) as ClientSnapshot };

export function createClientStore(db: ServerDatabase): ClientStore {
  const selectInvitation = db.prepare<
    [number, string, string],
    { id: number; clientId: number; isExhausted: number }
  >(
    `SELECT id, client_id AS clientId, uses >= ? AS isExhausted
     FROM invitations
     WHERE code_hash = ? AND cancelled_at IS NULL AND expires_at > ?
     ORDER BY id DESC LIMIT 1`,
  );
  const useInvitation = db.prepare<[number]>('UPDATE invitations SET uses = uses + 1 WHERE id = ?');
  const insertSession = db.prepare<[number, string, string, string]>(
    'INSERT INTO sessions (client_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
  );
  const markJoined = db.prepare<[string, number]>(
    'UPDATE clients SET joined_at = ? WHERE id = ? AND joined_at IS NULL',
  );
  const selectSession = db.prepare<[string, string], ClientSession>(
    `SELECT sessions.id, sessions.client_id AS clientId, clients.workspace_id AS workspaceId,
       clients.consent_version AS consentVersion, sessions.expires_at AS expiresAt
     FROM sessions JOIN clients ON clients.id = sessions.client_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  );
  const updateSession = db.prepare<[string, number]>(
    'UPDATE sessions SET expires_at = ? WHERE id = ?',
  );
  const deleteSessionById = db.prepare<[number]>('DELETE FROM sessions WHERE id = ?');
  const deleteSessionByToken = db.prepare<[string]>('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpired = db.prepare<[string]>('DELETE FROM sessions WHERE expires_at <= ?');
  const updateConsent = db.prepare<[number, string, number, number]>(
    `UPDATE clients SET consent_version = ?, consented_at = ?
     WHERE id = ? AND consent_version IS NOT ?`,
  );
  const selectClient = db.prepare<[number], ClientRow>(
    `SELECT revision, snapshot, consent_version AS consentVersion, consented_at AS consentedAt,
       joined_at AS joinedAt
     FROM clients WHERE id = ?`,
  );
  const selectEvents = db.prepare<[number], { receivedAt: string; body: string }>(
    `SELECT received_at AS receivedAt, body FROM events WHERE client_id = ? ORDER BY sequence`,
  );
  const hasEvent = db
    .prepare<[number, string], number>('SELECT 1 FROM events WHERE client_id = ? AND uid = ?')
    .pluck();
  const sumEventBytes = db
    .prepare<[number], number>(
      'SELECT COALESCE(SUM(length(CAST(body AS BLOB))), 0) FROM events WHERE client_id = ?',
    )
    .pluck();
  const countDeletionRequests = db
    .prepare<[number], number>(
      `SELECT COUNT(*) FROM events
       WHERE client_id = ? AND json_extract(body, '$.type') = 'deletion-request'`,
    )
    .pluck();
  const nextSequence = db
    .prepare<[number], number>(
      'UPDATE workspaces SET last_sequence = last_sequence + 1 WHERE id = ? RETURNING last_sequence',
    )
    .pluck();
  const insertEvent = db.prepare<[number, number, number, string, string, string]>(
    `INSERT INTO events (workspace_id, sequence, client_id, uid, body, received_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const selectSessions = db.prepare<[number], { createdAt: string; expiresAt: string }>(
    `SELECT created_at AS createdAt, expires_at AS expiresAt
     FROM sessions WHERE client_id = ? ORDER BY id`,
  );

  const readClient = (clientId: number): ClientRow => {
    const client = selectClient.get(clientId);
    if (!client) throw new Error('La sesión no tiene un cliente asociado');
    return client;
  };

  const redeem = db.transaction(
    (codeHash: string, current: ClientSession | undefined, session: NewSession) => {
      const invitation = selectInvitation.get(INVITATION_MAX_DEVICES, codeHash, session.now);
      if (!invitation) return 'rejected';
      if (current?.clientId === invitation.clientId) return 'kept';
      if (invitation.isExhausted) return 'rejected';
      if (current) deleteSessionById.run(current.id);
      useInvitation.run(invitation.id);
      markJoined.run(session.now, invitation.clientId);
      insertSession.run(invitation.clientId, session.tokenHash, session.now, session.expiresAt);
      return 'created';
    },
  );

  const saveEvents = db.transaction(
    (session: ClientSession, events: readonly ClientEvent[], now: string, maxBytes: number) => {
      const unique = [...new Map(events.map((event) => [event.id, event])).values()];
      const pending = unique
        .filter((event) => hasEvent.get(session.clientId, event.id) === undefined)
        .map((event) => ({ event, body: JSON.stringify(event) }));
      if (pending.length === 0) return unique.map(({ id }) => id);

      let reserved =
        MAX_RESERVED_DELETION_REQUESTS - (countDeletionRequests.get(session.clientId) ?? 0);
      const usesReserve = new Set<string>();
      for (const { event } of pending) {
        if (event.type !== 'deletion-request' || reserved <= 0) continue;
        reserved -= 1;
        usesReserve.add(event.id);
      }
      const added = pending
        .filter(({ event }) => !usesReserve.has(event.id))
        .reduce((total, { body }) => total + Buffer.byteLength(body), 0);
      const fits = (sumEventBytes.get(session.clientId) ?? 0) + added <= maxBytes;

      const left = new Set<string>();
      for (const { event, body } of pending) {
        if (!fits && !usesReserve.has(event.id)) {
          left.add(event.id);
          continue;
        }
        const sequence = nextSequence.get(session.workspaceId);
        if (sequence === undefined) throw new Error('El espacio de trabajo no existe');
        insertEvent.run(session.workspaceId, sequence, session.clientId, event.id, body, now);
      }
      return unique.map(({ id }) => id).filter((id) => !left.has(id));
    },
  );

  return {
    redeem: (...input) => redeem.immediate(...input),
    findSession: (tokenHash, now) => selectSession.get(tokenHash, now),
    renewSession: (sessionId, expiresAt) => {
      updateSession.run(expiresAt, sessionId);
    },
    deleteSession: (tokenHash) => {
      deleteSessionByToken.run(tokenHash);
    },
    deleteExpiredSessions: (now) => {
      deleteExpired.run(now);
    },
    saveConsent: (clientId, version, now) => {
      updateConsent.run(version, now, clientId, version);
    },
    saveEvents: (...input) => saveEvents.immediate(...input),
    readSpace: (clientId) => ({
      published: toPublished(readClient(clientId)),
      events: selectEvents.all(clientId).map(({ body }) => JSON.parse(body) as ClientEvent),
    }),
    readExport: (clientId) => {
      const client = readClient(clientId);
      return {
        joinedAt: client.joinedAt,
        consent:
          client.consentVersion === null || client.consentedAt === null
            ? null
            : { version: client.consentVersion, acceptedAt: client.consentedAt },
        published: toPublished(client),
        events: selectEvents.all(clientId).map(({ receivedAt, body }) => ({
          receivedAt,
          event: JSON.parse(body) as ClientEvent,
        })),
        sessions: selectSessions.all(clientId),
      };
    },
  };
}
