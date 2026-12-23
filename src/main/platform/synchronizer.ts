import type { CoachStatusClient } from '../../shared/platform/api';
import {
  type BlockedServerChange,
  COACH_NAME_MISSING_MESSAGE,
  type SyncOutcome,
} from '../../shared/platform/coach-ipc';
import type { VersionedSnapshot } from '../../shared/platform/snapshot';
import { logError } from '../error-log/error-log';
import {
  countAccessesOnServer,
  countPendingRevocations,
  listPendingInvitations,
  listPendingRevocations,
  listPendingSnapshots,
  markInvitationSent,
  markRevocationSent,
  markSnapshotSent,
  notePossibleAccess,
  type PublishedRow,
  raiseRevision,
  revokeAccess,
} from './access-repository';
import type { PlatformContext } from './context';
import { saveEventsPage } from './download';
import { readPublishedSnapshot, refreshAllPublishedBilling } from './publication';
import { isPlausibleRevision, reconcileWithServer } from './reconciliation';
import {
  createServerClient,
  currentRevisionOf,
  type ServerClient,
  ServerFailureError,
  ServerRejectionError,
  ServerUnauthorizedError,
  ServerUnavailableError,
  type Timers,
} from './server-client';
import {
  listOtherConnections,
  readSettings,
  saveEnrollment,
  saveLastSync,
  switchConnection,
} from './settings';

export const SYNC_INTERVAL_MS = 30_000;
export const FIRST_RETRY_MS = 5_000;
export const LONGEST_RETRY_MS = 300_000;
const MAX_PAGES_PER_SYNC = 1_000;
const MAX_REVOCATION_ATTEMPTS = 3;
const CONFLICT = 409;
const GONE = 410;

const MESSAGES = {
  offline:
    'No hay conexión con el espacio en línea. Tus cambios quedaron guardados y se envían solos cuando vuelva.',
  rejected:
    'El espacio en línea no aceptó una parte de los cambios. Se vuelve a intentar solo; si sigue pasando, avisá al soporte.',
  serverFailure:
    'El espacio en línea tuvo un problema con una parte de los cambios. Quedaron guardados y se vuelve a intentar solo.',
  coachName: COACH_NAME_MISSING_MESSAGE,
  clock:
    'No se pudo subir una invitación por la fecha. Revisá la fecha y la hora de esta computadora.',
  enrollment:
    'El espacio en línea no reconoce esta computadora. Revisá la clave de inscripción o avisá al soporte.',
  enrollmentKeyMissing:
    'Falta la clave de inscripción para conectar con el espacio en línea. Avisá al soporte.',
  serverUrl: 'La dirección del espacio en línea no es válida. Avisá al soporte.',
  local: 'No se pudieron guardar los datos que llegaron. Revisá que haya espacio en el disco.',
  revokedElsewhere:
    'Una persona ya no tenía acceso y no se volvió a publicar su información. Invitala de nuevo si querés que entre.',
} as const;

export interface SyncReport {
  outcome: SyncOutcome;
  message: string | null;
}

const serverChangeMessage = ({ pendingRemovals, currentAccesses }: BlockedServerChange): string =>
  `Cambió la conexión con el espacio en línea. En la anterior quedan accesos vigentes: ${currentAccesses}, y retiros sin enviar: ${pendingRemovals}. Volvé a la conexión anterior y sincronizá para retirarlos, o confirmá el cambio si querés seguir con la nueva: los retiros quedan sin confirmar.`;

export interface SynchronizerOptions {
  context: PlatformContext;
  enrollmentKey: string | undefined;
  fetch: typeof fetch;
  timers: Timers;
  onFinished?: () => void;
}

export interface Synchronizer {
  start: () => void;
  request: () => void;
  sync: () => Promise<void>;
  report: () => SyncReport;
  serverClients: () => readonly CoachStatusClient[];
  allowServerChange: () => void;
  stop: () => void;
}

class SyncFailure extends Error {
  constructor(readonly report: SyncReport) {
    super('La sincronización no pudo empezar.');
  }
}

const rejected = (message: string): SyncReport => ({ outcome: 'rejected', message });

const isStatus = (error: unknown, status: number): error is ServerRejectionError =>
  error instanceof ServerRejectionError && error.status === status;

const isAccessRevoked = (error: unknown): boolean =>
  isStatus(error, GONE) && error.reason === 'access-revoked';

export function findBlockedServerChange({
  db,
  serverUrl,
}: PlatformContext): BlockedServerChange | null {
  const previousUrl = readSettings(db).server_url;
  if (serverUrl === null || previousUrl === null || previousUrl === serverUrl) return null;
  const pendingRemovals = countPendingRevocations(db);
  const currentAccesses = countAccessesOnServer(db);
  return pendingRemovals + currentAccesses === 0
    ? null
    : { previousUrl, pendingRemovals, currentAccesses };
}

const countChanges = ({ db }: PlatformContext): number =>
  db.prepare<[], number>('SELECT total_changes()').pluck().get() as number;

const versionedSnapshotOf = (row: PublishedRow): VersionedSnapshot | null => {
  const snapshot = readPublishedSnapshot(row);
  return snapshot && { revision: row.revision, snapshot };
};

export function createSynchronizer({
  context,
  enrollmentKey,
  fetch: send,
  timers,
  onFinished,
}: SynchronizerOptions): Synchronizer {
  const { db } = context;
  const stopping = new AbortController();
  let report: SyncReport = {
    outcome: readSettings(db).last_synced_at === null ? 'never' : 'synced',
    message: null,
  };
  let running: Promise<void> | null = null;
  let isRequestedAgain = false;
  let acknowledgedThrough = 0;
  let serverClients: readonly CoachStatusClient[] = [];
  let isServerChangeAllowed = false;
  let changesAtRefresh: number | null = null;
  let failures = 0;
  let nextRun: unknown = null;
  let notice: string | null = null;
  let hasRejections = false;

  const isStopped = () => stopping.signal.aborted;
  const nowIso = () => context.now().toISOString();

  const connect = (token: string | null, serverUrl: string): ServerClient =>
    createServerClient({ serverUrl, token, fetch: send, timers, signal: stopping.signal });

  async function whileOpen<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } finally {
      stopping.signal.throwIfAborted();
    }
  }

  function startOn(serverUrl: string, token: string): ServerClient {
    serverClients = [];
    isServerChangeAllowed = false;
    return connect(token, serverUrl);
  }

  async function reconnect(serverUrl: string): Promise<ServerClient> {
    for (const { id, token } of listOtherConnections(db, serverUrl)) {
      try {
        await whileOpen(connect(token, serverUrl).fetchStatus());
      } catch (error) {
        if (error instanceof ServerUnauthorizedError) continue;
        throw error;
      }
      switchConnection(db, id);
      return startOn(serverUrl, token);
    }
    return enroll(serverUrl);
  }

  async function enroll(serverUrl: string): Promise<ServerClient> {
    if (!enrollmentKey) throw new SyncFailure(rejected(MESSAGES.enrollmentKeyMissing));
    try {
      const token = await whileOpen(connect(null, serverUrl).enroll({ enrollmentKey }));
      saveEnrollment(db, serverUrl, token);
      return startOn(serverUrl, token);
    } catch (error) {
      if (!(error instanceof ServerRejectionError)) throw error;
      logError('platform:sync', 'enrollment-rejected', error);
      throw new SyncFailure(rejected(MESSAGES.enrollment));
    }
  }

  function notifyRejection(message: string): void {
    if (notice !== MESSAGES.coachName) notice = message;
    hasRejections = true;
  }

  function noteRejection(problem: string, error: unknown): void {
    const isFailure = error instanceof ServerFailureError;
    if (!isFailure && !(error instanceof ServerRejectionError)) throw error;
    logError('platform:sync', problem, error);
    if (isFailure) notifyRejection(MESSAGES.serverFailure);
    else notifyRejection(error.reason === 'expiry-too-late' ? MESSAGES.clock : MESSAGES.rejected);
  }

  async function acknowledge(server: ServerClient, cursor: number): Promise<void> {
    if (cursor <= acknowledgedThrough) return;
    try {
      await whileOpen(server.acknowledge({ through: cursor }));
      acknowledgedThrough = cursor;
    } catch (error) {
      noteRejection('acknowledge-rejected', error);
    }
  }

  async function downloadEvents(server: ServerClient): Promise<boolean> {
    for (let page = 0; page < MAX_PAGES_PER_SYNC; page += 1) {
      const after = readSettings(db).events_cursor;
      let received: Awaited<ReturnType<ServerClient['fetchEvents']>>;
      try {
        received = await whileOpen(server.fetchEvents(after));
      } catch (error) {
        noteRejection('events-rejected', error);
        return false;
      }
      const cursor = received.events.length > 0 ? saveEventsPage(context, received.events) : after;
      await acknowledge(server, cursor);
      if (!received.hasMore || cursor === after) return true;
    }
    return true;
  }

  async function sendEach<T extends { id: number }>(
    listPending: () => readonly T[],
    problem: string,
    sendOne: (item: T) => Promise<void>,
  ): Promise<void> {
    const attempted = new Set<number>();
    const next = () => listPending().find(({ id }) => !attempted.has(id));
    for (let item = next(); item !== undefined; item = next()) {
      attempted.add(item.id);
      try {
        await sendOne(item);
      } catch (error) {
        noteRejection(problem, error);
      }
    }
  }

  function acceptRemoteRevocation(clientUid: string, error: unknown): void {
    if (!isAccessRevoked(error)) throw error;
    const at = nowIso();
    db.transaction(() => revokeAccess(db, { uid: clientUid, at, uploadedAt: at })).immediate();
    notice ??= MESSAGES.revokedElsewhere;
  }

  async function revokeAfterDownloading(server: ServerClient, clientUid: string): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await whileOpen(server.revoke(clientUid, readSettings(db).events_cursor));
        return;
      } catch (error) {
        if (isAccessRevoked(error)) return;
        const hasNewerEvents =
          isStatus(error, CONFLICT) &&
          error.reason === 'events-pending' &&
          attempt < MAX_REVOCATION_ATTEMPTS;
        if (!hasNewerEvents || !(await downloadEvents(server))) throw error;
      }
    }
  }

  const sendRevocations = (server: ServerClient) =>
    sendEach(
      () => listPendingRevocations(db),
      'revocation-rejected',
      async ({ id, uid }) => {
        await revokeAfterDownloading(server, uid);
        markRevocationSent(db, id, nowIso());
        serverClients = serverClients.filter(({ clientId }) => clientId !== uid);
      },
    );

  const sendInvitations = (server: ServerClient) =>
    sendEach(
      () => listPendingInvitations(db, nowIso()),
      'invitation-rejected',
      async ({ id, uid, client_uid, code_hash, expires_at }) => {
        notePossibleAccess(db, client_uid);
        try {
          await whileOpen(
            server.invite(client_uid, { id: uid, codeHash: code_hash, expiresAt: expires_at }),
          );
          markInvitationSent(db, id, nowIso());
        } catch (error) {
          acceptRemoteRevocation(client_uid, error);
        }
      },
    );

  async function publish(server: ServerClient, row: PublishedRow): Promise<void> {
    const published = versionedSnapshotOf(row);
    if (published === null) return;
    notePossibleAccess(db, row.uid);
    try {
      await whileOpen(server.publish(row.uid, published));
      markSnapshotSent(db, row.uid, row.revision);
    } catch (error) {
      acceptRemoteRevocation(row.uid, error);
    }
  }

  async function publishOverNewerRevision(
    server: ServerClient,
    row: PublishedRow,
    error: unknown,
  ): Promise<void> {
    const currentRevision = isStatus(error, CONFLICT) ? currentRevisionOf(error) : null;
    const isUsable =
      currentRevision !== null &&
      currentRevision >= row.revision &&
      isPlausibleRevision(currentRevision, row.revision);
    if (!isUsable) throw error;
    raiseRevision(db, row.uid, currentRevision + 1);
    const raised = listPendingSnapshots(db).find(({ uid }) => uid === row.uid);
    if (raised) await publish(server, raised);
  }

  const sendSnapshots = (server: ServerClient) =>
    sendEach(
      () => listPendingSnapshots(db).map((row) => ({ ...row, id: row.contact_id })),
      'snapshot-rejected',
      async (row) => {
        try {
          await publish(server, row);
        } catch (error) {
          await publishOverNewerRevision(server, row, error);
        }
      },
    );

  async function reconcile(server: ServerClient): Promise<void> {
    const status = await whileOpen(server.fetchStatus());
    acknowledgedThrough = status.acknowledgedThrough;
    serverClients = status.clients;
    for (const problem of reconcileWithServer(context, status)) {
      logError('platform:sync', problem);
      notifyRejection(problem === 'coach-name-empty' ? MESSAGES.coachName : MESSAGES.rejected);
    }
  }

  function refreshBillingIfChanged(): void {
    if (changesAtRefresh === countChanges(context)) return;
    refreshAllPublishedBilling(context);
    changesAtRefresh = countChanges(context);
  }

  function recordLastSync(): void {
    const isIdle = changesAtRefresh === countChanges(context);
    saveLastSync(db, nowIso());
    if (isIdle) changesAtRefresh = countChanges(context);
  }

  async function exchange(server: ServerClient): Promise<void> {
    await reconcile(server);
    if (await downloadEvents(server)) await sendRevocations(server);
    await sendInvitations(server);
    await sendSnapshots(server);
  }

  async function synchronize(): Promise<SyncReport> {
    const { serverUrl } = context;
    if (serverUrl === null) return rejected(MESSAGES.serverUrl);
    const blocked = findBlockedServerChange(context);
    if (blocked !== null && !isServerChangeAllowed) return rejected(serverChangeMessage(blocked));
    refreshBillingIfChanged();
    const { server_url, server_token } = readSettings(db);
    const isEnrolled = server_url === serverUrl && server_token !== null;
    const server = isEnrolled ? connect(server_token, serverUrl) : await reconnect(serverUrl);
    try {
      await exchange(server);
    } catch (error) {
      if (!(error instanceof ServerUnauthorizedError)) throw error;
      await exchange(await reconnect(serverUrl));
    }
    if (hasRejections) return rejected(notice ?? MESSAGES.rejected);
    recordLastSync();
    return { outcome: 'synced', message: notice };
  }

  function reportOf(error: unknown): SyncReport {
    if (error instanceof SyncFailure) return error.report;
    if (error instanceof ServerUnavailableError) {
      return { outcome: 'offline', message: MESSAGES.offline };
    }
    if (error instanceof ServerUnauthorizedError) return rejected(MESSAGES.enrollment);
    if (error instanceof ServerFailureError) return rejected(MESSAGES.serverFailure);
    if (error instanceof ServerRejectionError) {
      logError('platform:sync', 'status-rejected', error);
      return rejected(MESSAGES.rejected);
    }
    logError('platform:sync', 'sync-failed', error);
    return rejected(MESSAGES.local);
  }

  async function attempt(): Promise<void> {
    notice = null;
    hasRejections = false;
    let result: SyncReport;
    try {
      result = await synchronize();
    } catch (error) {
      if (isStopped()) return;
      result = reportOf(error);
    }
    report = result;
    failures = report.outcome === 'synced' ? 0 : failures + 1;
    notifyFinished();
  }

  function notifyFinished(): void {
    try {
      onFinished?.();
    } catch (error) {
      logError('platform:sync', 'status-notice-failed', error);
    }
  }

  async function run(): Promise<void> {
    do {
      isRequestedAgain = false;
      await attempt();
    } while (isRequestedAgain && report.outcome === 'synced' && !isStopped());
  }

  function cancelNextRun(): void {
    if (nextRun !== null) timers.clear(nextRun);
    nextRun = null;
  }

  function schedule(ms: number): void {
    if (isStopped()) return;
    cancelNextRun();
    nextRun = timers.set(() => {
      nextRun = null;
      void sync();
    }, ms);
  }

  const waitBeforeNextRun = (): number =>
    failures === 0
      ? SYNC_INTERVAL_MS
      : Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), LONGEST_RETRY_MS);

  function sync(): Promise<void> {
    if (isStopped()) return Promise.resolve();
    if (running) {
      isRequestedAgain = true;
      return running;
    }
    cancelNextRun();
    running = run().finally(() => {
      running = null;
      schedule(waitBeforeNextRun());
    });
    return running;
  }

  return {
    sync,
    start: () => schedule(0),
    request: () => {
      if (running) isRequestedAgain = true;
      else schedule(0);
    },
    report: () => report,
    serverClients: () => serverClients,
    allowServerChange: () => {
      isServerChangeAllowed = true;
    },
    stop: () => {
      stopping.abort();
      cancelNextRun();
    },
  };
}
