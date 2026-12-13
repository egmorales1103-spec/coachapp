import { scrypt } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WrongKeyOrCorruptError } from '../src/main/db/database-key';
import { isPlainSqliteFile } from '../src/main/db/file-header';
import type { Migration } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import type { KdfParams } from '../src/main/security/key-file';
import { SecuritySession, type UnlockedSession } from '../src/main/security/session';
import type { SecurityError, SecurityErrorCode } from '../src/shared/security';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, scrypt: vi.fn(actual.scrypt) };
});

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'clave-de-prueba-uno';
const NEW_PASSWORD = 'clave-de-prueba-dos';
const WRONG_PASSWORD = 'contrasena-incorrecta';
const INVENTED_NAME = 'Zulema Pruebalandia';

let folder: string;
let folders: string[];
let opened: AppDatabase[];

beforeEach(() => {
  folders = [];
  opened = [];
  folder = makeFolder();
  vi.mocked(scrypt).mockClear();
});

afterEach(() => {
  for (const db of opened) if (db.open) db.close();
  for (const created of folders) rmSync(created, { recursive: true, force: true });
});

function makeFolder(): string {
  const created = mkdtempSync(join(tmpdir(), 'coachapp-sesion-'));
  folders.push(created);
  return created;
}

function newSession(
  inFolder = folder,
  overrides: { now?: () => number; migrations?: readonly Migration[] } = {},
): SecuritySession {
  return new SecuritySession({
    folder: inFolder,
    isDevelopment: true,
    kdfParams: SMALL_PARAMS,
    ...overrides,
  });
}

function track(session: UnlockedSession): UnlockedSession {
  opened.push(session.db);
  return session;
}

function secrets(password: string, code: string) {
  return { password, passwordRepeat: password, recoveryCodeConfirmation: code };
}

async function install(
  inFolder = folder,
  password = PASSWORD,
): Promise<{ recoveryCode: string; session: UnlockedSession }> {
  const session = newSession(inFolder);
  const { recoveryCode } = await session.startCreation();
  const unlocked = track(await session.completeCreation(secrets(password, recoveryCode)));
  return { recoveryCode, session: unlocked };
}

function insertContact(db: AppDatabase): void {
  db.prepare("INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', '2026-12-12')").run(
    INVENTED_NAME,
  );
}

const contactNames = (db: AppDatabase): string[] =>
  db.prepare('SELECT name FROM contacts').pluck().all() as string[];

async function errorOf(promise: Promise<unknown> | (() => unknown)): Promise<unknown> {
  try {
    await (typeof promise === 'function' ? promise() : promise);
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no hubo ninguno.');
}

async function codeOf(promise: Promise<unknown> | (() => unknown)): Promise<SecurityErrorCode> {
  return ((await errorOf(promise)) as SecurityError).code;
}

function everythingAbout(error: unknown): string {
  const seen: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    seen.push(JSON.stringify(current, Object.getOwnPropertyNames(current)));
    current = current.cause;
  }
  return seen.join('\n');
}

const keyFilePath = (inFolder = folder) => join(inFolder, 'datos.db.clave');
const dataPath = (inFolder = folder) => join(inFolder, 'datos.db');

describe('creating with a new database', () => {
  it('creates an encrypted database and a key file, and opens with the password', async () => {
    const { session } = await install();
    insertContact(session.db);
    session.db.close();

    expect(existsSync(keyFilePath())).toBe(true);
    expect(isPlainSqliteFile(dataPath())).toBe(false);
    expect(readFileSync(dataPath()).includes(Buffer.from(INVENTED_NAME))).toBe(false);

    const reopened = newSession();
    expect(reopened.getState()).toEqual({
      status: 'unlock',
      encryptionPending: false,
      waitSeconds: 0,
    });
    const unlocked = track(await reopened.unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual([INVENTED_NAME]);
    expect(unlocked.keyFilePath).toBe(keyFilePath());
  });

  it('rejects creating again once the key file exists', async () => {
    const { session } = await install();
    session.db.close();
    const again = newSession();
    expect(await codeOf(() => again.startCreation())).toBe('wrong-state');
  });

  it('rejects an unlock when there is nothing to unlock', async () => {
    expect(await codeOf(newSession().unlock({ password: PASSWORD }))).toBe('wrong-state');
  });

  it('says already-unlocked on a second unlock of the same session', async () => {
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    track(await session.completeCreation(secrets(PASSWORD, recoveryCode)));
    expect(await codeOf(session.unlock({ password: PASSWORD }))).toBe('already-unlocked');
  });

  it('refuses to protect existing plain data and leaves it untouched', async () => {
    openDatabase(dataPath(), MIGRATIONS, { isDevelopment: true }).close();
    const before = readFileSync(dataPath());
    const session = newSession();
    expect(session.getState().status).toBe('protect-existing');
    expect(await codeOf(() => session.startCreation())).toBe('wrong-state');
    expect(readFileSync(dataPath()).equals(before)).toBe(true);
    expect(existsSync(keyFilePath())).toBe(false);
  });

  it('refuses to unlock when plain data is waiting to be encrypted and leaves it untouched', async () => {
    const source = makeFolder();
    const { session } = await install(source);
    session.db.close();
    openDatabase(dataPath(), MIGRATIONS, { isDevelopment: true }).close();
    writeFileSync(keyFilePath(), readFileSync(keyFilePath(source)));
    const before = readFileSync(dataPath());
    const target = newSession();
    expect(target.getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
    expect(await codeOf(target.unlock({ password: PASSWORD }))).toBe('wrong-state');
    expect(readFileSync(dataPath()).equals(before)).toBe(true);
  });
});

describe('invalid or missing data when creating', () => {
  it('needs startCreation first', async () => {
    const session = newSession();
    expect(
      await codeOf(session.completeCreation(secrets(PASSWORD, 'AAAA-AAAA-AAAA-AAAA-AAAA'))),
    ).toBe('creation-not-started');
    expect(existsSync(keyFilePath())).toBe(false);
  });

  it.each([
    ['short password', secrets('corta', ''), 'password-too-short'],
    ['blank password', secrets(' '.repeat(12), ''), 'password-blank'],
    ['long password', secrets('x'.repeat(129), ''), 'password-too-long'],
  ])('rejects a %s without writing anything', async (_name, input, code) => {
    const session = newSession();
    await session.startCreation();
    expect(await codeOf(session.completeCreation(input))).toBe(code);
    expect(existsSync(keyFilePath())).toBe(false);
    expect(existsSync(dataPath())).toBe(false);
  });

  it('rejects a repeat that differs', async () => {
    const session = newSession();
    await session.startCreation();
    const input = { ...secrets(PASSWORD, ''), passwordRepeat: `${PASSWORD}x` };
    expect(await codeOf(session.completeCreation(input))).toBe('password-mismatch');
  });

  it('rejects a code that is not the one shown and writes nothing', async () => {
    const session = newSession();
    await session.startCreation();
    const other = (await newSession().startCreation()).recoveryCode;
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, other)))).toBe(
      'recovery-code-mismatch',
    );
    expect(existsSync(keyFilePath())).toBe(false);
    expect(existsSync(dataPath())).toBe(false);
  });

  it.each([
    undefined,
    null,
    'texto',
    [],
    {},
    { password: PASSWORD },
    { ...secrets(PASSWORD, 'x'), extra: 'y' },
    { ...secrets(PASSWORD, 'x'), passwordRepeat: 5 },
  ])('rejects a malformed input %#', async (input) => {
    const session = newSession();
    await session.startCreation();
    expect(await codeOf(session.completeCreation(input))).toBe('invalid-input');
    expect(vi.mocked(scrypt)).not.toHaveBeenCalled();
  });

  it('replaces the pending code when startCreation is called again', async () => {
    const session = newSession();
    const first = (await session.startCreation()).recoveryCode;
    const second = (await session.startCreation()).recoveryCode;
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, first)))).toBe(
      'recovery-code-mismatch',
    );
    track(await session.completeCreation(secrets(PASSWORD, second)));
  });

  it('rejects two creations at the same time', async () => {
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    const results = await Promise.allSettled([
      session.completeCreation(secrets(PASSWORD, recoveryCode)),
      session.completeCreation(secrets(PASSWORD, recoveryCode)),
    ]);
    for (const result of results) {
      if (result.status === 'fulfilled') track(result.value);
    }
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('unlocking', () => {
  it('rejects a wrong password and malformed inputs without deriving anything', async () => {
    const { session } = await install();
    session.db.close();
    const locked = newSession();
    expect(await codeOf(locked.unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    vi.mocked(scrypt).mockClear();
    for (const input of [undefined, null, {}, { password: 5 }, { password: 'a', extra: 1 }]) {
      expect(await codeOf(() => locked.unlock(input))).toBe('invalid-input');
    }
    expect(vi.mocked(scrypt)).not.toHaveBeenCalled();
    expect(locked.getState().waitSeconds).toBe(0);
  });

  it('reports a damaged key file and leaves both files as they were', async () => {
    writeFileSync(keyFilePath(), 'esto no es JSON');
    writeFileSync(dataPath(), Buffer.alloc(4096, 7));
    const keyBefore = readFileSync(keyFilePath());
    const dataBefore = readFileSync(dataPath());
    expect(await codeOf(newSession().unlock({ password: PASSWORD }))).toBe('key-file-damaged');
    expect(readFileSync(keyFilePath()).equals(keyBefore)).toBe(true);
    expect(readFileSync(dataPath()).equals(dataBefore)).toBe(true);
  });

  it('stops with a wrong-key error when the key file belongs to another installation', async () => {
    const other = makeFolder();
    const first = await install();
    first.session.db.close();
    const second = await install(other, NEW_PASSWORD);
    second.session.db.close();
    writeFileSync(keyFilePath(), readFileSync(keyFilePath(other)));
    const keyBefore = readFileSync(keyFilePath());
    const dataBefore = readFileSync(dataPath());
    const error = await errorOf(newSession().unlock({ password: NEW_PASSWORD }));
    expect(error).toBeInstanceOf(WrongKeyOrCorruptError);
    expect(readFileSync(keyFilePath()).equals(keyBefore)).toBe(true);
    expect(readFileSync(dataPath()).equals(dataBefore)).toBe(true);
  });

  it('creates an empty encrypted database when there is a key file but no data', async () => {
    const { session } = await install();
    session.db.close();
    rmSync(dataPath());
    rmSync(`${dataPath()}-wal`, { force: true });
    rmSync(`${dataPath()}-shm`, { force: true });
    const locked = newSession();
    expect(locked.getState().status).toBe('unlock');
    const unlocked = track(await locked.unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual([]);
    expect(isPlainSqliteFile(dataPath())).toBe(false);
  });
});

describe('attempt limits through the session', () => {
  async function lockedSession(now: () => number): Promise<SecuritySession> {
    const { session } = await install();
    session.db.close();
    return newSession(folder, { now });
  }

  it('blocks even the right password after five failures and releases it after the wait', async () => {
    let current = 5_000_000;
    const locked = await lockedSession(() => current);
    for (let count = 0; count < 5; count += 1) {
      expect(await codeOf(locked.unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    }
    expect(locked.getState().waitSeconds).toBe(30);
    vi.mocked(scrypt).mockClear();
    const error = (await errorOf(locked.unlock({ password: PASSWORD }))) as SecurityError;
    expect(error.code).toBe('too-many-attempts');
    expect(error.waitSeconds).toBe(30);
    expect(error.message).toContain('30 segundos');
    expect(vi.mocked(scrypt)).not.toHaveBeenCalled();
    current += 30_000;
    track(await locked.unlock({ password: PASSWORD }));
  });

  it('counts passwords and recovery codes together', async () => {
    let current = 5_000_000;
    const locked = await lockedSession(() => current);
    for (let count = 0; count < 3; count += 1) {
      expect(await codeOf(locked.unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    }
    for (let count = 0; count < 2; count += 1) {
      expect(await codeOf(locked.startRecovery({ recoveryCode: 'AAAA-AAAA-AAAA-AAAA-AAAA' }))).toBe(
        'wrong-recovery-code',
      );
    }
    expect(await codeOf(locked.unlock({ password: PASSWORD }))).toBe('too-many-attempts');
    current += 30_000;
    track(await locked.unlock({ password: PASSWORD }));
  });

  it('does not let 100 parallel attempts skip the wait', async () => {
    const locked = await lockedSession(() => 5_000_000);
    vi.mocked(scrypt).mockClear();
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => locked.unlock({ password: WRONG_PASSWORD })),
    );
    const codes = results.map((result) =>
      result.status === 'rejected' ? (result.reason as SecurityError).code : 'opened',
    );
    expect(codes.filter((code) => code === 'wrong-password')).toHaveLength(5);
    expect(codes.filter((code) => code === 'too-many-attempts')).toHaveLength(95);
    expect(vi.mocked(scrypt)).toHaveBeenCalledTimes(5);
    expect(await codeOf(locked.unlock({ password: PASSWORD }))).toBe('too-many-attempts');
  });
});

describe('recovering with the code', () => {
  async function installedWithContact(): Promise<{ recoveryCode: string; keyId: string }> {
    const { recoveryCode, session } = await install();
    insertContact(session.db);
    session.db.close();
    const keyId = JSON.parse(readFileSync(keyFilePath(), 'utf8')).keyId as string;
    return { recoveryCode, keyId };
  }

  it('asks for new password and code, keeps the data and leaves no old envelope valid', async () => {
    const { recoveryCode, keyId } = await installedWithContact();
    const recovering = newSession();
    const { newRecoveryCode } = await recovering.startRecovery({ recoveryCode });
    expect(newRecoveryCode).not.toBe(recoveryCode);
    const unlocked = track(
      await recovering.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)),
    );
    expect(contactNames(unlocked.db)).toEqual([INVENTED_NAME]);
    unlocked.db.close();
    expect(JSON.parse(readFileSync(keyFilePath(), 'utf8')).keyId).toBe(keyId);

    expect(await codeOf(newSession().unlock({ password: PASSWORD }))).toBe('wrong-password');
    expect(await codeOf(newSession().startRecovery({ recoveryCode }))).toBe('wrong-recovery-code');
    const withNewPassword = track(await newSession().unlock({ password: NEW_PASSWORD }));
    expect(contactNames(withNewPassword.db)).toEqual([INVENTED_NAME]);
    withNewPassword.db.close();
    const again = await newSession().startRecovery({ recoveryCode: newRecoveryCode });
    expect(again.newRecoveryCode).not.toBe(newRecoveryCode);
  });

  it('needs startRecovery first', async () => {
    await installedWithContact();
    expect(
      await codeOf(
        newSession().completeRecovery(secrets(NEW_PASSWORD, 'AAAA-AAAA-AAAA-AAAA-AAAA')),
      ),
    ).toBe('recovery-not-started');
  });

  it('rejects a wrong or malformed code and a recovery in the wrong state', async () => {
    await installedWithContact();
    const session = newSession();
    expect(await codeOf(session.startRecovery({ recoveryCode: 'AAAA-AAAA-AAAA-AAAA-AAAA' }))).toBe(
      'wrong-recovery-code',
    );
    expect(await codeOf(() => session.startRecovery({ recoveryCode: 5 }))).toBe('invalid-input');
    expect(await codeOf(newSession(makeFolder()).startRecovery({ recoveryCode: 'x' }))).toBe(
      'wrong-state',
    );
  });

  it('keeps the old key file when the new code or password is rejected', async () => {
    const { recoveryCode } = await installedWithContact();
    const before = readFileSync(keyFilePath());
    const recovering = newSession();
    const { newRecoveryCode } = await recovering.startRecovery({ recoveryCode });
    expect(await codeOf(recovering.completeRecovery(secrets(NEW_PASSWORD, recoveryCode)))).toBe(
      'recovery-code-mismatch',
    );
    expect(await codeOf(recovering.completeRecovery(secrets('corta', newRecoveryCode)))).toBe(
      'password-too-short',
    );
    expect(readFileSync(keyFilePath()).equals(before)).toBe(true);
    track(await newSession().unlock({ password: PASSWORD }));
  });

  it('keeps the old key file valid when it cannot be written', async () => {
    const { recoveryCode } = await installedWithContact();
    const before = readFileSync(keyFilePath());
    mkdirSync(`${keyFilePath()}.parcial`);
    const recovering = newSession();
    const { newRecoveryCode } = await recovering.startRecovery({ recoveryCode });
    expect(await codeOf(recovering.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)))).toBe(
      'key-file-write-failed',
    );
    expect(readFileSync(keyFilePath()).equals(before)).toBe(true);
    rmSync(`${keyFilePath()}.parcial`, { recursive: true });
    track(await newSession().unlock({ password: PASSWORD }));
  });

  it('does not touch the key file when its key does not match the data', async () => {
    const other = makeFolder();
    const second = await install(other, NEW_PASSWORD);
    second.session.db.close();
    const first = await install();
    first.session.db.close();
    writeFileSync(keyFilePath(), readFileSync(keyFilePath(other)));
    const before = readFileSync(keyFilePath());
    const recovering = newSession();
    const { newRecoveryCode } = await recovering.startRecovery({
      recoveryCode: second.recoveryCode,
    });
    const error = await errorOf(
      recovering.completeRecovery(secrets('clave-de-prueba-tres', newRecoveryCode)),
    );
    expect(error).toBeInstanceOf(WrongKeyOrCorruptError);
    expect(readFileSync(keyFilePath()).equals(before)).toBe(true);
  });
});

describe('when something fails', () => {
  it('reports key-file-write-failed and creates nothing when the key file cannot be written', async () => {
    mkdirSync(`${keyFilePath()}.parcial`);
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'key-file-write-failed',
    );
    expect(existsSync(keyFilePath())).toBe(false);
    expect(existsSync(dataPath())).toBe(false);
    expect(session.getState().status).toBe('create');
  });

  it('can be repeated: a creation cut after the key file leaves a state that unlocks', async () => {
    const failingMigration: Migration = {
      version: 1,
      description: 'falla a propósito',
      up: () => {
        throw new Error('corte simulado');
      },
    };
    const cut = newSession(folder, { migrations: [failingMigration] });
    const { recoveryCode } = await cut.startCreation();
    await expect(cut.completeCreation(secrets(PASSWORD, recoveryCode))).rejects.toThrow();
    expect(existsSync(keyFilePath())).toBe(true);

    const retry = newSession();
    expect(retry.getState()).toMatchObject({ status: 'unlock', encryptionPending: false });
    const unlocked = track(await retry.unlock({ password: PASSWORD }));
    insertContact(unlocked.db);
    expect(contactNames(unlocked.db)).toEqual([INVENTED_NAME]);
    unlocked.db.close();
    const twice = track(await newSession().unlock({ password: PASSWORD }));
    expect(contactNames(twice.db)).toEqual([INVENTED_NAME]);
  });

  it('never puts the password, the code or the key in errors or their causes', async () => {
    const { recoveryCode, session } = await install();
    const keyHex = Buffer.from(session.key).toString('hex');
    const keyBase64 = Buffer.from(session.key).toString('base64');
    session.db.close();
    writeFileSync(`${keyFilePath()}.copia`, readFileSync(keyFilePath()));
    const errors: unknown[] = [];
    const locked = newSession();
    errors.push(await errorOf(locked.unlock({ password: WRONG_PASSWORD })));
    errors.push(
      await errorOf(newSession().startRecovery({ recoveryCode: 'BBBB-BBBB-BBBB-BBBB-BBBB' })),
    );
    const recovering = newSession();
    const { newRecoveryCode } = await recovering.startRecovery({ recoveryCode });
    errors.push(await errorOf(recovering.completeRecovery(secrets('corta', newRecoveryCode))));
    errors.push(await errorOf(recovering.completeRecovery(secrets(NEW_PASSWORD, recoveryCode))));
    writeFileSync(keyFilePath(), 'dañado');
    errors.push(await errorOf(newSession().unlock({ password: PASSWORD })));

    const forbidden = [
      PASSWORD,
      NEW_PASSWORD,
      WRONG_PASSWORD,
      recoveryCode,
      newRecoveryCode,
      keyHex,
      keyBase64,
    ];
    for (const error of errors) {
      const text = everythingAbout(error);
      for (const secret of forbidden) expect(text).not.toContain(secret);
    }
  });
});
