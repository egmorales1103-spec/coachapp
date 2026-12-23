import { IPC } from '../../shared/ipc';
import { readOwnField } from '../../shared/own-field';
import type { Invitation, PLATFORM_IPC, PlatformStatus } from '../../shared/platform/coach-ipc';
import type { ClientAccessSignal } from '../../shared/platform/feature';
import { readText, toResult } from '../../shared/platform/input';
import { PROGRAM_LIMITS } from '../../shared/platform/programs';
import { ok, type Result } from '../../shared/result';
import type { AppDatabase } from '../db/open';
import { inviteClientHandler, revokeClientHandler, setBillingSharedHandler } from './access';
import { countPendingUploads, findLatestInvitation } from './access-repository';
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
import type { Timers } from './server-client';
import { readSettings, saveCoachName } from './settings';
import { createSynchronizer, type Synchronizer, type SyncReport } from './synchronizer';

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

const NOTHING_SYNCED: SyncReport = { outcome: 'never', message: null };

function readStatus(context: PlatformContext, report: SyncReport): Result<PlatformStatus> {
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
  });
}

export const renameCoachHandler = (
  context: PlatformContext,
  input: unknown,
  report: SyncReport = NOTHING_SYNCED,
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
    return readStatus(context, report);
  });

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

  const currentReport = () => synchronizer?.report() ?? NOTHING_SYNCED;

  const getStatus = (): Result<PlatformStatus> =>
    loading('platform:status', context, () => readStatus(context, currentReport()));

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
      [IPC.platformRename, (input) => renameCoachHandler(context, input, currentReport())],
      [IPC.platformActivity, () => getPlatformActivityHandler(context)],
      [IPC.platformClient, (input) => getClientSpaceHandler(context, input)],
      [IPC.platformInvite, invite],
      [IPC.platformRevoke, thenSync(revokeClientHandler)],
      [IPC.platformPublish, thenSync(publishClientHandler)],
      [IPC.platformShareBilling, thenSync(setBillingSharedHandler)],
      [IPC.platformResolveRequest, (input) => resolvePlanRequestHandler(context, input)],
    ]),
    start: () => synchronizer?.start(),
    requestSync: () => synchronizer?.request(),
    stop: () => synchronizer?.stop(),
  };
}
