import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import {
  checkNewPassword,
  normalizePassword,
  normalizeRecoveryCode,
  PASSWORD_INPUT_MAX_LENGTH,
} from '../../shared/rules/password';
import { DATABASE_KEY_BYTES, type DatabaseKey, parseDatabaseKey } from '../db/database-key';
import { logError } from '../error-log/error-log';

export interface KdfParams {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

export type EnvelopeKind = 'password' | 'recovery';

export interface Envelope {
  salt: string;
  nonce: string;
  ciphertext: string;
  tag: string;
}

export interface KeyFile {
  format: 'coachdesk-key';
  version: 1;
  keyId: string;
  kdf: { algorithm: 'scrypt'; N: number; r: number; p: number };
  envelopes: Record<EnvelopeKind, Envelope>;
}

export interface KeySecrets {
  password: string;
  recoveryCode: string;
}

export interface KeyMaterial {
  key: DatabaseKey;
  keyFile: KeyFile;
}

export type KeyFileErrorKind =
  | 'key-file-missing'
  | 'key-file-unreadable'
  | 'key-file-damaged'
  | 'key-file-unsupported-version'
  | 'wrong-password'
  | 'wrong-recovery-code'
  | 'key-derivation-failed'
  | 'key-file-write-failed';

const ERROR_MESSAGES: Record<KeyFileErrorKind, string> = {
  'key-file-missing': 'No se encontró el archivo de clave.',
  'key-file-unreadable': 'No se pudo leer el archivo de clave.',
  'key-file-damaged': 'El archivo de clave está dañado.',
  'key-file-unsupported-version': 'El archivo de clave es de una versión más nueva de la app.',
  'wrong-password': 'La contraseña no es correcta.',
  'wrong-recovery-code': 'El código de recuperación no es correcto.',
  'key-derivation-failed':
    'No se pudo comprobar la contraseña: este equipo no tiene memoria suficiente.',
  'key-file-write-failed': 'No se pudo guardar el archivo de clave.',
};

export class KeyFileError extends Error {
  readonly kind: KeyFileErrorKind;

  constructor(kind: KeyFileErrorKind) {
    super(ERROR_MESSAGES[kind]);
    this.name = 'KeyFileError';
    this.kind = kind;
  }
}

export const KEY_FILE_NAME = 'datos.db.clave';
export const PRODUCTION_KDF_PARAMS: KdfParams = Object.freeze({ N: 2 ** 17, r: 8, p: 1 });

const FILE_FORMAT = 'coachdesk-key';
const FILE_VERSION = 1;
const KEY_ID_BYTES = 16;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_FILE_MAX_BYTES = 16 * 1024;
const SCRYPT_MAX_MEMORY_BYTES = 256 * 1024 * 1024;
const MIN_COST = 2 ** 10;
const MAX_COST = 2 ** 20;
const MAX_BLOCK_SIZE = 16;
const MAX_PARALLELISM = 4;

interface DecodedEnvelope {
  salt: Buffer;
  nonce: Buffer;
  ciphertext: Buffer;
  tag: Buffer;
}

interface ParsedKeyFile {
  keyId: string;
  params: KdfParams;
  envelopes: Record<EnvelopeKind, DecodedEnvelope>;
}

const damaged = () => new KeyFileError('key-file-damaged');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWithin = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;

function isValidKdfParams(params: {
  readonly N: unknown;
  readonly r: unknown;
  readonly p: unknown;
}): params is KdfParams {
  return (
    isWithin(params.N, MIN_COST, MAX_COST) &&
    (params.N & (params.N - 1)) === 0 &&
    isWithin(params.r, 1, MAX_BLOCK_SIZE) &&
    isWithin(params.p, 1, MAX_PARALLELISM)
  );
}

function decodeBase64(value: unknown, byteLength: number): Buffer | null {
  if (typeof value !== 'string') return null;
  const decoded = Buffer.from(value, 'base64');
  return decoded.length === byteLength && decoded.toString('base64') === value ? decoded : null;
}

function parseEnvelope(value: unknown): DecodedEnvelope {
  if (!isRecord(value)) throw damaged();
  const salt = decodeBase64(value.salt, SALT_BYTES);
  const nonce = decodeBase64(value.nonce, NONCE_BYTES);
  const ciphertext = decodeBase64(value.ciphertext, DATABASE_KEY_BYTES);
  const tag = decodeBase64(value.tag, TAG_BYTES);
  if (salt === null || nonce === null || ciphertext === null || tag === null) throw damaged();
  return { salt, nonce, ciphertext, tag };
}

function parseKeyFile(value: unknown): ParsedKeyFile {
  if (!isRecord(value) || value.format !== FILE_FORMAT || typeof value.version !== 'number') {
    throw damaged();
  }
  if (value.version !== FILE_VERSION) throw new KeyFileError('key-file-unsupported-version');
  const { keyId, kdf, envelopes } = value;
  if (typeof keyId !== 'string' || decodeBase64(keyId, KEY_ID_BYTES) === null) throw damaged();
  if (!isRecord(kdf) || kdf.algorithm !== 'scrypt') throw damaged();
  const params = { N: kdf.N, r: kdf.r, p: kdf.p };
  if (!isValidKdfParams(params)) throw damaged();
  if (!isRecord(envelopes)) throw damaged();
  return {
    keyId,
    params,
    envelopes: {
      password: parseEnvelope(envelopes.password),
      recovery: parseEnvelope(envelopes.recovery),
    },
  };
}

const associatedData = (keyId: string, kind: EnvelopeKind): Buffer =>
  Buffer.from(`coachdesk-clave|${FILE_VERSION}|${keyId}|${kind}`, 'utf8');

function deriveKey(secret: string, salt: Buffer, params: KdfParams): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const secretBytes = Buffer.from(secret, 'utf8');
    const failDerivation = (error: unknown) => {
      logError('security', 'key-derivation-failed', error);
      secretBytes.fill(0);
      reject(new KeyFileError('key-derivation-failed'));
    };
    try {
      scrypt(
        secretBytes,
        salt,
        DATABASE_KEY_BYTES,
        { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAX_MEMORY_BYTES },
        (error, derived) => {
          if (error) {
            failDerivation(error);
            return;
          }
          secretBytes.fill(0);
          resolve(derived);
        },
      );
    } catch (error) {
      failDerivation(error);
    }
  });
}

async function sealEnvelope(
  kind: EnvelopeKind,
  secret: string,
  key: DatabaseKey,
  keyId: string,
  params: KdfParams,
): Promise<Envelope> {
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const derived = await deriveKey(secret, salt, params);
  try {
    const cipher = createCipheriv('aes-256-gcm', derived, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(associatedData(keyId, kind));
    const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
    return {
      salt: salt.toString('base64'),
      nonce: nonce.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
    };
  } finally {
    derived.fill(0);
  }
}

async function openEnvelope(
  kind: EnvelopeKind,
  secret: string,
  parsed: ParsedKeyFile,
): Promise<Buffer | null> {
  const envelope = parsed.envelopes[kind];
  const derived = await deriveKey(secret, envelope.salt, parsed.params);
  try {
    const decipher = createDecipheriv('aes-256-gcm', derived, envelope.nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(associatedData(parsed.keyId, kind));
    decipher.setAuthTag(envelope.tag);
    return Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]);
  } catch {
    return null;
  } finally {
    derived.fill(0);
  }
}

async function unlock(
  keyFile: unknown,
  kind: EnvelopeKind,
  secret: string | null,
): Promise<DatabaseKey> {
  const wrongSecret = new KeyFileError(
    kind === 'password' ? 'wrong-password' : 'wrong-recovery-code',
  );
  const parsed = parseKeyFile(keyFile);
  if (secret === null) throw wrongSecret;
  const plain = await openEnvelope(kind, secret, parsed);
  if (plain === null) throw wrongSecret;
  const key = parseDatabaseKey(new Uint8Array(plain));
  plain.fill(0);
  return key;
}

export function unlockWithPassword(keyFile: unknown, password: unknown): Promise<DatabaseKey> {
  const usable = typeof password === 'string' && password.length <= PASSWORD_INPUT_MAX_LENGTH;
  return unlock(keyFile, 'password', usable ? normalizePassword(password) : null);
}

export function unlockWithRecoveryCode(keyFile: unknown, code: unknown): Promise<DatabaseKey> {
  return unlock(keyFile, 'recovery', normalizeRecoveryCode(code));
}

function resolveSecrets(secrets: KeySecrets): { password: string; recoveryCode: string } {
  const password = checkNewPassword(secrets.password, secrets.password);
  if (!password.ok) throw new TypeError(password.errors[0]?.message);
  const recoveryCode = normalizeRecoveryCode(secrets.recoveryCode);
  if (recoveryCode === null) {
    throw new TypeError('El código de recuperación no tiene el formato esperado.');
  }
  return { password: password.value, recoveryCode };
}

function requireValidParams(params: KdfParams): void {
  if (!isValidKdfParams(params)) {
    throw new TypeError('Los parámetros de derivación están fuera de los límites permitidos.');
  }
}

async function buildKeyFile(
  key: DatabaseKey,
  keyId: string,
  secrets: KeySecrets,
  params: KdfParams,
): Promise<KeyFile> {
  requireValidParams(params);
  const { password, recoveryCode } = resolveSecrets(secrets);
  const [passwordEnvelope, recoveryEnvelope] = await Promise.all([
    sealEnvelope('password', password, key, keyId, params),
    sealEnvelope('recovery', recoveryCode, key, keyId, params),
  ]);
  return {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    keyId,
    kdf: { algorithm: 'scrypt', N: params.N, r: params.r, p: params.p },
    envelopes: { password: passwordEnvelope, recovery: recoveryEnvelope },
  };
}

export async function createKeyMaterial(
  secrets: KeySecrets,
  params: KdfParams = PRODUCTION_KDF_PARAMS,
): Promise<KeyMaterial> {
  const key = parseDatabaseKey(new Uint8Array(randomBytes(DATABASE_KEY_BYTES)));
  const keyId = randomBytes(KEY_ID_BYTES).toString('base64');
  return { key, keyFile: await buildKeyFile(key, keyId, secrets, params) };
}

export async function rewrapKey(
  key: DatabaseKey,
  keyId: string,
  secrets: KeySecrets,
  params: KdfParams = PRODUCTION_KDF_PARAMS,
): Promise<KeyFile> {
  if (decodeBase64(keyId, KEY_ID_BYTES) === null) {
    throw new TypeError('El identificador de la clave no tiene el formato esperado.');
  }
  return await buildKeyFile(parseDatabaseKey(key), keyId, secrets, params);
}

export function readKeyFile(path: string): KeyFile {
  let raw: Buffer;
  try {
    raw = readFileSync(path);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    if (!missing) logError('security', 'key-file-unreadable', error);
    throw new KeyFileError(missing ? 'key-file-missing' : 'key-file-unreadable');
  }
  try {
    if (raw.length > KEY_FILE_MAX_BYTES) throw damaged();
    const parsedJson: unknown = JSON.parse(raw.toString('utf8'));
    parseKeyFile(parsedJson);
    return parsedJson as KeyFile;
  } catch (error) {
    const failure = error instanceof KeyFileError ? error : damaged();
    logError('security', failure.kind, error);
    throw failure;
  }
}

function removePartialFile(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch (error) {
    logError('security', 'key-file-write-failed', error);
    throw new KeyFileError('key-file-write-failed');
  }
}

export function writeKeyFile(path: string, keyFile: KeyFile): void {
  const temporaryPath = `${path}.parcial`;
  try {
    writeFileSync(temporaryPath, JSON.stringify(keyFile, null, 2), { flush: true });
    renameSync(temporaryPath, path);
  } catch (error) {
    logError('security', 'key-file-write-failed', error);
    removePartialFile(temporaryPath);
    throw new KeyFileError('key-file-write-failed');
  }
}
