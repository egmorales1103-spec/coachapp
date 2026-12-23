import { INVITATION_MAX_DEVICES } from '../shared/platform/access';
import type { ClientEvent } from '../shared/platform/client-events';
import type { ClientSnapshot, VersionedSnapshot } from '../shared/platform/snapshot';
import type { ServerDatabase } from './database';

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
  ): boolean;
  readSpace(clientId: number): { published: VersionedSnapshot | null; events: ClientEvent[] };
  readExport(clientId: number): ClientExport;
}

interface ClientRow {
  revision: number | null;
  snapshot: string | null;
  consentVersion: number | null;
  consentedAt: string | null;
}

const toPublished = ({ revision, snapshot }: ClientRow): VersionedSnapshot | null =>
  revision === null || snapshot === null
    ? null
    : { revision, snapshot: JSON.parse(snapshot) as ClientSnapshot };

export function createClientStore(db: ServerDatabase): ClientStore {
  const selectInvitation = db.prepare<
    [string, string, number],
    { id: number; clientId: number; isExhausted: number }
  >(
    `SELECT id, client_id AS clientId, uses >= ?3 AS isExhausted
     FROM invitations
     WHERE code_hash = ?1 AND cancelled_at IS NULL AND expires_at > ?2
     ORDER BY id DESC LIMIT 1`,
  );
  const useInvitation = db.prepare<[number]>('UPDATE invitations SET uses = uses + 1 WHERE id = ?');
  const insertSession = db.prepare<[number, string, string, string]>(
    'INSERT INTO sessions (client_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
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
    `SELECT revision, snapshot, consent_version AS consentVersion, consented_at AS consentedAt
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
      const invitation = selectInvitation.get(codeHash, session.now, INVITATION_MAX_DEVICES);
      if (!invitation) return 'rejected';
      if (current?.clientId === invitation.clientId) return 'kept';
      if (invitation.isExhausted) return 'rejected';
      if (current) deleteSessionById.run(current.id);
      useInvitation.run(invitation.id);
      insertSession.run(invitation.clientId, session.tokenHash, session.now, session.expiresAt);
      return 'created';
    },
  );

  const saveEvents = db.transaction(
    (session: ClientSession, events: readonly ClientEvent[], now: string, maxBytes: number) => {
      const unique = new Map(events.map((event) => [event.id, event]));
      const pending = [...unique.values()]
        .filter((event) => hasEvent.get(session.clientId, event.id) === undefined)
        .map((event) => ({ id: event.id, body: JSON.stringify(event) }));
      if (pending.length === 0) return true;
      const added = pending.reduce((total, { body }) => total + Buffer.byteLength(body), 0);
      if ((sumEventBytes.get(session.clientId) ?? 0) + added > maxBytes) return false;
      for (const { id, body } of pending) {
        const sequence = nextSequence.get(session.workspaceId);
        if (sequence === undefined) throw new Error('El espacio de trabajo no existe');
        insertEvent.run(session.workspaceId, sequence, session.clientId, id, body, now);
      }
      return true;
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
