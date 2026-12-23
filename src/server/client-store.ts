import { setImmediate } from 'node:timers/promises';
import { INVITATION_MAX_DEVICES } from '../shared/platform/access';
import { RECENT_EVENTS_BYTES, RECENT_EVENTS_SIZE } from '../shared/platform/api';
import type { ClientEvent } from '../shared/platform/client-events';
import type { ClientSnapshot, VersionedSnapshot } from '../shared/platform/snapshot';
import type { ServerDatabase } from './database';
import { spaceIdOf } from './space-id';
import { takeWithin } from './take-within';

const EXPORT_CHUNK = { maxItems: 200, maxBytes: 250_000 };

export interface ClientSession {
  id: number;
  clientId: number;
  workspaceId: number;
  spaceId: string;
  consentVersion: number | null;
  expiresAt: string;
}

export interface NewSession {
  tokenHash: string;
  now: string;
  expiresAt: string;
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
  exportText(clientId: number, exportedAt: string): AsyncIterable<string>;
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

export class CopyInterruptedError extends Error {
  constructor() {
    super('El acceso se retiró mientras se descargaba la copia.');
  }
}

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
  const selectSession = db.prepare<
    [string, string],
    Omit<ClientSession, 'spaceId'> & { clientUid: string }
  >(
    `SELECT sessions.id, sessions.client_id AS clientId, clients.uid AS clientUid,
       clients.workspace_id AS workspaceId,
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
  const isCurrentClient = db
    .prepare<[number], number>('SELECT 1 FROM clients WHERE id = ? AND removed_at IS NULL')
    .pluck();
  const updateConsent = db.prepare<[number, string, number, number]>(
    `UPDATE clients SET consent_version = ?, consented_at = ?
     WHERE id = ? AND consent_version IS NOT ?`,
  );
  const selectClient = db.prepare<[number], ClientRow>(
    `SELECT revision, snapshot, consent_version AS consentVersion, consented_at AS consentedAt,
       joined_at AS joinedAt
     FROM clients WHERE id = ?`,
  );
  const selectRecentEvents = db
    .prepare<[number], string>('SELECT body FROM events WHERE client_id = ? ORDER BY sequence DESC')
    .pluck();
  const selectExportEvents = db.prepare<
    [number, number],
    { sequence: number; receivedAt: string; body: string }
  >(
    `SELECT sequence, received_at AS receivedAt, body FROM events
     WHERE client_id = ? AND sequence > ? ORDER BY sequence`,
  );
  const hasEvent = db
    .prepare<[number, string], number>('SELECT 1 FROM events WHERE client_id = ? AND uid = ?')
    .pluck();
  const selectEventBytes = db
    .prepare<[number], number>('SELECT event_bytes FROM clients WHERE id = ?')
    .pluck();
  const hasDeletionRequest = db
    .prepare<[number], number>(
      `SELECT 1 FROM events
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
      let asksDeletion = hasDeletionRequest.get(session.clientId) !== undefined;
      const pending = unique
        .filter((event) => {
          if (hasEvent.get(session.clientId, event.id) !== undefined) return false;
          if (event.type !== 'deletion-request') return true;
          const isFirst = !asksDeletion;
          asksDeletion = true;
          return isFirst;
        })
        .map((event) => ({ event, body: JSON.stringify(event) }));
      const added = pending
        .filter(({ event }) => event.type !== 'deletion-request')
        .reduce((total, { body }) => total + Buffer.byteLength(body), 0);
      const fits = added === 0 || (selectEventBytes.get(session.clientId) ?? 0) + added <= maxBytes;

      const left = new Set<string>();
      for (const { event, body } of pending) {
        if (!fits && event.type !== 'deletion-request') {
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

  async function* exportText(clientId: number, exportedAt: string): AsyncGenerator<string> {
    const { joinedAt, consentVersion, consentedAt, revision, snapshot } = readClient(clientId);
    const consent =
      consentVersion === null ? null : { version: consentVersion, acceptedAt: consentedAt };
    const sessions = selectSessions.all(clientId);
    const summary = JSON.stringify({ exportedAt, joinedAt, consent, sessions });
    const published = snapshot && `{"revision":${revision},"snapshot":${snapshot}}`;
    yield `${summary.slice(0, -1)},"published":${published},"events":[`;
    let after = 0;
    let hasMore = true;
    while (hasMore) {
      if (isCurrentClient.get(clientId) === undefined) throw new CopyInterruptedError();
      const chunk = takeWithin(
        selectExportEvents.iterate(clientId, after),
        ({ body }) => Buffer.byteLength(body),
        EXPORT_CHUNK,
      );
      const items = chunk.items.map(
        ({ receivedAt, body }) => `{"receivedAt":${JSON.stringify(receivedAt)},"event":${body}}`,
      );
      if (items.length > 0) yield `${after === 0 ? '' : ','}${items.join(',')}`;
      after = chunk.items.at(-1)?.sequence ?? after;
      hasMore = chunk.hasMore;
      await setImmediate();
    }
    if (isCurrentClient.get(clientId) === undefined) throw new CopyInterruptedError();
    yield ']}';
  }

  return {
    redeem: (...input) => redeem.immediate(...input),
    findSession: (tokenHash, now) => {
      const row = selectSession.get(tokenHash, now);
      if (!row) return undefined;
      const { clientUid, ...session } = row;
      return { ...session, spaceId: spaceIdOf(session.workspaceId, clientUid) };
    },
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
    readSpace: (clientId) => {
      const recent = takeWithin(
        selectRecentEvents.iterate(clientId),
        (body) => Buffer.byteLength(body),
        { maxItems: RECENT_EVENTS_SIZE, maxBytes: RECENT_EVENTS_BYTES },
      );
      return {
        published: toPublished(readClient(clientId)),
        events: recent.items.reverse().map((body) => JSON.parse(body) as ClientEvent),
      };
    },
    exportText,
  };
}
