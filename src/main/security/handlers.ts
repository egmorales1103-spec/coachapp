import Database from 'better-sqlite3-multiple-ciphers';
import { fail, ok, type Result } from '../../shared/result';
import { fixedSecurityError, SecurityError, type SecurityState } from '../../shared/security';
import { type DatabaseKey, WrongKeyOrCorruptError } from '../db/database-key';
import { openEncryptedReadOnly } from '../db/encrypted-export';
import { describeStartupError } from '../db/startup-error';
import { logError } from '../error-log/error-log';
import {
  type KeyFile,
  KeyFileError,
  readKeyFile,
  unlockWithPassword,
  unlockWithRecoveryCode,
  writeKeyFile,
} from './key-file';
import {
  readTextFields,
  type SecuritySession,
  translatingKeyFileErrors,
  type UnlockedSession,
} from './session';
import { dataPathsIn } from './startup-state';

export interface SecurityContext {
  session: SecuritySession;
  folder: string;
  usesFictitiousData: boolean;
  pickKeyFile: () => Promise<string | null>;
  start: (unlocked: UnlockedSession) => void;
  stopWithError: (error: unknown) => void;
}

export interface SecurityHandlers {
  getState: () => Result<SecurityState>;
  startCreation: () => Promise<Result<{ recoveryCode: string }>>;
  create: (input: unknown) => Promise<Result<{ unlocked: true }>>;
  unlock: (input: unknown) => Promise<Result<{ unlocked: true }>>;
  startRecovery: (input: unknown) => Promise<Result<{ newRecoveryCode: string }>>;
  completeRecovery: (input: unknown) => Promise<Result<{ unlocked: true }>>;
  chooseKeyFile: () => Promise<Result<{ chosen: true }>>;
}

function assertKeyOpensData(dataPath: string, key: DatabaseKey): void {
  try {
    openEncryptedReadOnly(dataPath, key).close();
  } catch (error) {
    if (error instanceof Database.SqliteError && error.code === 'SQLITE_NOTADB') {
      throw new WrongKeyOrCorruptError({ cause: error });
    }
    throw error;
  }
}

function readChosenKeyFile(path: string): KeyFile {
  try {
    return readKeyFile(path);
  } catch (error) {
    if (error instanceof KeyFileError && error.kind === 'key-file-missing') {
      throw fixedSecurityError('key-file-not-chosen');
    }
    throw error;
  }
}

export function createSecurityHandlers(context: SecurityContext): SecurityHandlers {
  const { session, folder, usesFictitiousData, pickKeyFile, start, stopWithError } = context;
  const paths = dataPathsIn(folder);
  let chosenKeyFile: string | null = null;
  let adoptions: Promise<unknown> = Promise.resolve();
  let unlocked = false;

  function currentState(): SecurityState {
    const waitSeconds = session.attempts.waitSeconds();
    if (usesFictitiousData) return { status: 'fictitious', waitSeconds };
    if (unlocked) return { status: 'unlocked', waitSeconds };
    const { status } = session.getState();
    const hasChosenKeyFile = status === 'missing-key-file' && chosenKeyFile !== null;
    return { status: hasChosenKeyFile ? 'unlock' : status, waitSeconds };
  }

  function requireLocked(): void {
    if (usesFictitiousData) throw fixedSecurityError('wrong-state');
    if (unlocked) throw fixedSecurityError('already-unlocked');
  }

  async function respond<T>(action: () => Promise<T>): Promise<Result<T>> {
    try {
      requireLocked();
      return ok(await action());
    } catch (error) {
      if (error instanceof SecurityError) return fail(error.code, error.message);
      stopWithError(error);
      return fail('startup-failed', describeStartupError(error));
    }
  }

  async function open(opening: Promise<UnlockedSession>): Promise<{ unlocked: true }> {
    const opened = await opening;
    unlocked = true;
    start(opened);
    return { unlocked: true };
  }

  async function readStillChosen(path: string): Promise<KeyFile> {
    try {
      return await translatingKeyFileErrors(() => readChosenKeyFile(path));
    } catch (error) {
      if (error instanceof SecurityError && error.code === 'key-file-not-chosen') {
        chosenKeyFile = null;
      }
      throw error;
    }
  }

  async function adoptNow(unwrap: (keyFile: KeyFile) => Promise<DatabaseKey>): Promise<void> {
    if (chosenKeyFile === null) return;
    if (session.getState().status !== 'missing-key-file') {
      chosenKeyFile = null;
      return;
    }
    const keyFile = await readStillChosen(chosenKeyFile);
    await session.attempts.run(async () => {
      const key = await translatingKeyFileErrors(() => unwrap(keyFile));
      try {
        assertKeyOpensData(paths.data, key);
      } finally {
        key.fill(0);
      }
      await translatingKeyFileErrors(() => writeKeyFile(paths.keyFile, keyFile));
    });
    chosenKeyFile = null;
  }

  function adoptChosenKeyFile(unwrap: (keyFile: KeyFile) => Promise<DatabaseKey>): Promise<void> {
    const turn = adoptions.then(() => adoptNow(unwrap));
    adoptions = turn.catch(() => undefined);
    return turn;
  }

  return {
    getState: () => {
      try {
        return ok(currentState());
      } catch (error) {
        logError('security:getState', 'startup-failed', error);
        return fail('startup-failed', describeStartupError(error));
      }
    },
    startCreation: () => respond(() => session.startCreation()),
    create: (input) => respond(() => open(session.completeCreation(input))),
    unlock: (input) =>
      respond(async () => {
        const { password } = readTextFields(input, ['password']);
        await adoptChosenKeyFile((keyFile) => unlockWithPassword(keyFile, password));
        return open(session.unlock(input));
      }),
    startRecovery: (input) =>
      respond(async () => {
        const { recoveryCode } = readTextFields(input, ['recoveryCode']);
        await adoptChosenKeyFile((keyFile) => unlockWithRecoveryCode(keyFile, recoveryCode));
        return session.startRecovery(input);
      }),
    completeRecovery: (input) => respond(() => open(session.completeRecovery(input))),
    chooseKeyFile: () =>
      respond(async () => {
        if (session.getState().status !== 'missing-key-file') {
          throw fixedSecurityError('wrong-state');
        }
        const picked = await pickKeyFile();
        if (picked === null) throw fixedSecurityError('key-file-not-chosen');
        await translatingKeyFileErrors(() => readKeyFile(picked));
        chosenKeyFile = picked;
        return { chosen: true };
      }),
  };
}
