import { scrypt } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DATABASE_KEY_BYTES,
  type DatabaseKey,
  InvalidDatabaseKeyError,
} from '../src/main/db/database-key';
import {
  createKeyMaterial,
  type KdfParams,
  type KeyFile,
  KeyFileError,
  type KeyFileErrorKind,
  type KeyMaterial,
  PRODUCTION_KDF_PARAMS,
  readKeyFile,
  rewrapKey,
  unlockWithPassword,
  unlockWithRecoveryCode,
  writeKeyFile,
} from '../src/main/security/key-file';
import { generateRecoveryCode } from '../src/main/security/recovery-code';
import { RECOVERY_CODE_ALPHABET } from '../src/shared/rules/password';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, scrypt: vi.fn(actual.scrypt) };
});

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, writeFileSync: vi.fn(actual.writeFileSync) };
});

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'clave-de-prueba-uno';
const OTHER_PASSWORD = 'clave-de-prueba-dos';
const RECOVERY_CODE = 'K7QD-9MXR-2HTB-ZV4N-0W5P';
const OTHER_RECOVERY_CODE = 'A1B2-C3D4-E5F6-G7H8-J9KM';
const CODE_AS_PASSWORD = 'K7QD9MXR2HTBZV4N0W5P';

const SECRETS = { password: PASSWORD, recoveryCode: RECOVERY_CODE };

let workFolder: string;
let shared: KeyMaterial;

beforeAll(async () => {
  shared = await createKeyMaterial(SECRETS, SMALL_PARAMS);
});

beforeEach(() => {
  workFolder = mkdtempSync(join(tmpdir(), 'key-file-'));
  vi.mocked(scrypt).mockClear();
});

afterEach(() => {
  rmSync(workFolder, { recursive: true, force: true });
});

afterAll(() => {
  vi.restoreAllMocks();
});

const cloneKeyFile = (): KeyFile => structuredClone(shared.keyFile);

const flipFirstByte = (encoded: string): string => {
  const bytes = Buffer.from(encoded, 'base64');
  bytes[0] = (bytes[0] ?? 0) ^ 1;
  return bytes.toString('base64');
};

const keyFilePath = () => join(workFolder, 'datos.db.clave');

async function failureKindOf(action: () => Promise<unknown> | unknown): Promise<string> {
  try {
    await action();
  } catch (error) {
    if (error instanceof KeyFileError) return error.kind;
    throw error;
  }
  return 'no-error';
}

const sameBytes = (first: Uint8Array, second: Uint8Array) =>
  Buffer.from(first).equals(Buffer.from(second));

describe('caso normal', () => {
  it('abre con la contraseña y con el código y devuelve la misma clave de 32 bytes', async () => {
    writeKeyFile(keyFilePath(), shared.keyFile);
    const stored = readKeyFile(keyFilePath());
    const byPassword = await unlockWithPassword(stored, PASSWORD);
    const byCode = await unlockWithRecoveryCode(stored, RECOVERY_CODE);
    expect(byPassword.byteLength).toBe(DATABASE_KEY_BYTES);
    expect(sameBytes(byPassword, shared.key)).toBe(true);
    expect(sameBytes(byCode, shared.key)).toBe(true);
  });

  it('dos archivos con los mismos datos tienen claves, sales, nonces y keyId distintos', async () => {
    const other = await createKeyMaterial(SECRETS, SMALL_PARAMS);
    expect(sameBytes(other.key, shared.key)).toBe(false);
    expect(other.keyFile.keyId).not.toBe(shared.keyFile.keyId);
    for (const kind of ['password', 'recovery'] as const) {
      expect(other.keyFile.envelopes[kind].salt).not.toBe(shared.keyFile.envelopes[kind].salt);
      expect(other.keyFile.envelopes[kind].nonce).not.toBe(shared.keyFile.envelopes[kind].nonce);
    }
  });

  it('el archivo guarda la versión, el formato y los parámetros de derivación', () => {
    expect(shared.keyFile).toMatchObject({
      format: 'coachdesk-key',
      version: 1,
      kdf: { algorithm: 'scrypt', ...SMALL_PARAMS },
    });
  });

  it('rewrapKey conserva la clave y el keyId y deja de abrir con los secretos viejos', async () => {
    const rewrapped = await rewrapKey(
      shared.key,
      shared.keyFile.keyId,
      { password: OTHER_PASSWORD, recoveryCode: OTHER_RECOVERY_CODE },
      SMALL_PARAMS,
    );
    expect(rewrapped.keyId).toBe(shared.keyFile.keyId);
    expect(rewrapped.envelopes.password.salt).not.toBe(shared.keyFile.envelopes.password.salt);
    expect(rewrapped.envelopes.recovery.nonce).not.toBe(shared.keyFile.envelopes.recovery.nonce);
    expect(await failureKindOf(() => unlockWithPassword(rewrapped, PASSWORD))).toBe(
      'wrong-password',
    );
    expect(await failureKindOf(() => unlockWithRecoveryCode(rewrapped, RECOVERY_CODE))).toBe(
      'wrong-recovery-code',
    );
    const byPassword = await unlockWithPassword(rewrapped, OTHER_PASSWORD);
    const byCode = await unlockWithRecoveryCode(rewrapped, OTHER_RECOVERY_CODE);
    expect(sameBytes(byPassword, shared.key)).toBe(true);
    expect(sameBytes(byCode, shared.key)).toBe(true);
  });

  it('el código generado tiene 20 caracteres del alfabeto en 5 grupos de 4', () => {
    expect(generateRecoveryCode()).toMatch(
      new RegExp(`^([${RECOVERY_CODE_ALPHABET}]{4}-){4}[${RECOVERY_CODE_ALPHABET}]{4}$`),
    );
  });

  it('1000 códigos no se repiten y usan todos los caracteres del alfabeto', () => {
    const codes = new Set<string>();
    const used = new Set<string>();
    for (let index = 0; index < 1000; index += 1) {
      const code = generateRecoveryCode();
      codes.add(code);
      for (const character of code.replaceAll('-', '')) used.add(character);
    }
    expect(codes.size).toBe(1000);
    expect([...used].sort().join('')).toBe([...RECOVERY_CODE_ALPHABET].sort().join(''));
  });

  it('acepta el código en minúsculas, con espacios, sin guiones y con letras confundibles', async () => {
    const variants = [
      'k7qd 9mxr 2htb zv4n 0w5p',
      'k7qd9mxr2htbzv4n0w5p',
      'K7QD-9MXR-2HTB-ZV4N-OW5P',
    ];
    for (const variant of variants) {
      const key = await unlockWithRecoveryCode(shared.keyFile, variant);
      expect(sameBytes(key, shared.key)).toBe(true);
    }
  });

  it('una contraseña con tildes abre igual en forma compuesta y descompuesta', async () => {
    const composed = 'canción-ñandú-2026';
    const material = await createKeyMaterial(
      { password: composed.normalize('NFD'), recoveryCode: RECOVERY_CODE },
      SMALL_PARAMS,
    );
    const byComposed = await unlockWithPassword(material.keyFile, composed.normalize('NFC'));
    const byDecomposed = await unlockWithPassword(material.keyFile, composed.normalize('NFD'));
    expect(sameBytes(byComposed, material.key)).toBe(true);
    expect(sameBytes(byDecomposed, material.key)).toBe(true);
  });

  it('writeKeyFile reemplaza un archivo existente de una vez y no deja .parcial', () => {
    writeFileSync(keyFilePath(), 'contenido anterior');
    writeKeyFile(keyFilePath(), shared.keyFile);
    expect(readKeyFile(keyFilePath())).toEqual(shared.keyFile);
    expect(existsSync(`${keyFilePath()}.parcial`)).toBe(false);
  });

  it('ni la clave, ni la contraseña, ni el código están en los bytes del archivo', () => {
    writeKeyFile(keyFilePath(), shared.keyFile);
    const bytes = readFileSync(keyFilePath());
    const text = bytes.toString('utf8');
    const forbidden = [
      Buffer.from(shared.key).toString('hex'),
      Buffer.from(shared.key).toString('base64'),
      PASSWORD,
      RECOVERY_CODE,
      RECOVERY_CODE.replaceAll('-', ''),
    ];
    for (const secret of forbidden) expect(text).not.toContain(secret);
    expect(bytes.includes(Buffer.from(shared.key))).toBe(false);
  });
});

describe('dato inválido o faltante', () => {
  it('una contraseña equivocada, aunque casi igual, es wrong-password', async () => {
    for (const attempt of [`${PASSWORD} `, PASSWORD.toUpperCase(), 'otra-cosa-muy-distinta', '']) {
      expect(await failureKindOf(() => unlockWithPassword(shared.keyFile, attempt))).toBe(
        'wrong-password',
      );
    }
  });

  it('un código equivocado es wrong-recovery-code', async () => {
    expect(
      await failureKindOf(() => unlockWithRecoveryCode(shared.keyFile, OTHER_RECOVERY_CODE)),
    ).toBe('wrong-recovery-code');
  });

  it('el código en el lugar de la contraseña y al revés no abren', async () => {
    expect(await failureKindOf(() => unlockWithPassword(shared.keyFile, RECOVERY_CODE))).toBe(
      'wrong-password',
    );
    expect(await failureKindOf(() => unlockWithRecoveryCode(shared.keyFile, PASSWORD))).toBe(
      'wrong-recovery-code',
    );
  });

  it.each([
    ['con una U', 'K7QD-9MXR-2HTB-ZV4N-UW5P'],
    ['más corto', 'K7QD-9MXR'],
    ['más largo', 'K7QD-9MXR-2HTB-ZV4N-0W5P-AAAA'],
    ['vacío', ''],
    ['que no es texto', 42],
  ])('un código %s falla sin derivar nada', async (_label, code) => {
    expect(await failureKindOf(() => unlockWithRecoveryCode(shared.keyFile, code))).toBe(
      'wrong-recovery-code',
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it.each([
    ['que no es texto', 42],
    ['enorme', 'a'.repeat(100_000)],
  ])('una contraseña %s falla sin derivar nada', async (_label, password) => {
    expect(await failureKindOf(() => unlockWithPassword(shared.keyFile, password))).toBe(
      'wrong-password',
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it('un archivo que no es JSON es key-file-damaged', () => {
    writeFileSync(keyFilePath(), 'esto no es json {');
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({ kind: 'key-file-damaged' }),
    );
  });

  it('un archivo enorme es key-file-damaged', () => {
    writeFileSync(keyFilePath(), ' '.repeat(100_000));
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({ kind: 'key-file-damaged' }),
    );
  });

  it('un archivo que no existe es key-file-missing', () => {
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({ kind: 'key-file-missing' }),
    );
  });

  const envelopesOf = (file: Record<string, unknown>) => file.envelopes as Record<string, unknown>;
  const envelopeOf = (file: Record<string, unknown>, kind: string) =>
    envelopesOf(file)[kind] as Record<string, unknown>;

  const damages: [string, (file: Record<string, unknown>) => void][] = [
    ['sin formato', (file) => delete file.format],
    ['con otro formato', (file) => (file.format = 'otro')],
    ['sin versión', (file) => delete file.version],
    ['con versión de otro tipo', (file) => (file.version = '1')],
    ['sin keyId', (file) => delete file.keyId],
    ['con keyId de otro largo', (file) => (file.keyId = 'AAAA')],
    ['sin kdf', (file) => delete file.kdf],
    ['con otro algoritmo', (file) => (file.kdf = { algorithm: 'pbkdf2', N: 1024, r: 8, p: 1 })],
    [
      'con N fuera de límites (2^30)',
      (file) => (file.kdf = { algorithm: 'scrypt', N: 2 ** 30, r: 8, p: 1 }),
    ],
    [
      'con N que no es potencia de 2',
      (file) => (file.kdf = { algorithm: 'scrypt', N: 3000, r: 8, p: 1 }),
    ],
    [
      'con N por debajo del mínimo',
      (file) => (file.kdf = { algorithm: 'scrypt', N: 512, r: 8, p: 1 }),
    ],
    [
      'con r fuera de límites',
      (file) => (file.kdf = { algorithm: 'scrypt', N: 1024, r: 1000, p: 1 }),
    ],
    [
      'con p fuera de límites',
      (file) => (file.kdf = { algorithm: 'scrypt', N: 1024, r: 8, p: 100 }),
    ],
    ['con N de otro tipo', (file) => (file.kdf = { algorithm: 'scrypt', N: '1024', r: 8, p: 1 })],
    ['sin sobres', (file) => delete file.envelopes],
    ['sin el sobre de la contraseña', (file) => delete envelopesOf(file).password],
    ['con un sobre que no es objeto', (file) => (envelopesOf(file).recovery = 'x')],
    ['con sal de otro largo', (file) => (envelopeOf(file, 'password').salt = 'AAAA')],
    ['con nonce de otro tipo', (file) => (envelopeOf(file, 'password').nonce = 7)],
    [
      'con texto cifrado de otro largo',
      (file) => (envelopeOf(file, 'recovery').ciphertext = 'AAAA'),
    ],
    ['sin etiqueta', (file) => delete envelopeOf(file, 'recovery').tag],
    ['con base64 inválido', (file) => (envelopeOf(file, 'password').tag = '!'.repeat(22))],
  ];

  it.each(damages)('un archivo %s es key-file-damaged y no deriva nada', async (_label, damage) => {
    const file = cloneKeyFile() as unknown as Record<string, unknown>;
    damage(file);
    writeFileSync(keyFilePath(), JSON.stringify(file));
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({ kind: 'key-file-damaged' }),
    );
    expect(await failureKindOf(() => unlockWithPassword(file, PASSWORD))).toBe('key-file-damaged');
    expect(await failureKindOf(() => unlockWithRecoveryCode(file, RECOVERY_CODE))).toBe(
      'key-file-damaged',
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it.each([[2], [99], [0]])('la versión %i es key-file-unsupported-version', async (version) => {
    const file = { ...cloneKeyFile(), version };
    writeFileSync(keyFilePath(), JSON.stringify(file));
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({ kind: 'key-file-unsupported-version' }),
    );
    expect(await failureKindOf(() => unlockWithPassword(file, PASSWORD))).toBe(
      'key-file-unsupported-version',
    );
  });

  it.each(['salt', 'nonce', 'ciphertext', 'tag'] as const)(
    'un byte cambiado en %s del sobre de la contraseña lo hace fallar y el otro sigue abriendo',
    async (field) => {
      const file = cloneKeyFile();
      file.envelopes.password[field] = flipFirstByte(file.envelopes.password[field]);
      expect(await failureKindOf(() => unlockWithPassword(file, PASSWORD))).toBe('wrong-password');
      const key = await unlockWithRecoveryCode(file, RECOVERY_CODE);
      expect(sameBytes(key, shared.key)).toBe(true);
    },
  );

  it.each(['salt', 'nonce', 'ciphertext', 'tag'] as const)(
    'un byte cambiado en %s del sobre del código lo hace fallar y el otro sigue abriendo',
    async (field) => {
      const file = cloneKeyFile();
      file.envelopes.recovery[field] = flipFirstByte(file.envelopes.recovery[field]);
      expect(await failureKindOf(() => unlockWithRecoveryCode(file, RECOVERY_CODE))).toBe(
        'wrong-recovery-code',
      );
      const key = await unlockWithPassword(file, PASSWORD);
      expect(sameBytes(key, shared.key)).toBe(true);
    },
  );

  it('un keyId cambiado hace fallar los dos sobres', async () => {
    const file = cloneKeyFile();
    file.keyId = flipFirstByte(file.keyId);
    expect(await failureKindOf(() => unlockWithPassword(file, PASSWORD))).toBe('wrong-password');
    expect(await failureKindOf(() => unlockWithRecoveryCode(file, RECOVERY_CODE))).toBe(
      'wrong-recovery-code',
    );
  });

  it('los sobres intercambiados fallan aunque la contraseña sea el mismo texto que el código', async () => {
    const material = await createKeyMaterial(
      { password: CODE_AS_PASSWORD, recoveryCode: RECOVERY_CODE },
      SMALL_PARAMS,
    );
    const byPassword = await unlockWithPassword(material.keyFile, CODE_AS_PASSWORD);
    expect(sameBytes(byPassword, material.key)).toBe(true);

    const swapped = structuredClone(material.keyFile);
    swapped.envelopes = {
      password: material.keyFile.envelopes.recovery,
      recovery: material.keyFile.envelopes.password,
    };
    expect(await failureKindOf(() => unlockWithPassword(swapped, CODE_AS_PASSWORD))).toBe(
      'wrong-password',
    );
    expect(await failureKindOf(() => unlockWithRecoveryCode(swapped, RECOVERY_CODE))).toBe(
      'wrong-recovery-code',
    );
  });

  it('un sobre copiado de otro archivo con los mismos secretos falla por su keyId', async () => {
    const other = await createKeyMaterial(SECRETS, SMALL_PARAMS);
    const mixed = cloneKeyFile();
    mixed.envelopes.password = other.keyFile.envelopes.password;
    expect(await failureKindOf(() => unlockWithPassword(mixed, PASSWORD))).toBe('wrong-password');
    const key = await unlockWithRecoveryCode(mixed, RECOVERY_CODE);
    expect(sameBytes(key, shared.key)).toBe(true);
  });

  it('createKeyMaterial rechaza una contraseña corta, un código mal formado y parámetros fuera de límites', async () => {
    await expect(
      createKeyMaterial({ password: 'corta', recoveryCode: RECOVERY_CODE }, SMALL_PARAMS),
    ).rejects.toThrowError(TypeError);
    await expect(
      createKeyMaterial({ password: PASSWORD, recoveryCode: 'no-es-un-codigo' }, SMALL_PARAMS),
    ).rejects.toThrowError(TypeError);
    await expect(createKeyMaterial(SECRETS, { N: 2 ** 30, r: 8, p: 1 })).rejects.toThrowError(
      TypeError,
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it('rewrapKey rechaza un keyId mal formado con una promesa rechazada', async () => {
    let pending: Promise<unknown> | undefined;
    expect(() => {
      pending = rewrapKey(shared.key, 'AAAA', SECRETS, SMALL_PARAMS);
    }).not.toThrow();
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toThrowError(
      new TypeError('El identificador de la clave no tiene el formato esperado.'),
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it('rewrapKey rechaza una clave de largo incorrecto con una promesa rechazada', async () => {
    const shortKey = new Uint8Array(DATABASE_KEY_BYTES - 1) as DatabaseKey;
    let pending: Promise<unknown> | undefined;
    expect(() => {
      pending = rewrapKey(shortKey, shared.keyFile.keyId, SECRETS, SMALL_PARAMS);
    }).not.toThrow();
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toThrowError(InvalidDatabaseKeyError);
    expect(scrypt).not.toHaveBeenCalled();
  });

  it('rewrapKey rechaza parámetros inválidos con una promesa rechazada', async () => {
    let pending: Promise<unknown> | undefined;
    expect(() => {
      pending = rewrapKey(shared.key, shared.keyFile.keyId, SECRETS, { N: 2 ** 30, r: 8, p: 1 });
    }).not.toThrow();
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toThrowError(
      new TypeError('Los parámetros de derivación están fuera de los límites permitidos.'),
    );
    expect(scrypt).not.toHaveBeenCalled();
  });

  it('ningún error contiene la clave, la contraseña o el código', async () => {
    const errors: unknown[] = [];
    const collect = async (action: () => Promise<unknown> | unknown) => {
      try {
        await action();
      } catch (error) {
        errors.push(error);
      }
    };
    await collect(() => unlockWithPassword(shared.keyFile, 'contraseña-secreta-equivocada'));
    await collect(() => unlockWithRecoveryCode(shared.keyFile, OTHER_RECOVERY_CODE));
    await collect(() => unlockWithPassword({ nada: true }, PASSWORD));
    await collect(() => createKeyMaterial({ password: 'corta', recoveryCode: RECOVERY_CODE }));
    await collect(() => readKeyFile(join(workFolder, 'no-existe')));
    const serialized = errors
      .map((error) => {
        const value = error as Error;
        return JSON.stringify({
          message: value.message,
          name: value.name,
          cause: value.cause,
          own: Object.getOwnPropertyNames(value).map((name) => String(Reflect.get(value, name))),
        });
      })
      .join('\n');
    for (const secret of [
      'contraseña-secreta-equivocada',
      PASSWORD,
      OTHER_RECOVERY_CODE,
      RECOVERY_CODE,
      Buffer.from(shared.key).toString('hex'),
      workFolder,
    ]) {
      expect(serialized).not.toContain(secret);
    }
    for (const error of errors) expect((error as Error).cause).toBeUndefined();
  });
});

describe('servicio externo caído', () => {
  const expectWriteFailure = (path: string, keyFile: KeyFile) => {
    try {
      writeKeyFile(path, keyFile);
    } catch (error) {
      expect(error).toBeInstanceOf(KeyFileError);
      expect((error as KeyFileError).kind satisfies KeyFileErrorKind).toBe('key-file-write-failed');
      expect((error as Error).cause).toBeUndefined();
      expect((error as Error).message).not.toContain(workFolder);
      return;
    }
    throw new Error('writeKeyFile no falló');
  };

  it('una carpeta que no se puede escribir da key-file-write-failed y no deja .parcial', () => {
    const path = join(workFolder, 'no-existe', 'datos.db.clave');
    expectWriteFailure(path, shared.keyFile);
    expect(existsSync(`${path}.parcial`)).toBe(false);
  });

  it('un destino tomado deja el archivo anterior intacto y sin .parcial', () => {
    const path = keyFilePath();
    mkdirSync(path);
    writeFileSync(join(path, 'ocupado.txt'), 'x');
    expectWriteFailure(path, shared.keyFile);
    expect(existsSync(`${path}.parcial`)).toBe(false);
    expect(existsSync(join(path, 'ocupado.txt'))).toBe(true);
  });

  it('un disco lleno a mitad de la escritura deja el archivo anterior con los mismos bytes', async () => {
    const actualFs = await vi.importActual<typeof import('node:fs')>('node:fs');
    const path = keyFilePath();
    writeKeyFile(path, shared.keyFile);
    const before = readFileSync(path);
    const another = await createKeyMaterial(SECRETS, SMALL_PARAMS);

    vi.mocked(writeFileSync).mockImplementationOnce((target, _data, options) => {
      actualFs.writeFileSync(target, '{"format":"coachdesk-key","ver', options);
      throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
    });
    expectWriteFailure(path, another.keyFile);

    expect(readFileSync(path).equals(before)).toBe(true);
    expect(existsSync(`${path}.parcial`)).toBe(false);
  });

  it('un .parcial de un intento cortado lo reemplaza la siguiente escritura', () => {
    const path = keyFilePath();
    writeFileSync(`${path}.parcial`, 'resto de un intento cortado');
    writeKeyFile(path, shared.keyFile);
    expect(readKeyFile(path)).toEqual(shared.keyFile);
    expect(existsSync(`${path}.parcial`)).toBe(false);
  });

  it('un archivo que no se puede leer da key-file-unreadable y no key-file-damaged', () => {
    mkdirSync(keyFilePath());
    expect(() => readKeyFile(keyFilePath())).toThrowError(
      expect.objectContaining({
        kind: 'key-file-unreadable',
        message: 'No se pudo leer el archivo de clave.',
      }),
    );
  });

  it('si la derivación falla por memoria da key-derivation-failed sin la contraseña', async () => {
    const heavy = cloneKeyFile();
    heavy.kdf = { algorithm: 'scrypt', N: 2 ** 20, r: 8, p: 1 };
    try {
      await unlockWithPassword(heavy, PASSWORD);
    } catch (error) {
      expect(error).toBeInstanceOf(KeyFileError);
      expect((error as KeyFileError).kind).toBe('key-derivation-failed');
      expect((error as Error).message).not.toContain(PASSWORD);
      expect((error as Error).cause).toBeUndefined();
      return;
    }
    throw new Error('la derivación no falló');
  });
});

describe('parámetros de producción', () => {
  it('son N = 2^17, r = 8, p = 1 y no se pueden modificar', () => {
    expect(PRODUCTION_KDF_PARAMS).toEqual({ N: 131072, r: 8, p: 1 });
    expect(Object.isFrozen(PRODUCTION_KDF_PARAMS)).toBe(true);
  });

  it('sin argumento se crea con los parámetros de producción y mide el tiempo de abrir', async () => {
    const createdAt = performance.now();
    const material = await createKeyMaterial(SECRETS);
    const createMs = performance.now() - createdAt;
    expect(material.keyFile.kdf).toEqual({ algorithm: 'scrypt', ...PRODUCTION_KDF_PARAMS });

    const passwordStart = performance.now();
    const byPassword = await unlockWithPassword(material.keyFile, PASSWORD);
    const passwordMs = performance.now() - passwordStart;

    const codeStart = performance.now();
    const byCode = await unlockWithRecoveryCode(material.keyFile, RECOVERY_CODE);
    const codeMs = performance.now() - codeStart;

    console.info(
      `scrypt de producción: crear (2 sobres en paralelo) ${Math.round(createMs)} ms; abrir con contraseña ${Math.round(passwordMs)} ms; abrir con código ${Math.round(codeMs)} ms`,
    );
    expect(sameBytes(byPassword, material.key)).toBe(true);
    expect(sameBytes(byCode, material.key)).toBe(true);
    const key: DatabaseKey = byPassword;
    expect(key.byteLength).toBe(DATABASE_KEY_BYTES);
    expect(passwordMs).toBeLessThan(5000);
  }, 60_000);
});
