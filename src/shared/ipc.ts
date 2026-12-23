import type { BackupStatus } from './backup';
import type { ChargeGenerationSummary } from './charge-generation';
import type { ChargeList } from './charge-list';
import type { Contact } from './contact';
import type { Dashboard } from './dashboard';
import type { ContactFollowUps, PendingFollowUps } from './follow-up';
import type {
  ClosingPreview,
  ContactCharge,
  ContactMemberships,
  Conversion,
  ConversionPreview,
  DayChange,
  DayChangePreview,
  MembershipClosing,
} from './membership';
import type { Plan } from './plan';
import { PLATFORM_EVENTS, PLATFORM_IPC, type PlatformApi } from './platform/coach-ipc';
import type { RestoreCandidateView, RestoreStarted } from './restore';
import type { Result } from './result';
import type { SecurityState } from './security';

export interface SystemStatus {
  sqliteVersion: string;
  isDevelopment: boolean;
}

export const IPC = {
  securityGetState: 'security:getState',
  securityStartCreation: 'security:startCreation',
  securityCreate: 'security:create',
  securityUnlock: 'security:unlock',
  securityStartRecovery: 'security:startRecovery',
  securityCompleteRecovery: 'security:completeRecovery',
  securityChooseKeyFile: 'security:chooseKeyFile',
  systemStatus: 'system:status',
  windowLeave: 'window:leave',
  contactsCreate: 'contacts:create',
  contactsList: 'contacts:list',
  contactsUpdate: 'contacts:update',
  contactsGet: 'contacts:get',
  contactsChangeStage: 'contacts:changeStage',
  followUpsSetNext: 'followUps:setNext',
  followUpsComplete: 'followUps:complete',
  followUpsListForContact: 'followUps:listForContact',
  followUpsListPending: 'followUps:listPending',
  plansCreate: 'plans:create',
  plansUpdate: 'plans:update',
  plansList: 'plans:list',
  plansDeactivate: 'plans:deactivate',
  plansReactivate: 'plans:reactivate',
  membershipsPreviewConversion: 'memberships:previewConversion',
  membershipsConvert: 'memberships:convert',
  membershipsListForContact: 'memberships:listForContact',
  chargesPay: 'charges:pay',
  chargesVoidPayment: 'charges:voidPayment',
  chargesVoid: 'charges:void',
  chargesUndoVoid: 'charges:undoVoid',
  chargesGetGenerationReport: 'charges:getGenerationReport',
  membershipsPreviewClose: 'memberships:previewClose',
  membershipsClose: 'memberships:close',
  contactsBecomeFormerClient: 'contacts:becomeFormerClient',
  chargesList: 'charges:list',
  membershipsPreviewDayChange: 'memberships:previewDayChange',
  membershipsUpdateDay: 'memberships:updateDay',
  remindersOpen: 'reminders:open',
  dashboardGet: 'dashboard:get',
  backupGetStatus: 'backup:getStatus',
  backupChooseFolder: 'backup:chooseFolder',
  backupRunNow: 'backup:runNow',
  restoreListCopies: 'restore:listCopies',
  restoreChooseFile: 'restore:chooseFile',
  restoreRun: 'restore:run',
  restoreUnlockCopy: 'restore:unlockCopy',
  ...PLATFORM_IPC,
} as const;

export const IPC_EVENTS = {
  chargesGenerationReport: 'charges:generationReport',
  platformStatusChanged: PLATFORM_EVENTS.statusChanged,
} as const;

export type GenerationReportResult = Result<ChargeGenerationSummary | null>;

export interface ContactDraft {
  name: unknown;
  phone?: unknown;
  origin?: unknown;
  confirmDuplicate?: unknown;
}

export interface FollowUpDraft {
  dueOn?: unknown;
  note: unknown;
}

export interface PlanDraft {
  name: unknown;
  amountCents: unknown;
  currency: unknown;
}

export interface ConversionDraft {
  contactId: unknown;
  planId: unknown;
  startOn: unknown;
}

export interface PaymentDraft {
  chargeId: unknown;
  paidOn: unknown;
}

export interface VoidDraft {
  chargeId: unknown;
  reason: unknown;
}

export interface ClosingDraft {
  membershipId: unknown;
  closedOn: unknown;
}

export interface DayChangeDraft {
  membershipId: unknown;
  dayOfMonth: unknown;
}

export interface CloseDraft extends ClosingDraft {
  voidChargeIds: unknown;
  voidReason?: unknown;
  becomeFormerClient: unknown;
  expectedPosteriorChargeIds: unknown;
}

export interface NewSecretsDraft {
  password: unknown;
  passwordRepeat: unknown;
  recoveryCodeConfirmation: unknown;
}

export interface AppApi extends PlatformApi {
  getSecurityState(): Promise<Result<SecurityState>>;
  startPasswordCreation(): Promise<Result<{ recoveryCode: string }>>;
  createPassword(input: NewSecretsDraft): Promise<Result<{ unlocked: true }>>;
  unlock(input: { password: unknown }): Promise<Result<{ unlocked: true }>>;
  startRecovery(input: { recoveryCode: unknown }): Promise<Result<{ newRecoveryCode: string }>>;
  completeRecovery(input: NewSecretsDraft): Promise<Result<{ unlocked: true }>>;
  chooseKeyFile(): Promise<Result<{ chosen: true }>>;
  getSystemStatus(): Promise<SystemStatus>;
  leaveWindow(): Promise<void>;
  createContact(input: ContactDraft): Promise<Result<Contact>>;
  updateContact(input: ContactDraft & { id: unknown }): Promise<Result<Contact>>;
  getContact(input: { id: unknown }): Promise<Result<Contact>>;
  listContacts(): Promise<Result<Contact[]>>;
  changeContactStage(input: { id: unknown; stage: unknown }): Promise<Result<Contact>>;
  setNextFollowUp(input: FollowUpDraft & { contactId: unknown }): Promise<Result<ContactFollowUps>>;
  completeFollowUp(input: {
    contactId: unknown;
    next?: FollowUpDraft;
  }): Promise<Result<ContactFollowUps>>;
  listFollowUpsForContact(input: { contactId: unknown }): Promise<Result<ContactFollowUps>>;
  listPendingFollowUps(): Promise<Result<PendingFollowUps>>;
  createPlan(input: PlanDraft): Promise<Result<Plan>>;
  updatePlan(input: PlanDraft & { id: unknown }): Promise<Result<Plan>>;
  listPlans(): Promise<Result<Plan[]>>;
  deactivatePlan(input: { id: unknown }): Promise<Result<Plan>>;
  reactivatePlan(input: { id: unknown }): Promise<Result<Plan>>;
  previewConversion(input: ConversionDraft): Promise<Result<ConversionPreview>>;
  convertToClient(
    input: ConversionDraft & { expectedChargeCount: unknown },
  ): Promise<Result<Conversion>>;
  listMembershipsForContact(input: { contactId: unknown }): Promise<Result<ContactMemberships>>;
  payCharge(input: PaymentDraft): Promise<Result<ContactCharge>>;
  voidPayment(input: VoidDraft): Promise<Result<ContactCharge>>;
  voidCharge(input: VoidDraft): Promise<Result<ContactCharge>>;
  undoChargeVoid(input: VoidDraft): Promise<Result<ContactCharge>>;
  getGenerationReport(): Promise<GenerationReportResult>;
  onGenerationReport(listener: (report: GenerationReportResult) => void): () => void;
  previewClose(input: ClosingDraft): Promise<Result<ClosingPreview>>;
  closeMembership(input: CloseDraft): Promise<Result<MembershipClosing>>;
  becomeFormerClient(input: { contactId: unknown }): Promise<Result<Contact>>;
  listCharges(input: { filter: unknown }): Promise<Result<ChargeList>>;
  previewDayChange(input: DayChangeDraft): Promise<Result<DayChangePreview>>;
  updateMembershipDay(
    input: DayChangeDraft & { expectedChargeCount: unknown },
  ): Promise<Result<DayChange>>;
  openReminder(input: { chargeId: unknown }): Promise<Result<null>>;
  getDashboard(): Promise<Result<Dashboard>>;
  getBackupStatus(): Promise<Result<BackupStatus>>;
  chooseBackupFolder(): Promise<Result<BackupStatus>>;
  runBackupNow(): Promise<Result<BackupStatus>>;
  listRestoreCopies(): Promise<Result<RestoreCandidateView[]>>;
  chooseRestoreFile(): Promise<Result<RestoreCandidateView>>;
  restoreCopy(input: { id: unknown }): Promise<Result<RestoreStarted>>;
  unlockRestoreCopy(input: { id: unknown; secret: unknown }): Promise<Result<RestoreCandidateView>>;
}
