import { IPC } from '../../shared/ipc';
import { readOwnField } from '../../shared/own-field';
import type { CoachStatusClient } from '../../shared/platform/api';
import type { Invitation, PLATFORM_IPC, PlatformStatus } from '../../shared/platform/coach-ipc';
import type { ClientAccessSignal } from '../../shared/platform/feature';
import { readText, readUuid, toResult } from '../../shared/platform/input';
import { PROGRAM_LIMITS } from '../../shared/platform/programs';
import { fail, ok, type Result } from '../../shared/result';
import type { AppDatabase } from '../db/open';
import { inviteClientHandler, revokeClientHandler, setBillingSharedHandler } from './access';
import {
  countPendingUploads,
  dismissUnconfirmedRemovals,
  findLatestInvitation,
  insertUnknownRevocation,
  listDeletionRequests,
  listUnconfirmedRemovals,
} from './access-repository';
import {
  accessDisabled,
  createPlatformContext,
  ENROLLMENT_KEY_VARIABLE,
  loading,
  type PlatformContext,
  saving,
} from './context';
import {
  archiveProgramHandler,
  assignProgramHandler,
  createProgramHandler,
  listProgramsHandler,
  saveProgramAsTemplateHandler,
  updateProgramHandler,
} from './programs';
import { publishClientHandler } from './publication';
import {
  getClientSpaceHandler,
  getPlatformActivityHandler,
  resolvePlanRequestHandler,
} from './queries';
import { listUnknownAccesses } from './reconciliation';
import type { Timers } from './server-client';
import { readSettings, saveCoachName } from './settings';
import {
  createSynchronizer,
  findBlockedServerChange,
  type Synchronizer,
  type SyncReport,
} from './synchronizer';

export const INVITATION_WAIT_MS = 4_000;

export const PUBLISHED_DATA_CHANNELS: ReadonlySet<string> = new Set([
  IPC.plansCreate,
  IPC.plansUpdate,
  IPC.plansDeactivate,
  IPC.plansReactivate,
  IPC.membershipsConvert,
  IPC.membershipsClose,
  IPC.membershipsUpdateDay,
  IPC.contactsBecomeFormerClient,
  IPC.chargesPay,
  IPC.chargesVoidPayment,
  IPC.chargesVoid,
  IPC.chargesUndoVoid,
]);

type PlatformChannel = (typeof PLATFORM_IPC)[keyof typeof PLATFORM_IPC];
type Answer = (input: unknown) => Result<unknown> | Promise<Result<unknown>>;

export interface PlatformOptions {
  db: AppDatabase;
  signal: ClientAccessSignal;
  onStatus?: (status: Result<PlatformStatus>) => void;
  fetch?: typeof fetch;
  timers?: Timers;
  now?: () => Date;
}

export interface Platform {
  channels: ReadonlyMap<PlatformChannel, Answer>;
  start: () => void;
  requestSync: () => void;
  stop: () => void;
}

const systemTimers: Timers = {
  set: (action, ms) => setTimeout(action, ms),
  clear: (timer) => clearTimeout(timer as NodeJS.Timeout),
};

interface Connection {
  report: SyncReport;
  serverClients: readonly CoachStatusClient[];
}

const NOT_CONNECTED: Connection = {
  report: { outcome: 'never', message: null },
  serverClients: [],
};

function readStatus(
  context: PlatformContext,
  { report, serverClients }: Connection,
): Result<PlatformStatus> {
  const settings = readSettings(context.db);
  return ok({
    isEnabled: context.isEnabled,
    serverUrl: context.serverUrl,
    coachName: settings.coach_name,
    pendingUploads: context.isEnabled
      ? countPendingUploads(context.db, context.now().toISOString())
      : 0,
    lastSyncedAt: settings.last_synced_at,
    outcome: report.outcome,
    message: report.message,
    unknownAccesses: listUnknownAccesses(context, serverClients),
    deletionRequests: context.isEnabled ? listDeletionRequests(context.db) : [],
    unconfirmedRemovals: context.isEnabled ? listUnconfirmedRemovals(context.db) : [],
    blockedServerChange: findBlockedServerChange(context),
  });
}

export const renameCoachHandler = (
  context: PlatformContext,
  input: unknown,
  connection: Connection = NOT_CONNECTED,
): Result<PlatformStatus> =>
  saving('platform:rename', context, () => {
    const name = toResult(() =>
      readText(readOwnField(input, 'name'), {
        label: 'Tu nombre',
        max: PROGRAM_LIMITS.name,
        required: true,
      }),
    );
    if (!name.ok) return name;
    saveCoachName(context.db, name.value);
    return readStatus(context, connection);
  });

function removeUnknownAccess(
  context: PlatformContext,
  input: unknown,
  connection: Connection,
): Result<PlatformStatus> {
  if (!context.isEnabled) return accessDisabled();
  return saving('platform:removeUnknownAccess', context, () => {
    const uid = toResult(() => readUuid(readOwnField(input, 'uid'), 'Acceso'));
    if (!uid.ok) return uid;
    const unknown = listUnknownAccesses(context, connection.serverClients);
    if (!unknown.some((access) => access.uid === uid.value)) {
      return fail(
        'unknown-access-not-found',
        'Ese acceso ya no está pendiente de revisar. Sincronizá y volvé a mirar la lista.',
      );
    }
    insertUnknownRevocation(context.db, uid.value, context.now().toISOString());
    return readStatus(context, connection);
  });
}

function dismissRemoval(
  context: PlatformContext,
  input: unknown,
  connection: Connection,
): Result<PlatformStatus> {
  if (!context.isEnabled) return accessDisabled();
  return saving('platform:dismissRemoval', context, () => {
    const uid = toResult(() => readUuid(readOwnField(input, 'uid'), 'Acceso'));
    if (!uid.ok) return uid;
    if (!dismissUnconfirmedRemovals(context.db, uid.value, context.now().toISOString())) {
      return fail('removal-not-found', 'Ese retiro ya no está sin confirmar.');
    }
    return readStatus(context, connection);
  });
}

export function createPlatform({
  db,
  signal,
  onStatus,
  fetch: send = fetch,
  timers = systemTimers,
  now,
}: PlatformOptions): Platform {
  const context = createPlatformContext(db, signal, now && { now });
  const synchronizer: Synchronizer | null = context.isEnabled
    ? createSynchronizer({
        context,
        enrollmentKey: signal.env[ENROLLMENT_KEY_VARIABLE],
        fetch: send,
        timers,
        onFinished: () => onStatus?.(getStatus()),
      })
    : null;

  const connection = (): Connection =>
    synchronizer === null
      ? NOT_CONNECTED
      : { report: synchronizer.report(), serverClients: synchronizer.serverClients() };

  const getStatus = (): Result<PlatformStatus> =>
    loading('platform:status', context, () => readStatus(context, connection()));

  const thenSync =
    <T>(change: (context: PlatformContext, input: unknown) => Result<T>) =>
    (input: unknown): Result<T> => {
      const result = change(context, input);
      if (result.ok) synchronizer?.request();
      return result;
    };

  function waitForSync(sync: Promise<void>): Promise<void> {
    return new Promise((resolve) => {
      const timer = timers.set(resolve, INVITATION_WAIT_MS);
      void sync.then(() => {
        timers.clear(timer);
        resolve();
      });
    });
  }

  async function invite(input: unknown): Promise<Result<Invitation>> {
    const invitation = inviteClientHandler(context, input);
    if (!invitation.ok || synchronizer === null) return invitation;
    await waitForSync(synchronizer.sync());
    return loading('platform:invite', context, () => {
      const contactId = readOwnField(input, 'contactId') as number;
      const saved = findLatestInvitation(db, contactId);
      return ok({ ...invitation.value, isUploaded: (saved?.uploaded_at ?? null) !== null });
    });
  }

  async function syncNow(): Promise<Result<PlatformStatus>> {
    if (synchronizer === null) return accessDisabled();
    await synchronizer.sync();
    return getStatus();
  }

  async function changeServer(input: unknown): Promise<Result<PlatformStatus>> {
    if (synchronizer === null) return accessDisabled();
    if (readOwnField(input, 'abandonsPendingRemovals') !== true) {
      return fail(
        'server-change-unconfirmed',
        'Confirmá que querés usar la conexión nueva sin retirar los accesos de la anterior.',
      );
    }
    const isBlocked = loading('platform:changeServer', context, () =>
      ok(findBlockedServerChange(context) !== null),
    );
    if (!isBlocked.ok) return isBlocked;
    if (!isBlocked.value) {
      return fail('server-change-not-needed', 'No hay un cambio de conexión por confirmar.');
    }
    synchronizer.allowServerChange();
    return syncNow();
  }

  return {
    channels: new Map<PlatformChannel, Answer>([
      [IPC.programsList, (input) => listProgramsHandler(context, input)],
      [IPC.programsCreate, (input) => createProgramHandler(context, input)],
      [IPC.programsUpdate, (input) => updateProgramHandler(context, input)],
      [IPC.programsArchive, (input) => archiveProgramHandler(context, input)],
      [IPC.programsAssign, (input) => assignProgramHandler(context, input)],
      [IPC.programsSaveAsTemplate, (input) => saveProgramAsTemplateHandler(context, input)],
      [IPC.platformStatus, getStatus],
      [IPC.platformSync, syncNow],
      [
        IPC.platformRename,
        thenSync((_context, input) => renameCoachHandler(context, input, connection())),
      ],
      [IPC.platformActivity, () => getPlatformActivityHandler(context)],
      [IPC.platformClient, (input) => getClientSpaceHandler(context, input)],
      [IPC.platformInvite, invite],
      [IPC.platformRevoke, thenSync(revokeClientHandler)],
      [IPC.platformPublish, thenSync(publishClientHandler)],
      [IPC.platformShareBilling, thenSync(setBillingSharedHandler)],
      [IPC.platformResolveRequest, (input) => resolvePlanRequestHandler(context, input)],
      [
        IPC.platformRemoveUnknownAccess,
        thenSync((_context, input) => removeUnknownAccess(context, input, connection())),
      ],
      [IPC.platformDismissRemoval, (input) => dismissRemoval(context, input, connection())],
      [IPC.platformChangeServer, changeServer],
    ]),
    start: () => synchronizer?.start(),
    requestSync: () => synchronizer?.request(),
    stop: () => synchronizer?.stop(),
  };
}
