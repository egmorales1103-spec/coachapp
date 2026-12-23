import { fail, ok, type Result } from '../result';

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 16;
const CODE_GROUP = 4;
const LOOKALIKES: Readonly<Record<string, string>> = { O: '0', I: '1', L: '1' };

export const INVITATION_DURATION_HOURS = 72;
export const INVITATION_MAX_DEVICES = 3;
export const INVITATION_PATH = '/entrar';

export function encodeInvitationCode(bytes: Uint8Array): string {
  if (bytes.length !== CODE_LENGTH) throw new Error('El código necesita 16 bytes al azar');
  return [...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

export function parseInvitationCode(input: unknown): Result<string> {
  const invalid = () =>
    fail('code-invalid', 'El código no es válido. Revisalo o pedile uno nuevo a tu coach.');
  if (typeof input !== 'string' || input.length > 60) return invalid();
  const code = [...input.toUpperCase().replace(/[\s-]/g, '')]
    .map((character) => LOOKALIKES[character] ?? character)
    .join('');
  const isComplete =
    code.length === CODE_LENGTH &&
    [...code].every((character) => CODE_ALPHABET.includes(character));
  return isComplete ? ok(code) : invalid();
}

export const formatInvitationCode = (code: string): string =>
  (code.match(new RegExp(`.{1,${CODE_GROUP}}`, 'g')) ?? []).join('-');

export const invitationLink = (serverUrl: string, code: string): string =>
  `${new URL(INVITATION_PATH, serverUrl).href}#codigo=${formatInvitationCode(code)}`;
