import { randomInt } from 'node:crypto';
import {
  formatRecoveryCode,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LENGTH,
} from '../../shared/rules/password';

export function generateRecoveryCode(): string {
  let code = '';
  for (let position = 0; position < RECOVERY_CODE_LENGTH; position += 1) {
    code += RECOVERY_CODE_ALPHABET.charAt(randomInt(RECOVERY_CODE_ALPHABET.length));
  }
  return formatRecoveryCode(code);
}
