import { setImmediate } from 'node:timers/promises';
import {
  type CoachStatusClient,
  EVENTS_PAGE_BYTES,
  EVENTS_PAGE_SIZE,
  type EventsPage,
  type InvitationRequest,
} from '../shared/platform/api';
import type { ClientEvent } from '../shared/platform/client-events';
import type { VersionedSnapshot } from '../shared/platform/snapshot';
import type { ServerDatabase } from './database';
import { takeWithin } from './take-within';

const PAGE_ENVELOPE_BYTES = 100;
const PURGE_BATCH_SIZE = 200;
const PURGE_TURN_MS = 15;

export interface Workspace {
  id: number;
  lastSequence: number;
  acknowledgedSequence: number;
}

export type SnapshotOutcome =
  | { kind: 'stored'; revision: number; hasReplaced: boolean }
  | { kind: 'stale'; currentRevision: number }
  | { kind: 'revoked' };

export type InvitationOutcome = 'stored' | 'repeated' | 'conflict' | 'revoked';

export type RemovalOutcome =
  | { kind: 'removed' }
  | { kind: 'ahead' }
  | { kind: 'pending'; pendingThrough: number };

interface EventRow {
  sequence: number;
  clientId: string;
  body: string;
}

export interface CoachStore {
  createWorkspace(tokenHash: string, now: string): void;
  findWorkspace(tokenHash: string): Workspace | undefined;
  saveSnapshot(
    workspaceId: number,
    clientUid: string,
    published: VersionedSnapshot,
    now: string,
  ): SnapshotOutcome;
  saveInvitation(
    workspaceId: number,
    clientUid: string,
    invitation: InvitationRequest,
    now: string,
  ): InvitationOutcome;
  listClients(workspaceId: number): CoachStatusClient[];
  deleteAccess(
    workspaceId: number,
    clientUid: string,
    through: number,
    now: string,
  ): RemovalOutcome;
  purgeRemoved(): Promise<void>;
  listEvents(workspaceId: number, after: number): EventsPage;
  acknowledge(workspaceId: number, through: number): boolean;
}

export function createCoachStore(db: ServerDatabase): CoachStore {
  const insertWorkspace = db.prepare<[string, string]>(
    'INSERT INTO workspaces (token_hash, created_at) VALUES (?, ?)',
  );
  const selectWorkspace = db.prepare<[string], Workspace>(
    `SELECT id, last_sequence AS lastSequence, acknowledged_sequence AS acknowledgedSequence
     FROM workspaces WHERE token_hash = ?`,
  );
  const insertClient = db.prepare<[number, string, string]>(
    `INSERT INTO clients (workspace_id, uid, created_at) VALUES (?, ?, ?)
     ON CONFLICT (workspace_id, uid) DO NOTHING`,
  );
  const selectClient = db.prepare<
    [number, string],
    { id: number; revision: number | null; snapshot: string | null }
  >('SELECT id, revision, snapshot FROM clients WHERE workspace_id = ? AND uid = ?');
  const selectClients = db.prepare<[number], CoachStatusClient>(
    `SELECT uid AS clientId, published_name AS name,
       revision AS publishedRevision, joined_at AS joinedAt
     FROM clients WHERE workspace_id = ? AND removed_at IS NULL ORDER BY id`,
  );
  const selectLastEvent = db
    .prepare<[number, string], number | null>(
      `SELECT MAX(events.sequence)
       FROM events JOIN clients ON clients.id = events.client_id
       WHERE clients.workspace_id = ? AND clients.uid = ? AND clients.removed_at IS NULL`,
    )
    .pluck();
  const selectLastSequence = db
    .prepare<[number], number>('SELECT last_sequence FROM workspaces WHERE id = ?')
    .pluck();
  const updateSnapshot = db.prepare<[number, string, string, number]>(
    'UPDATE clients SET revision = ?, snapshot = ?, published_name = ? WHERE id = ?',
  );
  const selectInvitation = db
    .prepare<[number, string], string>(
      'SELECT code_hash FROM invitations WHERE client_id = ? AND uid = ?',
    )
    .pluck();
  const cancelInvitations = db.prepare<[string, number]>(
    'UPDATE invitations SET cancelled_at = ? WHERE client_id = ? AND cancelled_at IS NULL',
  );
  const insertInvitation = db.prepare<[number, string, string, string, string]>(
    `INSERT INTO invitations (client_id, uid, code_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const deleteSessions = db.prepare<[number]>('DELETE FROM sessions WHERE client_id = ?');
  const deleteInvitations = db.prepare<[number]>('DELETE FROM invitations WHERE client_id = ?');
  const markRemoved = db.prepare<[string, number]>(
    `UPDATE clients SET removed_at = ?, revision = NULL, snapshot = NULL, published_name = NULL,
       consent_version = NULL, consented_at = NULL, joined_at = NULL
     WHERE id = ?`,
  );
  const selectRemoved = db
    .prepare<[], number>('SELECT id FROM clients WHERE removed_at IS NOT NULL LIMIT 1')
    .pluck();
  const deleteEventBatch = db.prepare<[number, number]>(
    `DELETE FROM events
     WHERE rowid IN (SELECT rowid FROM events WHERE client_id = ? LIMIT ?)`,
  );
  const deleteClient = db.prepare<[number]>('DELETE FROM clients WHERE id = ?');
  const insertRevocation = db.prepare<[number, string, string]>(
    `INSERT INTO revoked_clients (workspace_id, uid, revoked_at) VALUES (?, ?, ?)
     ON CONFLICT (workspace_id, uid) DO NOTHING`,
  );
  const selectRevocation = db
    .prepare<[number, string], number>(
      'SELECT 1 FROM revoked_clients WHERE workspace_id = ? AND uid = ?',
    )
    .pluck();
  const selectEvents = db.prepare<[number, number], EventRow>(
    `SELECT events.sequence, clients.uid AS clientId, events.body
     FROM events
     JOIN clients ON clients.id = events.client_id AND clients.workspace_id = events.workspace_id
     WHERE events.workspace_id = ? AND events.sequence > ? AND clients.removed_at IS NULL
     ORDER BY events.sequence`,
  );
  const updateAcknowledged = db.prepare<[number, number, number]>(
    `UPDATE workspaces SET acknowledged_sequence = MAX(acknowledged_sequence, ?)
     WHERE id = ? AND last_sequence >= ?`,
  );

  const isRevoked = (workspaceId: number, clientUid: string): boolean =>
    selectRevocation.get(workspaceId, clientUid) !== undefined;

  const ensureClient = (workspaceId: number, clientUid: string, now: string) => {
    insertClient.run(workspaceId, clientUid, now);
    const client = selectClient.get(workspaceId, clientUid);
    if (!client) throw new Error('No se pudo crear el espacio del cliente');
    return client;
  };

  const saveSnapshot = db.transaction(
    (
      workspaceId: number,
      clientUid: string,
      { revision, snapshot }: VersionedSnapshot,
      now: string,
    ): SnapshotOutcome => {
      if (isRevoked(workspaceId, clientUid)) return { kind: 'revoked' };
      const client = ensureClient(workspaceId, clientUid, now);
      const content = JSON.stringify(snapshot);
      if (client.revision !== null && revision <= client.revision) {
        return revision === client.revision && content === client.snapshot
          ? { kind: 'stored', revision, hasReplaced: false }
          : { kind: 'stale', currentRevision: client.revision };
      }
      updateSnapshot.run(revision, content, snapshot.clientName, client.id);
      return { kind: 'stored', revision, hasReplaced: client.revision !== null };
    },
  );

  const saveInvitation = db.transaction(
    (
      workspaceId: number,
      clientUid: string,
      { id, codeHash, expiresAt }: InvitationRequest,
      now: string,
    ): InvitationOutcome => {
      if (isRevoked(workspaceId, clientUid)) return 'revoked';
      const client = ensureClient(workspaceId, clientUid, now);
      const existingHash = selectInvitation.get(client.id, id);
      if (existingHash !== undefined) return existingHash === codeHash ? 'repeated' : 'conflict';
      cancelInvitations.run(now, client.id);
      insertInvitation.run(client.id, id, codeHash, expiresAt, now);
      return 'stored';
    },
  );

  const deleteAccess = db.transaction(
    (workspaceId: number, clientUid: string, through: number, now: string): RemovalOutcome => {
      if (through > (selectLastSequence.get(workspaceId) ?? 0)) return { kind: 'ahead' };
      const pendingThrough = selectLastEvent.get(workspaceId, clientUid) ?? 0;
      if (pendingThrough > through) return { kind: 'pending', pendingThrough };
      insertRevocation.run(workspaceId, clientUid, now);
      const client = selectClient.get(workspaceId, clientUid);
      if (client) {
        deleteSessions.run(client.id);
        deleteInvitations.run(client.id);
        markRemoved.run(now, client.id);
      }
      return { kind: 'removed' };
    },
  );

  const purgeForOneTurn = db.transaction((clientId: number): void => {
    const endsAt = performance.now() + PURGE_TURN_MS;
    let changes = PURGE_BATCH_SIZE;
    while (changes === PURGE_BATCH_SIZE && performance.now() < endsAt) {
      changes = deleteEventBatch.run(clientId, PURGE_BATCH_SIZE).changes;
    }
    if (changes < PURGE_BATCH_SIZE) deleteClient.run(clientId);
  });

  const purgeRemoved = async (): Promise<void> => {
    while (db.open) {
      const clientId = selectRemoved.get();
      if (clientId === undefined) return;
      purgeForOneTurn.immediate(clientId);
      await setImmediate();
    }
  };

  return {
    purgeRemoved,
    createWorkspace: (tokenHash, now) => {
      insertWorkspace.run(tokenHash, now);
    },
    findWorkspace: (tokenHash) => selectWorkspace.get(tokenHash),
    saveSnapshot: (...input) => saveSnapshot.immediate(...input),
    saveInvitation: (...input) => saveInvitation.immediate(...input),
    listClients: (workspaceId) => selectClients.all(workspaceId),
    deleteAccess: (...input) => deleteAccess.immediate(...input),
    listEvents: (workspaceId, after) => {
      const { items, hasMore } = takeWithin(
        selectEvents.iterate(workspaceId, after),
        ({ body }) => Buffer.byteLength(body) + PAGE_ENVELOPE_BYTES,
        { maxItems: EVENTS_PAGE_SIZE, maxBytes: EVENTS_PAGE_BYTES - PAGE_ENVELOPE_BYTES },
      );
      return {
        events: items.map(({ sequence, clientId, body }) => ({
          sequence,
          clientId,
          event: JSON.parse(body) as ClientEvent,
        })),
        hasMore,
      };
    },
    acknowledge: (workspaceId, through) =>
      updateAcknowledged.run(through, workspaceId, through).changes === 1,
  };
}
