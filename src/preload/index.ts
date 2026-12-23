import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import { type AppApi, type GenerationReportResult, IPC, IPC_EVENTS } from '../shared/ipc';
import type { PlatformStatus } from '../shared/platform/coach-ipc';
import type { Result } from '../shared/result';

const api: AppApi = {
  getSecurityState: () => ipcRenderer.invoke(IPC.securityGetState),
  startPasswordCreation: () => ipcRenderer.invoke(IPC.securityStartCreation),
  createPassword: (input) => ipcRenderer.invoke(IPC.securityCreate, input),
  unlock: (input) => ipcRenderer.invoke(IPC.securityUnlock, input),
  startRecovery: (input) => ipcRenderer.invoke(IPC.securityStartRecovery, input),
  completeRecovery: (input) => ipcRenderer.invoke(IPC.securityCompleteRecovery, input),
  chooseKeyFile: () => ipcRenderer.invoke(IPC.securityChooseKeyFile),
  getSystemStatus: () => ipcRenderer.invoke(IPC.systemStatus),
  leaveWindow: () => ipcRenderer.invoke(IPC.windowLeave),
  createContact: (input) => ipcRenderer.invoke(IPC.contactsCreate, input),
  updateContact: (input) => ipcRenderer.invoke(IPC.contactsUpdate, input),
  getContact: (input) => ipcRenderer.invoke(IPC.contactsGet, input),
  listContacts: () => ipcRenderer.invoke(IPC.contactsList),
  changeContactStage: (input) => ipcRenderer.invoke(IPC.contactsChangeStage, input),
  setNextFollowUp: (input) => ipcRenderer.invoke(IPC.followUpsSetNext, input),
  completeFollowUp: (input) => ipcRenderer.invoke(IPC.followUpsComplete, input),
  listFollowUpsForContact: (input) => ipcRenderer.invoke(IPC.followUpsListForContact, input),
  listPendingFollowUps: () => ipcRenderer.invoke(IPC.followUpsListPending),
  createPlan: (input) => ipcRenderer.invoke(IPC.plansCreate, input),
  updatePlan: (input) => ipcRenderer.invoke(IPC.plansUpdate, input),
  listPlans: () => ipcRenderer.invoke(IPC.plansList),
  deactivatePlan: (input) => ipcRenderer.invoke(IPC.plansDeactivate, input),
  reactivatePlan: (input) => ipcRenderer.invoke(IPC.plansReactivate, input),
  previewConversion: (input) => ipcRenderer.invoke(IPC.membershipsPreviewConversion, input),
  convertToClient: (input) => ipcRenderer.invoke(IPC.membershipsConvert, input),
  listMembershipsForContact: (input) => ipcRenderer.invoke(IPC.membershipsListForContact, input),
  payCharge: (input) => ipcRenderer.invoke(IPC.chargesPay, input),
  voidPayment: (input) => ipcRenderer.invoke(IPC.chargesVoidPayment, input),
  voidCharge: (input) => ipcRenderer.invoke(IPC.chargesVoid, input),
  undoChargeVoid: (input) => ipcRenderer.invoke(IPC.chargesUndoVoid, input),
  getGenerationReport: () => ipcRenderer.invoke(IPC.chargesGetGenerationReport),
  onGenerationReport: (listener) => {
    const forwardReport = (_event: IpcRendererEvent, report: GenerationReportResult) =>
      listener(report);
    ipcRenderer.on(IPC_EVENTS.chargesGenerationReport, forwardReport);
    return () => {
      ipcRenderer.removeListener(IPC_EVENTS.chargesGenerationReport, forwardReport);
    };
  },
  previewClose: (input) => ipcRenderer.invoke(IPC.membershipsPreviewClose, input),
  closeMembership: (input) => ipcRenderer.invoke(IPC.membershipsClose, input),
  becomeFormerClient: (input) => ipcRenderer.invoke(IPC.contactsBecomeFormerClient, input),
  listCharges: (input) => ipcRenderer.invoke(IPC.chargesList, input),
  previewDayChange: (input) => ipcRenderer.invoke(IPC.membershipsPreviewDayChange, input),
  updateMembershipDay: (input) => ipcRenderer.invoke(IPC.membershipsUpdateDay, input),
  openReminder: (input) => ipcRenderer.invoke(IPC.remindersOpen, input),
  getDashboard: () => ipcRenderer.invoke(IPC.dashboardGet),
  getBackupStatus: () => ipcRenderer.invoke(IPC.backupGetStatus),
  chooseBackupFolder: () => ipcRenderer.invoke(IPC.backupChooseFolder),
  runBackupNow: () => ipcRenderer.invoke(IPC.backupRunNow),
  listRestoreCopies: () => ipcRenderer.invoke(IPC.restoreListCopies),
  chooseRestoreFile: () => ipcRenderer.invoke(IPC.restoreChooseFile),
  restoreCopy: (input) => ipcRenderer.invoke(IPC.restoreRun, input),
  unlockRestoreCopy: (input) => ipcRenderer.invoke(IPC.restoreUnlockCopy, input),
  listPrograms: (input) => ipcRenderer.invoke(IPC.programsList, input),
  createProgram: (input) => ipcRenderer.invoke(IPC.programsCreate, input),
  updateProgram: (input) => ipcRenderer.invoke(IPC.programsUpdate, input),
  archiveProgram: (input) => ipcRenderer.invoke(IPC.programsArchive, input),
  assignProgram: (input) => ipcRenderer.invoke(IPC.programsAssign, input),
  saveProgramAsTemplate: (input) => ipcRenderer.invoke(IPC.programsSaveAsTemplate, input),
  getPlatformStatus: () => ipcRenderer.invoke(IPC.platformStatus),
  syncPlatform: () => ipcRenderer.invoke(IPC.platformSync),
  renameCoach: (input) => ipcRenderer.invoke(IPC.platformRename, input),
  getPlatformActivity: () => ipcRenderer.invoke(IPC.platformActivity),
  getClientSpace: (input) => ipcRenderer.invoke(IPC.platformClient, input),
  inviteClient: (input) => ipcRenderer.invoke(IPC.platformInvite, input),
  revokeClient: (input) => ipcRenderer.invoke(IPC.platformRevoke, input),
  publishClient: (input) => ipcRenderer.invoke(IPC.platformPublish, input),
  setBillingShared: (input) => ipcRenderer.invoke(IPC.platformShareBilling, input),
  resolvePlanRequest: (input) => ipcRenderer.invoke(IPC.platformResolveRequest, input),
  dismissRemoval: (input) => ipcRenderer.invoke(IPC.platformDismissRemoval, input),
  removeUnknownAccess: (input) => ipcRenderer.invoke(IPC.platformRemoveUnknownAccess, input),
  changeServer: (input) => ipcRenderer.invoke(IPC.platformChangeServer, input),
  onPlatformStatus: (listener) => {
    const forwardStatus = (_event: IpcRendererEvent, status: Result<PlatformStatus>) =>
      listener(status);
    ipcRenderer.on(IPC_EVENTS.platformStatusChanged, forwardStatus);
    return () => {
      ipcRenderer.removeListener(IPC_EVENTS.platformStatusChanged, forwardStatus);
    };
  },
};

contextBridge.exposeInMainWorld('api', api);
