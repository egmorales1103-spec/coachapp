import { normalizeRecoveryCode } from '../../shared/rules/password';
import { SecurityError } from '../../shared/security';
import { KEY_FILE_SUFFIX } from '../backup/verified-copy';
import type { DatabaseKey } from '../db/database-key';
import {
  KeyFileError,
  readKeyFile,
  unlockWithPassword,
  unlockWithRecoveryCode,
} from '../security/key-file';
import { restoreFailureMessage } from './restore';

async function tryOpening(open: () => Promise<DatabaseKey>): Promise<DatabaseKey | null> {
  try {
    return await open();
  } catch (error) {
    const isWrongSecret =
      error instanceof KeyFileError &&
      (error.kind === 'wrong-password' || error.kind === 'wrong-recovery-code');
    if (isWrongSecret) return null;
    throw error;
  }
}

export async function unlockCopyKey(copyPath: string, secret: string): Promise<DatabaseKey> {
  const keyFile = readKeyFile(`${copyPath}${KEY_FILE_SUFFIX}`);
  const byPassword = await tryOpening(() => unlockWithPassword(keyFile, secret));
  if (byPassword !== null) return byPassword;
  if (normalizeRecoveryCode(secret) !== null) {
    const byCode = await tryOpening(() => unlockWithRecoveryCode(keyFile, secret));
    if (byCode !== null) return byCode;
  }
  throw new SecurityError('wrong-password', restoreFailureMessage('restore-wrong-secret'));
}
