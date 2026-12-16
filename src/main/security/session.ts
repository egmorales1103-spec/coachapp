import { checkNewPassword, normalizeRecoveryCode } from '../../shared/rules/password';
import {
  fixedSecurityError,
  SecurityError,
  type StartupState,
  type StartupStatus,
} from '../../shared/security';
import { localToday } from '../clock';
import type { DatabaseKey } from '../db/database-key';
import type { Migration } from '../db/migrate';
import { MIGRATIONS } from '../db/migrations';
import { type AppDatabase, openDatabase } from '../db/open';
import { AttemptLimiter } from './attempts';
import {
  type EncryptionStep,
  encryptExistingData,
  hasUserData,
  removeUnencryptedCopies,
} from './encrypt-existing';
import {
  createKeyMaterial,
  type KdfParams,
  KeyFileError,
  readKeyFile,
  rewrapKey,
  unlockWithPassword,
  unlockWithRecoveryCode,
  writeKeyFile,
} from './key-file';
import { generateRecoveryCode } from './recovery-code';
import { type DataPaths, dataPathsIn, hasNonEmptyData, readStartupState } from './startup-state';

export interface SessionOptions {
  folder: string;
  isDevelopment: boolean;
  migrations?: readonly Migration[];
  kdfParams?: KdfParams;
  now?: () => number;
  today?: () => string;
  freeBytesIn?: (folder: string) => number;
  afterStep?: (step: EncryptionStep) => void;
}

export interface UnlockedSession {
  db: AppDatabase;
  key: DatabaseKey;
  keyFilePath: string;
}

export type SessionState = StartupState & { waitSeconds: number };

export interface NewSecrets {
  password: string;
  passwordRepeat: string;
  recoveryCodeConfirmation: string;
}

const NEW_SECRET_FIELDS = ['password', 'passwordRepeat', 'recoveryCodeConfirmation'] as const;

export function readTextFields<Field extends string>(
  input: unknown,
  fields: readonly Field[],
): Record<Field, string> {
  const record = input as Record<string, unknown> | null;
  const isShapeValid =
    typeof record === 'object' &&
    record !== null &&
    !Array.isArray(record) &&
    Object.keys(record).length === fields.length &&
    fields.every((field) => typeof record[field] === 'string');
  if (!isShapeValid) throw fixedSecurityError('invalid-input');
  return record as Record<Field, string>;
}

export async function translatingKeyFileErrors<T>(action: () => Promise<T> | T): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof KeyFileError)) throw error;
    if (error.kind === 'key-file-missing') throw fixedSecurityError('wrong-state');
    throw new SecurityError(error.kind, error.message);
  }
}

function checkNewSecrets(input: NewSecrets, expectedCode: string): string {
  const password = checkNewPassword(input.password, input.passwordRepeat);
  if (!password.ok) {
    const first = password.errors[0] ?? { code: 'password-invalid', message: '' };
    throw new SecurityError(first.code as SecurityError['code'], first.message);
  }
  if (normalizeRecoveryCode(input.recoveryCodeConfirmation) !== expectedCode) {
    throw fixedSecurityError('recovery-code-mismatch');
  }
  return password.value;
}

export class SecuritySession {
  readonly attempts: AttemptLimiter;
  private readonly paths: DataPaths;
  private pendingCreationCode: string | null = null;
  private pendingRecovery: { key: DatabaseKey; keyId: string; code: string } | null = null;
  private unlocked = false;
  private turns: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: SessionOptions) {
    this.attempts = new AttemptLimiter(options.now);
    this.paths = dataPathsIn(options.folder);
  }

  getState(): SessionState {
    return { ...readStartupState(this.options.folder), waitSeconds: this.attempts.waitSeconds() };
  }

  startCreation(): Promise<{ recoveryCode: string }> {
    return this.inTurn(() => {
      this.requireStatus(['create', 'protect-existing']);
      const recoveryCode = generateRecoveryCode();
      this.pendingCreationCode = normalizeRecoveryCode(recoveryCode);
      return { recoveryCode };
    });
  }

  completeCreation(input: unknown): Promise<UnlockedSession> {
    return this.inTurn(async () => {
      const state = this.requireStatus(['create', 'protect-existing']);
      const secrets = readTextFields(input, NEW_SECRET_FIELDS);
      if (this.pendingCreationCode === null) throw fixedSecurityError('creation-not-started');
      const recoveryCode = this.pendingCreationCode;
      const password = checkNewSecrets(secrets, recoveryCode);
      const { key, keyFile } = await translatingKeyFileErrors(() =>
        createKeyMaterial({ password, recoveryCode }, this.options.kdfParams),
      );
      await translatingKeyFileErrors(() => writeKeyFile(this.paths.keyFile, keyFile));
      this.options.afterStep?.('key-file-written');
      const session = this.openWithKey(key, state);
      this.pendingCreationCode = null;
      this.unlocked = true;
      return session;
    });
  }

  unlock(input: unknown): Promise<UnlockedSession> {
    return this.inTurn(() => {
      const { password } = readTextFields(input, ['password']);
      return this.attempts.run(async () => {
        const state = this.requireStatus(['unlock']);
        const keyFile = await translatingKeyFileErrors(() => readKeyFile(this.paths.keyFile));
        const key = await translatingKeyFileErrors(() => unlockWithPassword(keyFile, password));
        const session = this.openWithKey(key, state);
        this.unlocked = true;
        return session;
      });
    });
  }

  startRecovery(input: unknown): Promise<{ newRecoveryCode: string }> {
    return this.inTurn(() => {
      const { recoveryCode } = readTextFields(input, ['recoveryCode']);
      return this.attempts.run(async () => {
        this.requireStatus(['unlock']);
        const keyFile = await translatingKeyFileErrors(() => readKeyFile(this.paths.keyFile));
        const key = await translatingKeyFileErrors(() =>
          unlockWithRecoveryCode(keyFile, recoveryCode),
        );
        this.pendingRecovery?.key.fill(0);
        const newRecoveryCode = generateRecoveryCode();
        this.pendingRecovery = {
          key,
          keyId: keyFile.keyId,
          code: normalizeRecoveryCode(newRecoveryCode) ?? '',
        };
        return { newRecoveryCode };
      });
    });
  }

  completeRecovery(input: unknown): Promise<UnlockedSession> {
    return this.inTurn(async () => {
      const state = this.requireStatus(['unlock']);
      const secrets = readTextFields(input, NEW_SECRET_FIELDS);
      if (this.pendingRecovery === null) throw fixedSecurityError('recovery-not-started');
      const { key, keyId, code: recoveryCode } = this.pendingRecovery;
      const password = checkNewSecrets(secrets, recoveryCode);
      const keyFile = await translatingKeyFileErrors(() =>
        rewrapKey(key, keyId, { password, recoveryCode }, this.options.kdfParams),
      );
      const session = this.openWithKey(key, state);
      try {
        await translatingKeyFileErrors(() => writeKeyFile(this.paths.keyFile, keyFile));
      } catch (error) {
        session.db.close();
        throw error;
      }
      this.pendingRecovery = null;
      this.unlocked = true;
      return session;
    });
  }

  private requireStatus(allowed: readonly StartupStatus[]): StartupState {
    if (this.unlocked) throw fixedSecurityError('already-unlocked');
    const state = readStartupState(this.options.folder);
    if (!allowed.includes(state.status)) throw fixedSecurityError('wrong-state');
    return state;
  }

  private inTurn<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.turns.then(operation);
    this.turns = result.catch(() => undefined);
    return result;
  }

  private openWithKey(key: DatabaseKey, state: StartupState): UnlockedSession {
    const { folder, isDevelopment, migrations = MIGRATIONS } = this.options;
    const dataWasPresent = hasNonEmptyData(this.paths.data);
    const encryptionPending = state.status === 'protect-existing' || state.encryptionPending;
    if (encryptionPending) {
      const { today = localToday, freeBytesIn, afterStep } = this.options;
      encryptExistingData({
        folder,
        key,
        isDevelopment,
        migrations,
        today: today(),
        freeBytesIn,
        afterStep,
      });
    }
    const db = openDatabase(this.paths.data, migrations, {
      isDevelopment,
      key,
      keyFilePath: this.paths.keyFile,
    });
    if (state.status === 'unlock' && !encryptionPending && dataWasPresent && hasUserData(db)) {
      this.removeUnencryptedCopiesOrWarn();
    }
    return { db, key, keyFilePath: this.paths.keyFile };
  }

  private removeUnencryptedCopiesOrWarn(): void {
    try {
      removeUnencryptedCopies(this.options.folder);
    } catch {
      console.warn(
        'No se pudieron borrar las copias sin cifrar; se reintenta en la próxima apertura.',
      );
    }
  }
}
