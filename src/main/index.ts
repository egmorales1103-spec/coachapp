import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, powerMonitor, shell } from 'electron';
import { APP_ID, APP_NAME } from '../shared/app-config';
import { IPC, IPC_EVENTS, type SystemStatus } from '../shared/ipc';
import { backUpThenGenerateCharges } from './backup/daily';
import {
  type BackupContext,
  chooseBackupFolderHandler,
  getBackupStatusHandler,
  runBackupNowHandler,
} from './backup/handlers';
import { BACKUP_SETTINGS_FILE } from './backup/settings';
import { createDayWatcher, type DayWatcher } from './charge-generation/day-watcher';
import type { ChargeGenerationReport } from './charge-generation/generate';
import { getGenerationReportHandler } from './charge-generation/summary';
import {
  payChargeHandler,
  undoChargeVoidHandler,
  voidChargeHandler,
  voidPaymentHandler,
} from './charges/handlers';
import { listChargesHandler } from './charges/list';
import {
  becomeFormerClientHandler,
  changeContactStageHandler,
  createContactHandler,
  getContactHandler,
  listContactsHandler,
  updateContactHandler,
} from './contacts/handlers';
import { getDashboardHandler } from './dashboard/handler';
import { resolveDataFolder } from './data-folder';
import type { DatabaseKey } from './db/database-key';
import { type AppDatabase, getSqliteVersion } from './db/open';
import { describeStartupError } from './db/startup-error';
import {
  FictitiousDataError,
  openFictitiousDatabase,
  shouldLoadFictitiousData,
} from './dev/fictitious-data';
import { goneProcessError, uncaughtInterfaceError } from './error-log/entry';
import { configureErrorLog, logError } from './error-log/error-log';
import { watchProcessErrors } from './error-log/process-errors';
import {
  completeFollowUpHandler,
  listFollowUpsForContactHandler,
  listPendingFollowUpsHandler,
  setNextFollowUpHandler,
} from './follow-ups/handlers';
import { closeMembershipHandler, previewCloseHandler } from './memberships/closing';
import { previewDayChangeHandler, updateMembershipDayHandler } from './memberships/day-change';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from './memberships/handlers';
import {
  createPlanHandler,
  deactivatePlanHandler,
  listPlansHandler,
  reactivatePlanHandler,
  updatePlanHandler,
} from './plans/handlers';
import { createPlatform, type Platform, PUBLISHED_DATA_CHANNELS } from './platform/service';
import {
  chooseRestoreFileHandler,
  createCopyTokens,
  listRestoreCopiesHandler,
  type RestoreContext,
  restoreCopyHandler,
  unlockRestoreCopyHandler,
} from './restore/handlers';
import { removeLeftoverCheckingFolder } from './restore/inspect';
import { isDebuggingLaunch } from './security/debug-launch';
import { createSecurityHandlers, type SecurityHandlers } from './security/handlers';
import { SecuritySession } from './security/session';
import { openReminderHandler } from './whatsapp/reminder';
import { trackWindowLeave } from './window-leave';

const isDevelopment = !app.isPackaged;
const usesFictitiousData = shouldLoadFictitiousData({
  isPackaged: app.isPackaged,
  env: process.env,
});
const windowTitle = usesFictitiousData ? `${APP_NAME} (datos ficticios)` : APP_NAME;
const UNEXPECTED_FAILURE_MESSAGE =
  'Ocurrió un error inesperado y la app se va a cerrar. Lo que ya habías guardado se conserva. Volvé a abrirla; si sigue pasando, avisá al soporte.';

const dataPath = resolveDataFolder({
  appDataPath: app.getPath('appData'),
  isPackaged: app.isPackaged,
  env: process.env,
});
mkdirSync(dataPath, { recursive: true });
app.setPath('userData', dataPath);
app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);

configureErrorLog({ folder: dataPath, version: app.getVersion() });
watchProcessErrors(() => {
  dialog.showErrorBox(APP_NAME, UNEXPECTED_FAILURE_MESSAGE);
  app.exit(1);
});

function logGoneProcess(problem: string, reason: string, exitCode: number): void {
  if (reason !== 'clean-exit') logError('window', problem, goneProcessError(reason, exitCode));
}

function watchWindowErrors(window: BrowserWindow): void {
  window.webContents.on('render-process-gone', (_event, { reason, exitCode }) =>
    logGoneProcess('render-process-gone', reason, exitCode),
  );
  window.webContents.on('preload-error', (_event, _preloadPath, error) =>
    logError('window', 'preload-error', error),
  );
  window.webContents.on('console-message', (details) => {
    const failure = uncaughtInterfaceError(details);
    if (failure) logError('window', 'interface-error', failure);
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    title: windowTitle,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: isDevelopment,
    },
  });

  watchWindowErrors(window);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  if (usesFictitiousData) window.on('page-title-updated', (event) => event.preventDefault());

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  if (isDevelopment && devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }
  return window;
}

let platform: Platform | null = null;

function handle(
  channel: (typeof IPC)[keyof typeof IPC],
  listener: Parameters<typeof ipcMain.handle>[1],
): void {
  ipcMain.handle(channel, async (event, ...input) => {
    try {
      const result: unknown = await listener(event, ...input);
      if (PUBLISHED_DATA_CHANNELS.has(channel)) platform?.requestSync();
      return result;
    } catch (error) {
      logError(channel, 'handler-failed', error);
      throw error;
    }
  });
}

function registerHandlers(db: AppDatabase): void {
  handle(
    IPC.systemStatus,
    (): SystemStatus => ({ sqliteVersion: getSqliteVersion(db), isDevelopment }),
  );
  handle(IPC.contactsCreate, (_event, input: unknown) => createContactHandler(db, input));
  handle(IPC.contactsList, () => listContactsHandler(db));
  handle(IPC.contactsUpdate, (_event, input: unknown) => updateContactHandler(db, input));
  handle(IPC.contactsGet, (_event, input: unknown) => getContactHandler(db, input));
  handle(IPC.contactsChangeStage, (_event, input: unknown) => changeContactStageHandler(db, input));
  handle(IPC.followUpsSetNext, (_event, input: unknown) => setNextFollowUpHandler(db, input));
  handle(IPC.followUpsComplete, (_event, input: unknown) => completeFollowUpHandler(db, input));
  handle(IPC.followUpsListForContact, (_event, input: unknown) =>
    listFollowUpsForContactHandler(db, input),
  );
  handle(IPC.followUpsListPending, () => listPendingFollowUpsHandler(db));
  handle(IPC.plansCreate, (_event, input: unknown) => createPlanHandler(db, input));
  handle(IPC.plansUpdate, (_event, input: unknown) => updatePlanHandler(db, input));
  handle(IPC.plansList, () => listPlansHandler(db));
  handle(IPC.plansDeactivate, (_event, input: unknown) => deactivatePlanHandler(db, input));
  handle(IPC.plansReactivate, (_event, input: unknown) => reactivatePlanHandler(db, input));
  handle(IPC.membershipsPreviewConversion, (_event, input: unknown) =>
    previewConversionHandler(db, input),
  );
  handle(IPC.membershipsConvert, (_event, input: unknown) => convertToClientHandler(db, input));
  handle(IPC.membershipsListForContact, (_event, input: unknown) =>
    listMembershipsForContactHandler(db, input),
  );
  handle(IPC.chargesPay, (_event, input: unknown) => payChargeHandler(db, input));
  handle(IPC.chargesVoidPayment, (_event, input: unknown) => voidPaymentHandler(db, input));
  handle(IPC.chargesVoid, (_event, input: unknown) => voidChargeHandler(db, input));
  handle(IPC.chargesUndoVoid, (_event, input: unknown) => undoChargeVoidHandler(db, input));
  handle(IPC.chargesGetGenerationReport, () => getGenerationReportHandler(db));
  handle(IPC.membershipsPreviewClose, (_event, input: unknown) => previewCloseHandler(db, input));
  handle(IPC.membershipsClose, (_event, input: unknown) => closeMembershipHandler(db, input));
  handle(IPC.contactsBecomeFormerClient, (_event, input: unknown) =>
    becomeFormerClientHandler(db, input),
  );
  handle(IPC.chargesList, (_event, input: unknown) => listChargesHandler(db, input));
  handle(IPC.membershipsPreviewDayChange, (_event, input: unknown) =>
    previewDayChangeHandler(db, input),
  );
  handle(IPC.membershipsUpdateDay, (_event, input: unknown) =>
    updateMembershipDayHandler(db, input),
  );
  handle(IPC.remindersOpen, (_event, input: unknown) =>
    openReminderHandler(db, input, (url) => shell.openExternal(url)),
  );
  handle(IPC.dashboardGet, () => getDashboardHandler(db));
}

function startPlatform(db: AppDatabase, window: BrowserWindow): Platform {
  const started = createPlatform({
    db,
    signal: { isPackaged: app.isPackaged, env: process.env },
    onStatus: (status) => {
      if (!window.isDestroyed()) window.webContents.send(IPC_EVENTS.platformStatusChanged, status);
    },
  });
  for (const [channel, answer] of started.channels) {
    handle(channel, (_event, input: unknown) => answer(input));
  }
  started.start();
  return started;
}

function registerBackupHandlers(context: BackupContext): void {
  handle(IPC.backupGetStatus, () => getBackupStatusHandler(context));
  handle(IPC.backupChooseFolder, () => chooseBackupFolderHandler(context));
  handle(IPC.backupRunNow, () => runBackupNowHandler(context));
}

function registerRestoreHandlers(context: RestoreContext): void {
  handle(IPC.restoreListCopies, () => listRestoreCopiesHandler(context));
  handle(IPC.restoreChooseFile, () => chooseRestoreFileHandler(context));
  handle(IPC.restoreRun, (_event, input: unknown) => restoreCopyHandler(context, input));
  handle(IPC.restoreUnlockCopy, (_event, input: unknown) =>
    unlockRestoreCopyHandler(context, input),
  );
}

async function pickRestoreFile(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Elegí la copia de respaldo que querés restaurar',
    properties: ['openFile'],
    filters: [
      { name: 'Copias de respaldo', extensions: ['db', 'bak'] },
      { name: 'Todos los archivos', extensions: ['*'] },
    ],
  };
  const parent = BrowserWindow.getFocusedWindow();
  const { canceled, filePaths } = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return canceled ? null : (filePaths[0] ?? null);
}

async function showRestoreFailureNotice(message: string): Promise<void> {
  await dialog.showMessageBox({
    type: 'error',
    title: APP_NAME,
    message,
    buttons: ['Aceptar'],
  });
}

async function pickKeyFile(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Buscá el archivo de clave de tus datos',
    properties: ['openFile'],
    filters: [
      { name: 'Archivos de clave', extensions: ['clave'] },
      { name: 'Todos los archivos', extensions: ['*'] },
    ],
  };
  const parent = BrowserWindow.getFocusedWindow();
  const { canceled, filePaths } = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return canceled ? null : (filePaths[0] ?? null);
}

function restartApp(): void {
  app.relaunch();
  app.exit(0);
}

async function pickBackupFolder(): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Elegí la carpeta de las copias de respaldo',
    properties: ['openDirectory', 'createDirectory'],
  };
  const parent = BrowserWindow.getFocusedWindow();
  const { canceled, filePaths } = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return canceled ? null : (filePaths[0] ?? null);
}

function startDayWatcher(
  db: AppDatabase,
  window: BrowserWindow,
  initialReport: ChargeGenerationReport,
  generate: () => ChargeGenerationReport,
): DayWatcher {
  const dayWatcher = createDayWatcher({
    initialReport,
    generate,
    onReport: (report) => {
      if (window.isDestroyed()) return;
      window.webContents.send(
        IPC_EVENTS.chargesGenerationReport,
        getGenerationReportHandler(db, () => report),
      );
    },
  });
  powerMonitor.on('resume', dayWatcher.check);
  powerMonitor.on('unlock-screen', dayWatcher.check);
  return dayWatcher;
}

interface UnlockedData {
  key: DatabaseKey;
  keyFilePath: string;
}

function registerSecurityHandlers(handlers: SecurityHandlers): void {
  handle(IPC.securityGetState, () => handlers.getState());
  handle(IPC.securityStartCreation, () => handlers.startCreation());
  handle(IPC.securityCreate, (_event, input: unknown) => handlers.create(input));
  handle(IPC.securityUnlock, (_event, input: unknown) => handlers.unlock(input));
  handle(IPC.securityStartRecovery, (_event, input: unknown) => handlers.startRecovery(input));
  handle(IPC.securityCompleteRecovery, (_event, input: unknown) =>
    handlers.completeRecovery(input),
  );
  handle(IPC.securityChooseKeyFile, () => handlers.chooseKeyFile());
}

function stopWithStartupError(error: unknown): void {
  logError('startup', 'startup-failed', error);
  const message =
    error instanceof FictitiousDataError ? error.message : describeStartupError(error);
  dialog.showErrorBox(`${APP_NAME}: no se pudo iniciar`, message);
  app.exit(1);
}

function startApp(
  db: AppDatabase,
  window: BrowserWindow,
  session: SecuritySession,
  unlocked?: UnlockedData,
): void {
  const backupContext: BackupContext = {
    db,
    settingsPath: join(dataPath, BACKUP_SETTINGS_FILE),
    dataFolder: dataPath,
    isDevelopment,
    usesFictitiousData,
    pickFolder: pickBackupFolder,
    key: unlocked?.key,
    keyFilePath: unlocked?.keyFilePath,
  };
  const backUpThenGenerate = () => backUpThenGenerateCharges(db, backupContext);
  const initialReport = backUpThenGenerate();
  registerHandlers(db);
  registerBackupHandlers(backupContext);
  const dayWatcher = startDayWatcher(db, window, initialReport, backUpThenGenerate);
  const startedPlatform = startPlatform(db, window);
  platform = startedPlatform;
  const stopBackgroundWork = () => {
    dayWatcher.stop();
    startedPlatform.stop();
  };
  registerRestoreHandlers({
    db,
    settingsPath: backupContext.settingsPath,
    dataFolder: dataPath,
    isDevelopment,
    usesFictitiousData,
    tokens: createCopyTokens(),
    pickFile: pickRestoreFile,
    showFailureNotice: showRestoreFailureNotice,
    stopDayWatcher: stopBackgroundWork,
    restartApp,
    key: unlocked?.key,
    keyFilePath: unlocked?.keyFilePath,
    attempts: session.attempts,
  });
  app.on('will-quit', () => {
    stopBackgroundWork();
    if (db.open) db.close();
  });
}

const isRefusedLaunch = isDebuggingLaunch({
  isPackaged: app.isPackaged,
  argv: process.argv,
  hasSwitch: (name) => app.commandLine.hasSwitch(name),
});

if (isRefusedLaunch) {
  logError('startup', 'debugging-switch');
  app.exit(1);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(() => {
    removeLeftoverCheckingFolder(dataPath);
    const session = new SecuritySession({ folder: dataPath, isDevelopment });
    let fictitiousDb: AppDatabase | undefined;
    try {
      if (usesFictitiousData) {
        fictitiousDb = openFictitiousDatabase(dataPath, undefined, {
          isPackaged: app.isPackaged,
          env: process.env,
        });
      }
    } catch (error) {
      stopWithStartupError(error);
      return;
    }
    let window: BrowserWindow;
    registerSecurityHandlers(
      createSecurityHandlers({
        session,
        folder: dataPath,
        usesFictitiousData,
        pickKeyFile,
        start: ({ db, key, keyFilePath }) => startApp(db, window, session, { key, keyFilePath }),
        stopWithError: stopWithStartupError,
      }),
    );
    window = createWindow();
    handle(IPC.windowLeave, trackWindowLeave(window));
    if (fictitiousDb) startApp(fictitiousDb, window, session);
  });

  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('child-process-gone', (_event, { reason, exitCode }) =>
    logGoneProcess('child-process-gone', reason, exitCode),
  );
}
