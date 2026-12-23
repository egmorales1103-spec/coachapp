import { randomBytes, randomUUID } from 'node:crypto';
import { readOwnField } from '../../shared/own-field';
import { encodeInvitationCode } from '../../shared/platform/access';
import {
  type ClientAccessSignal,
  DEFAULT_SERVER_URL,
  isClientAccessEnabled,
  SERVER_URL_VARIABLE,
} from '../../shared/platform/feature';
import { fail, ok, type Result } from '../../shared/result';
import type { AppDatabase } from '../db/open';
import type { LogArea } from '../error-log/entry';
import { logFailure } from '../error-log/error-log';

export const ENROLLMENT_KEY_VARIABLE = 'COACHDESK_CLAVE_INSCRIPCION';
const INVITATION_CODE_BYTES = 16;
const PRIVATE_HOST =
  /^(localhost|\[::1\]|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;

export interface PlatformContext {
  db: AppDatabase;
  isEnabled: boolean;
  serverUrl: string | null;
  now: () => Date;
  createId: () => string;
  createCode: () => string;
}

export const randomInvitationCode = (): string =>
  encodeInvitationCode(randomBytes(INVITATION_CODE_BYTES));

export function readServerUrl(env: ClientAccessSignal['env']): string | null {
  const address = env[SERVER_URL_VARIABLE] || DEFAULT_SERVER_URL;
  if (!URL.canParse(address)) return null;
  const { protocol, hostname, origin, username, password } = new URL(address);
  if (username || password) return null;
  const isSafe = protocol === 'https:' || (protocol === 'http:' && PRIVATE_HOST.test(hostname));
  return isSafe ? origin : null;
}

export function createPlatformContext(
  db: AppDatabase,
  signal: ClientAccessSignal,
  overrides: Partial<Pick<PlatformContext, 'now' | 'createId' | 'createCode'>> = {},
): PlatformContext {
  const isEnabled = isClientAccessEnabled(signal);
  return {
    db,
    isEnabled,
    serverUrl: isEnabled ? readServerUrl(signal.env) : null,
    now: () => new Date(),
    createId: randomUUID,
    createCode: randomInvitationCode,
    ...overrides,
  };
}

export const accessDisabled = () =>
  fail('client-access-disabled', 'El acceso de clientes está apagado en esta versión.');

export const contactNotFound = () => fail('contact-not-found', 'No se encontró el contacto.');

export function readPositiveId(input: unknown, name: string): Result<number> {
  const id = readOwnField(input, name);
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? ok(id)
    : fail('id-invalid', 'El identificador no es válido.');
}

const saveFailed = () =>
  fail(
    'platform-save-failed',
    'No se pudo guardar el cambio. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const loadFailed = () =>
  fail('platform-load-failed', 'No se pudieron cargar los datos. Intentá de nuevo.');

class RejectedChange extends Error {
  constructor(readonly result: Result<never>) {
    super('El cambio se deshizo.');
  }
}

export function saving<T>(
  channel: LogArea,
  { db }: PlatformContext,
  change: () => Result<T>,
): Result<T> {
  try {
    return db
      .transaction(() => {
        const result = change();
        if (!result.ok) throw new RejectedChange(result);
        return result;
      })
      .immediate();
  } catch (error) {
    if (error instanceof RejectedChange) return error.result;
    return logFailure(channel, error, saveFailed());
  }
}

export function loading<T>(
  channel: LogArea,
  { db }: PlatformContext,
  read: () => Result<T>,
): Result<T> {
  try {
    return db.transaction(read).deferred();
  } catch (error) {
    return logFailure(channel, error, loadFailed());
  }
}
