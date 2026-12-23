import type { CoachStatusClient, CoachStatusResponse } from '../../shared/platform/api';
import type { UnknownAccess } from '../../shared/platform/coach-ipc';
import { MAX_REVISION } from '../../shared/platform/snapshot';
import {
  type AccessRow,
  findAccess,
  forgetSentInvitations,
  listCurrentAccesses,
  listKnownClientUids,
  notePossibleAccess,
  raiseRevision,
  reopenRevocation,
  setJoined,
} from './access-repository';
import type { PlatformContext } from './context';
import { publishEmptySpace } from './publication';
import { readSettings, saveEventsCursor } from './settings';

const LARGEST_REVISION_JUMP = 1_000_000;

export type ReconciliationProblem = 'revision-absurd' | 'coach-name-empty' | 'empty-space-rejected';

export const isPlausibleRevision = (remote: number, local: number): boolean =>
  remote < MAX_REVISION && remote - local <= LARGEST_REVISION_JUMP;

export function listUnknownAccesses(
  { db }: PlatformContext,
  clients: readonly CoachStatusClient[],
): UnknownAccess[] {
  const known = listKnownClientUids(db);
  return clients
    .filter(({ clientId }) => !known.has(clientId))
    .map(({ clientId, name, joinedAt }) => ({ uid: clientId, name, joinedAt }));
}

function reconcileRevision(
  context: PlatformContext,
  access: AccessRow,
  publishedRevision: number | null,
): ReconciliationProblem | null {
  const { db } = context;
  const remote = publishedRevision ?? 0;
  const { uid, revision, uploaded_revision: uploaded, snapshot } = access;
  if (remote === uploaded) return null;
  if (!isPlausibleRevision(remote, revision)) return 'revision-absurd';
  if (snapshot === null) {
    raiseRevision(db, uid, remote);
    if (readSettings(db).coach_name === '') return 'coach-name-empty';
    const raised = findAccess(db, access.contact_id) as AccessRow;
    return publishEmptySpace(context, raised).ok ? null : 'empty-space-rejected';
  }
  const isPendingUpload = revision > uploaded && revision >= remote;
  if (!isPendingUpload) raiseRevision(db, uid, Math.max(remote, revision) + 1);
  return null;
}

export function reconcileWithServer(
  context: PlatformContext,
  { acknowledgedThrough, clients }: CoachStatusResponse,
): ReconciliationProblem[] {
  const { db } = context;
  const remoteByUid = new Map(clients.map((client) => [client.clientId, client]));
  return db
    .transaction(() => {
      if (acknowledgedThrough < readSettings(db).events_cursor) {
        saveEventsCursor(db, acknowledgedThrough);
      }
      for (const uid of remoteByUid.keys()) reopenRevocation(db, uid);
      const problems: ReconciliationProblem[] = [];
      for (const access of listCurrentAccesses(db)) {
        const remote = remoteByUid.get(access.uid);
        setJoined(db, access.uid, remote?.joinedAt ?? null);
        if (remote === undefined) forgetSentInvitations(db, access.contact_id);
        else notePossibleAccess(db, access.uid);
        const problem = reconcileRevision(context, access, remote?.publishedRevision ?? null);
        if (problem) problems.push(problem);
      }
      return problems;
    })
    .immediate();
}
