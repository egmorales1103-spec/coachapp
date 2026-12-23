import type { SyncOutcome } from '../../shared/platform/coach-ipc';
import type { VersionedSnapshot } from '../../shared/platform/snapshot';
import { logError } from '../error-log/error-log';
import {
  listPendingInvitations,
  listPendingRevocations,
  listPendingSnapshots,
  markInvitationSent,
  markRevocationSent,
  markSnapshotSent,
  type PublishedRow,
  raiseRevision,
  revokeAccess,
} from './access-repository';
import type { PlatformContext } from './context';
import { saveEventsPage } from './download';
import { readPublishedSnapshot, refreshAllPublishedBilling } from './publication';
import {
  createServerClient,
  currentRevisionOf,
  type ServerClient,
  ServerRejectionError,
  ServerUnauthorizedError,
  ServerUnavailableError,
  type Timers,
} from './server-client';
import { readSettings, saveEnrollment, saveEventsCursor, saveLastSync } from './settings';

export const SYNC_INTERVAL_MS = 30_000;
export const FIRST_RETRY_MS = 5_000;
export const LONGEST_RETRY_MS = 300_000;
const MAX_PAGES_PER_SYNC = 1_000;
const CONFLICT = 409;
const GONE = 410;
const NOT_FOUND = 404;

const MESSAGES = {
  offline:
    'No hay conexión con el servidor de clientes. Tus cambios quedaron guardados y se envían solos cuando vuelva.',
  rejected:
    'El servidor de clientes no aceptó una parte de los cambios. Se vuelve a intentar solo; si sigue pasando, avisá al soporte.',
  clock:
    'El servidor no aceptó una invitación por la fecha. Revisá la fecha y la hora de esta computadora.',
  enrollment:
    'El servidor de clientes no reconoce esta computadora. Revisá la clave de inscripción o avisá al soporte.',
  enrollmentKeyMissing:
    'Falta la clave de inscripción para conectar con el servidor de clientes. Avisá al soporte.',
  serverUrl: 'La dirección del servidor de clientes no es válida. Avisá al soporte.',
  local:
    'No se pudieron guardar los datos que envió el servidor. Revisá que haya espacio en el disco.',
  revokedElsewhere:
    'Una persona ya no tenía acceso y no se volvió a publicar su información. Invitala de nuevo si querés que entre.',
} as const;

export interface SyncReport {
  outcome: SyncOutcome;
  message: string | null;
}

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
  let acknowledgedThrough: number | null = null;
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

  async function enroll(serverUrl: string): Promise<ServerClient> {
    if (!enrollmentKey) throw new SyncFailure(rejected(MESSAGES.enrollmentKeyMissing));
    try {
      const token = await whileOpen(connect(null, serverUrl).enroll({ enrollmentKey }));
      saveEnrollment(db, serverUrl, token);
      acknowledgedThrough = null;
      return connect(token, serverUrl);
    } catch (error) {
      if (!(error instanceof ServerRejectionError)) throw error;
      logError('platform:sync', 'enrollment-rejected', error);
      throw new SyncFailure(rejected(MESSAGES.enrollment));
    }
  }

  function noteRejection(problem: string, error: unknown): void {
    if (!(error instanceof ServerRejectionError)) throw error;
    logError('platform:sync', problem, error);
    notice = error.reason === 'expiry-too-late' ? MESSAGES.clock : MESSAGES.rejected;
    hasRejections = true;
  }

  async function acknowledge(server: ServerClient, cursor: number): Promise<void> {
    if (cursor === 0 || acknowledgedThrough === cursor) return;
    try {
      await whileOpen(server.acknowledge({ through: cursor }));
      acknowledgedThrough = cursor;
    } catch (error) {
      if (isStatus(error, CONFLICT)) saveEventsCursor(db, 0);
      noteRejection('acknowledge-rejected', error);
    }
  }

  async function downloadEvents(server: ServerClient): Promise<void> {
    for (let page = 0; page < MAX_PAGES_PER_SYNC; page += 1) {
      const after = readSettings(db).events_cursor;
      let received: Awaited<ReturnType<ServerClient['fetchEvents']>>;
      try {
        received = await whileOpen(server.fetchEvents(after));
      } catch (error) {
        noteRejection('events-rejected', error);
        return;
      }
      const cursor = received.events.length > 0 ? saveEventsPage(context, received.events) : after;
      await acknowledge(server, cursor);
      if (!received.hasMore || cursor === after) return;
    }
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
    if (!isStatus(error, GONE)) throw error;
    const at = nowIso();
    db.transaction(() => revokeAccess(db, { uid: clientUid, at, uploadedAt: at })).immediate();
    notice ??= MESSAGES.revokedElsewhere;
  }

  const sendRevocations = (server: ServerClient) =>
    sendEach(
      () => listPendingRevocations(db),
      'revocation-rejected',
      async ({ id, uid }) => {
        try {
          await whileOpen(server.revoke(uid));
        } catch (error) {
          if (!isStatus(error, NOT_FOUND) && !isStatus(error, GONE)) throw error;
        }
        markRevocationSent(db, id, nowIso());
      },
    );

  const sendInvitations = (server: ServerClient) =>
    sendEach(
      () => listPendingInvitations(db, nowIso()),
      'invitation-rejected',
      async ({ id, uid, client_uid, code_hash, expires_at }) => {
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
    if (currentRevision === null) throw error;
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

  async function exchange(server: ServerClient): Promise<void> {
    await downloadEvents(server);
    await sendRevocations(server);
    await sendInvitations(server);
    await sendSnapshots(server);
  }

  async function synchronize(): Promise<SyncReport> {
    const { serverUrl } = context;
    if (serverUrl === null) return rejected(MESSAGES.serverUrl);
    refreshAllPublishedBilling(context);
    const { server_url, server_token } = readSettings(db);
    const isEnrolled = server_url === serverUrl && server_token !== null;
    const server = isEnrolled ? connect(server_token, serverUrl) : await enroll(serverUrl);
    try {
      await exchange(server);
    } catch (error) {
      if (!(error instanceof ServerUnauthorizedError)) throw error;
      await exchange(await enroll(serverUrl));
    }
    if (hasRejections) return rejected(notice ?? MESSAGES.rejected);
    saveLastSync(db, nowIso());
    return { outcome: 'synced', message: notice };
  }

  function reportOf(error: unknown): SyncReport {
    if (error instanceof SyncFailure) return error.report;
    if (error instanceof ServerUnavailableError) {
      return { outcome: 'offline', message: MESSAGES.offline };
    }
    if (error instanceof ServerUnauthorizedError) return rejected(MESSAGES.enrollment);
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
    stop: () => {
      stopping.abort();
      cancelNextRun();
    },
  };
}
