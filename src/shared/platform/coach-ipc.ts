import type { Result } from '../result';
import type { LoggedSet } from './client-events';
import type { ProgramContent, ProgramKind } from './programs';

export type Program = ProgramContent & {
  id: number;
  uid: string;
  name: string;
  contactId: number | null;
  updatedAt: string;
};

export type AccessStatus = 'not-invited' | 'invited' | 'active' | 'revoked';
export type SyncOutcome = 'never' | 'synced' | 'offline' | 'rejected';

export interface UnknownAccess {
  uid: string;
  name: string | null;
  joinedAt: string | null;
}

export interface DeletionRequest {
  contactId: number;
  contactName: string;
  requestedAt: string;
  isBeingRemoved: boolean;
  unconfirmedRemovalAt: string | null;
}

export interface UnconfirmedRemoval {
  uid: string;
  contactId: number | null;
  contactName: string | null;
  revokedAt: string;
  serverUrl: string;
  canBeSent: boolean;
}

export interface BlockedServerChange {
  previousUrl: string;
  pendingRemovals: number;
  currentAccesses: number;
}

export const COACH_NAME_MISSING_MESSAGE =
  'Falta tu nombre de coach y no se pudo actualizar lo que ve una persona. Escribí tu nombre en Actividad y se envía solo.';

export interface PlatformStatus {
  isEnabled: boolean;
  serverUrl: string | null;
  coachName: string;
  pendingUploads: number;
  lastSyncedAt: string | null;
  outcome: SyncOutcome;
  message: string | null;
  unknownAccesses: UnknownAccess[];
  deletionRequests: DeletionRequest[];
  unconfirmedRemovals: UnconfirmedRemoval[];
  blockedServerChange: BlockedServerChange | null;
}

export interface Invitation {
  code: string;
  link: string;
  expiresAt: string;
  isUploaded: boolean;
}

export interface WorkoutResult {
  uid: string;
  contactId: number;
  contactName: string;
  routineName: string;
  dayName: string;
  performedOn: string;
  startedAt: string;
  finishedAt: string;
  plannedSets: number;
  sets: LoggedSet[];
}

export interface MealCompliance {
  date: string;
  done: number;
  planned: number;
}

export interface PlanRequest {
  uid: string;
  contactId: number;
  contactName: string;
  planName: string;
  requestedAt: string;
  resolvedAt: string | null;
}

export interface ClientSpaceStatus {
  contactId: number;
  access: AccessStatus;
  hasPendingRevocation: boolean;
  unconfirmedRemovalAt: string | null;
  unconfirmedRemovalDismissedAt: string | null;
  wasInvited: boolean;
  invitationExpiresAt: string | null;
  isInvitationUploaded: boolean;
  sharesBilling: boolean;
  publishedAt: string | null;
  isUploaded: boolean;
  hasUnpublishedChanges: boolean;
  asksDeletion: boolean;
  deletionRequestedAt: string | null;
  routines: Program[];
  diet: Program | null;
  workouts: WorkoutResult[];
  meals: MealCompliance[];
  planRequests: PlanRequest[];
}

export interface PlatformActivity {
  workouts: WorkoutResult[];
  planRequests: PlanRequest[];
}

export const PLATFORM_IPC = {
  programsList: 'programs:list',
  programsCreate: 'programs:create',
  programsUpdate: 'programs:update',
  programsArchive: 'programs:archive',
  programsAssign: 'programs:assign',
  programsSaveAsTemplate: 'programs:saveAsTemplate',
  platformStatus: 'platform:status',
  platformSync: 'platform:sync',
  platformRename: 'platform:rename',
  platformActivity: 'platform:activity',
  platformClient: 'platform:client',
  platformInvite: 'platform:invite',
  platformRevoke: 'platform:revoke',
  platformPublish: 'platform:publish',
  platformShareBilling: 'platform:shareBilling',
  platformResolveRequest: 'platform:resolveRequest',
  platformRemoveUnknownAccess: 'platform:removeUnknownAccess',
  platformDismissRemoval: 'platform:dismissRemoval',
  platformChangeServer: 'platform:changeServer',
} as const;

export const PLATFORM_EVENTS = { statusChanged: 'platform:statusChanged' } as const;

export interface PlatformApi {
  listPrograms(input: { kind: ProgramKind }): Promise<Result<Program[]>>;
  createProgram(input: unknown): Promise<Result<Program>>;
  updateProgram(input: unknown): Promise<Result<Program>>;
  archiveProgram(input: { id: number }): Promise<Result<null>>;
  assignProgram(input: { id: number; contactId: number }): Promise<Result<Program>>;
  saveProgramAsTemplate(input: { id: number; name: string }): Promise<Result<Program>>;
  getPlatformStatus(): Promise<Result<PlatformStatus>>;
  syncPlatform(): Promise<Result<PlatformStatus>>;
  renameCoach(input: { name: string }): Promise<Result<PlatformStatus>>;
  getPlatformActivity(): Promise<Result<PlatformActivity>>;
  getClientSpace(input: { contactId: number }): Promise<Result<ClientSpaceStatus>>;
  inviteClient(input: { contactId: number }): Promise<Result<Invitation>>;
  revokeClient(input: { contactId: number }): Promise<Result<ClientSpaceStatus>>;
  publishClient(input: { contactId: number }): Promise<Result<ClientSpaceStatus>>;
  setBillingShared(input: {
    contactId: number;
    isShared: boolean;
  }): Promise<Result<ClientSpaceStatus>>;
  resolvePlanRequest(input: {
    uid: string;
    contactId?: number;
  }): Promise<Result<ClientSpaceStatus>>;
  removeUnknownAccess(input: { uid: string }): Promise<Result<PlatformStatus>>;
  dismissRemoval(input: { uid: string }): Promise<Result<PlatformStatus>>;
  changeServer(input: { abandonsPendingRemovals: true }): Promise<Result<PlatformStatus>>;
  onPlatformStatus(listener: (status: Result<PlatformStatus>) => void): () => void;
}
