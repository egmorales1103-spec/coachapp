import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toRawKeyPragma, WrongKeyOrCorruptError } from '../src/main/db/database-key';
import { fingerprintOf } from '../src/main/db/encrypted-export';
import { isPlainSqliteFile } from '../src/main/db/file-header';
import type { Migration } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { logError } from '../src/main/error-log/error-log';
import type { EncryptionStep } from '../src/main/security/encrypt-existing';
import { type KdfParams, readKeyFile, unlockWithPassword } from '../src/main/security/key-file';
import { SecuritySession, type UnlockedSession } from '../src/main/security/session';
import type { SecurityError, SecurityErrorCode } from '../src/shared/security';

vi.mock('../src/main/error-log/error-log', { spy: true });

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync), rmSync: vi.fn(actual.rmSync) };
});

const mocked = await import('node:fs');
const real = await vi.importActual<typeof import('node:fs')>('node:fs');

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'clave-de-prueba-uno';
const NEW_PASSWORD = 'clave-de-prueba-dos';
const WRONG_PASSWORD = 'contrasena-incorrecta';
const INVENTED_NAME = 'Zulema Pruebalandia';
const TODAY = '2026-12-13';
const COPY_NAME = `datos.db.sin-cifrar-${TODAY}.bak`;

class SimulatedCut extends Error {}

type SessionOverrides = {
  migrations?: readonly Migration[];
  afterStep?: (step: EncryptionStep) => void;
  freeBytesIn?: (folder: string) => number;
};

let folder: string;
let folders: string[];
let opened: AppDatabase[];

beforeEach(() => {
  folders = [];
  opened = [];
  folder = makeFolder();
  vi.mocked(mocked.renameSync).mockReset().mockImplementation(real.renameSync);
  vi.mocked(mocked.rmSync).mockReset().mockImplementation(real.rmSync);
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  for (const created of folders) real.rmSync(created, { recursive: true, force: true });
});

function makeFolder(): string {
  const created = mkdtempSync(join(tmpdir(), 'coachapp-cifrar-'));
  folders.push(created);
  return created;
}

function makeSnapshotPath(): string {
  const snapshot = makeFolder();
  rmSync(snapshot, { recursive: true });
  return snapshot;
}

const dataPath = (inFolder = folder) => join(inFolder, 'datos.db');
const keyFilePath = (inFolder = folder) => join(inFolder, 'datos.db.clave');
const encryptingPath = (inFolder = folder) => join(inFolder, 'datos.db.cifrando');
const namesIn = (inFolder = folder) => readdirSync(inFolder).sort();
const unencryptedCopiesIn = (inFolder = folder) =>
  namesIn(inFolder).filter((name) => name.startsWith('datos.db.sin-cifrar-'));

function newSession(inFolder = folder, overrides: SessionOverrides = {}): SecuritySession {
  return new SecuritySession({
    folder: inFolder,
    isDevelopment: true,
    kdfParams: SMALL_PARAMS,
    today: () => TODAY,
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

interface Content {
  contacts: number;
  plans: number;
}

function writePlainData(
  inFolder: string,
  { contacts, plans }: Content,
  migrations: readonly Migration[] = MIGRATIONS,
): void {
  const db = openDatabase(dataPath(inFolder), migrations, { isDevelopment: true });
  const insertContact = db.prepare(
    "INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', '2026-12-12')",
  );
  for (let index = 0; index < contacts; index += 1) insertContact.run(`${INVENTED_NAME} ${index}`);
  if (plans > 0) {
    const insertPlan = db.prepare(
      "INSERT INTO plans (name, price_cents, currency, created_on) VALUES (?, 25000, 'CRC', '2026-12-12')",
    );
    for (let index = 0; index < plans; index += 1) insertPlan.run(`Plan ${index}`);
  }
  db.close();
}

function plainRowCounts(path: string): Record<string, number> {
  const db = new Database(path, { readonly: true });
  try {
    return fingerprintOf(db).rowCounts;
  } finally {
    db.close();
  }
}

const contactNames = (db: AppDatabase): string[] =>
  (db.prepare('SELECT name FROM contacts').pluck().all() as string[]).sort();

const expectedNames = (contacts: number): string[] =>
  Array.from({ length: contacts }, (_, index) => `${INVENTED_NAME} ${index}`).sort();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no hubo ninguno.');
}

async function codeOf(promise: Promise<unknown>): Promise<SecurityErrorCode> {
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

function cutAt(step: EncryptionStep, snapshot: string): (reached: EncryptionStep) => void {
  return (reached) => {
    if (reached !== step) return;
    cpSync(folder, snapshot, { recursive: true });
    throw new SimulatedCut('corte simulado');
  };
}

async function protectExisting(
  content: Content,
  overrides: SessionOverrides = {},
): Promise<UnlockedSession> {
  writePlainData(folder, content);
  const session = newSession(folder, overrides);
  const { recoveryCode } = await session.startCreation();
  return track(await session.completeCreation(secrets(PASSWORD, recoveryCode)));
}

async function failPendingCreation(
  content: Content,
  overrides: SessionOverrides,
): Promise<{ recoveryCode: string; failure: unknown }> {
  writePlainData(folder, content);
  const session = newSession(folder, overrides);
  const { recoveryCode } = await session.startCreation();
  const failure = await errorOf(session.completeCreation(secrets(PASSWORD, recoveryCode)));
  return { recoveryCode, failure };
}

describe('protecting existing plain data', () => {
  it('encrypts keeping every row, saves a verified plain copy and removes it on the next unlock', async () => {
    writePlainData(folder, { contacts: 6, plans: 2 });
    const before = plainRowCounts(dataPath());
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    const unlocked = track(await session.completeCreation(secrets(PASSWORD, recoveryCode)));

    expect(fingerprintOf(unlocked.db).rowCounts).toEqual(before);
    expect(contactNames(unlocked.db)).toEqual(expectedNames(6));
    unlocked.db.close();
    expect(isPlainSqliteFile(dataPath())).toBe(false);
    expect(readFileSync(dataPath()).includes(Buffer.from(INVENTED_NAME))).toBe(false);
    expect(existsSync(keyFilePath())).toBe(true);
    expect(existsSync(encryptingPath())).toBe(false);
    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
    expect(isPlainSqliteFile(join(folder, COPY_NAME))).toBe(true);
    expect(plainRowCounts(join(folder, COPY_NAME))).toEqual(before);

    const second = track(await newSession().unlock({ password: PASSWORD }));
    expect(fingerprintOf(second.db).rowCounts).toEqual(before);
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('migrates pending migrations first, then encrypts, with the same data', async () => {
    const [first] = MIGRATIONS;
    if (first === undefined) throw new Error('No hay migraciones.');
    writePlainData(folder, { contacts: 4, plans: 0 }, [first]);
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    const unlocked = track(await session.completeCreation(secrets(PASSWORD, recoveryCode)));
    expect(unlocked.db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.at(-1)?.version);
    expect(contactNames(unlocked.db)).toEqual(expectedNames(4));
    unlocked.db.close();
    expect(isPlainSqliteFile(dataPath())).toBe(false);
    const premigrationCopies = () =>
      namesIn().filter((name) => name.startsWith('datos.db.desde-v'));
    expect(premigrationCopies()).toHaveLength(1);
    track(await newSession().unlock({ password: PASSWORD })).db.close();
    expect(premigrationCopies()).toHaveLength(1);
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('shows a failing migration as it is, without calling it an encryption failure', async () => {
    writePlainData(folder, { contacts: 1, plans: 0 });
    const failing: Migration = {
      version: 999,
      description: 'falla a propósito',
      up: () => {
        throw new Error('migración rota');
      },
    };
    const session = newSession(folder, { migrations: [...MIGRATIONS, failing] });
    const { recoveryCode } = await session.startCreation();
    const failure = await errorOf(session.completeCreation(secrets(PASSWORD, recoveryCode)));
    expect((failure as SecurityError).code).toBeUndefined();
    expect(isPlainSqliteFile(dataPath())).toBe(true);
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('leaves datos.db with the same bytes at every step until the single rename', async () => {
    writePlainData(folder, { contacts: 5, plans: 1 });
    const original = readFileSync(dataPath());
    const seen: EncryptionStep[] = [];
    const session = newSession(folder, {
      afterStep: (step) => {
        seen.push(step);
        expect(readFileSync(dataPath()).equals(original)).toBe(true);
      },
    });
    const { recoveryCode } = await session.startCreation();
    track(await session.completeCreation(secrets(PASSWORD, recoveryCode))).db.close();
    expect(seen).toEqual([
      'key-file-written',
      'unencrypted-copy-saved',
      'encrypting-file-created',
      'before-replace',
    ]);
    expect(readFileSync(dataPath()).equals(original)).toBe(false);
  });

  it('renames exactly once onto datos.db', async () => {
    await protectExisting({ contacts: 3, plans: 0 });
    const ontoData = vi
      .mocked(mocked.renameSync)
      .mock.calls.filter(([, target]) => String(target) === dataPath());
    expect(ontoData).toHaveLength(1);
  });

  it('handles a database with no rows at all', async () => {
    const unlocked = await protectExisting({ contacts: 0, plans: 0 });
    expect(contactNames(unlocked.db)).toEqual([]);
    expect(isPlainSqliteFile(dataPath())).toBe(false);
  });

  it('finishes a pending encryption through the recovery code too', async () => {
    const first = await failPendingCreation(
      { contacts: 3, plans: 1 },
      { afterStep: cutAt('unencrypted-copy-saved', makeSnapshotPath()) },
    );
    expect(first.failure).toBeInstanceOf(Error);
    const recovering = newSession();
    expect(recovering.getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
    const { newRecoveryCode } = await recovering.startRecovery({
      recoveryCode: first.recoveryCode,
    });
    const unlocked = track(
      await recovering.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)),
    );
    expect(contactNames(unlocked.db)).toEqual(expectedNames(3));
    expect(isPlainSqliteFile(dataPath())).toBe(false);
    unlocked.db.close();
    track(await newSession().unlock({ password: NEW_PASSWORD })).db.close();
    expect(unencryptedCopiesIn()).toEqual([]);
  });
});

describe('cutting the encryption at every step and opening again', () => {
  const steps: EncryptionStep[] = [
    'key-file-written',
    'unencrypted-copy-saved',
    'encrypting-file-created',
    'before-replace',
  ];
  const sizes: Content[] = [
    { contacts: 0, plans: 0 },
    { contacts: 1, plans: 3 },
    { contacts: 40, plans: 2 },
  ];

  for (const step of steps) {
    for (const content of sizes) {
      it(`after ${step} with ${content.contacts} contacts and ${content.plans} plans, the next opening finishes without duplicates or losses`, async () => {
        const snapshot = makeSnapshotPath();
        const { failure } = await failPendingCreation(content, {
          afterStep: cutAt(step, snapshot),
        });
        expect(failure).toBeInstanceOf(Error);
        const expectedCounts = plainRowCounts(dataPath(snapshot));

        const retry = newSession(snapshot);
        expect(retry.getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
        const unlocked = track(await retry.unlock({ password: PASSWORD }));
        expect(fingerprintOf(unlocked.db).rowCounts).toEqual(expectedCounts);
        expect(contactNames(unlocked.db)).toEqual(expectedNames(content.contacts));
        expect(isPlainSqliteFile(dataPath(snapshot))).toBe(false);
        expect(existsSync(encryptingPath(snapshot))).toBe(false);
        expect(unencryptedCopiesIn(snapshot).length).toBeGreaterThanOrEqual(1);
        unlocked.db.close();

        const later = track(await newSession(snapshot).unlock({ password: PASSWORD }));
        expect(fingerprintOf(later.db).rowCounts).toEqual(expectedCounts);
        const hasRows = content.contacts + content.plans > 0;
        expect(unencryptedCopiesIn(snapshot).length > 0).toBe(!hasRows);
      });
    }
  }

  it('retakes after a half-written datos.db.cifrando and its side files', async () => {
    const snapshot = makeSnapshotPath();
    await failPendingCreation(
      { contacts: 9, plans: 1 },
      { afterStep: cutAt('key-file-written', snapshot) },
    );
    writeFileSync(encryptingPath(snapshot), readFileSync(dataPath(snapshot)).subarray(0, 2048));
    writeFileSync(`${encryptingPath(snapshot)}-journal`, 'a medias');
    const unlocked = track(await newSession(snapshot).unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual(expectedNames(9));
    expect(existsSync(encryptingPath(snapshot))).toBe(false);
    expect(existsSync(`${encryptingPath(snapshot)}-journal`)).toBe(false);
  });

  it('survives being cut again during the retry', async () => {
    const firstSnapshot = makeSnapshotPath();
    await failPendingCreation(
      { contacts: 7, plans: 2 },
      { afterStep: cutAt('encrypting-file-created', firstSnapshot) },
    );
    const secondSnapshot = makeSnapshotPath();
    const retry = newSession(firstSnapshot, {
      afterStep: (step) => {
        if (step !== 'before-replace') return;
        cpSync(firstSnapshot, secondSnapshot, { recursive: true });
        throw new SimulatedCut('segundo corte');
      },
    });
    expect(await codeOf(retry.unlock({ password: PASSWORD }))).toBe('encryption-failed');
    const last = track(await newSession(secondSnapshot).unlock({ password: PASSWORD }));
    expect(contactNames(last.db)).toEqual(expectedNames(7));
    last.db.close();
    expect(unencryptedCopiesIn(secondSnapshot)).toHaveLength(3);
    track(await newSession(secondSnapshot).unlock({ password: PASSWORD })).db.close();
    expect(unencryptedCopiesIn(secondSnapshot)).toEqual([]);
  });
});

describe('failures while encrypting', () => {
  it('reports not enough space before touching anything, then works once there is room', async () => {
    writePlainData(folder, { contacts: 4, plans: 1 });
    const original = readFileSync(dataPath());
    const tight = newSession(folder, { freeBytesIn: () => 1 });
    const { recoveryCode } = await tight.startCreation();
    expect(await codeOf(tight.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-not-enough-space',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(existsSync(encryptingPath())).toBe(false);
    expect(unencryptedCopiesIn()).toEqual([]);
    expect(existsSync(keyFilePath())).toBe(true);

    const retry = newSession();
    expect(retry.getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
    const unlocked = track(await retry.unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual(expectedNames(4));
  });

  it('requires three times the database size', async () => {
    writePlainData(folder, { contacts: 4, plans: 1 });
    const probe = openDatabase(dataPath(), MIGRATIONS, { isDevelopment: true });
    const size =
      (probe.pragma('page_count', { simple: true }) as number) *
      (probe.pragma('page_size', { simple: true }) as number);
    probe.close();
    const asked: number[] = [];
    const almost = newSession(folder, {
      freeBytesIn: () => {
        asked.push(size * 3 - 1);
        return size * 3 - 1;
      },
    });
    const { recoveryCode } = await almost.startCreation();
    expect(await codeOf(almost.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-not-enough-space',
    );
    const exact = newSession(folder, { freeBytesIn: () => size * 3 });
    const unlocked = track(await exact.unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual(expectedNames(4));
    expect(asked).toHaveLength(1);
  });

  it('reports encryption-failed and leaves no half file when the disk fills in the middle', async () => {
    writePlainData(folder, { contacts: 4, plans: 1 });
    const original = readFileSync(dataPath());
    const session = newSession(folder, {
      afterStep: (step) => {
        if (step === 'encrypting-file-created') throw new Error('disco lleno simulado');
      },
    });
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-failed',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(namesIn().filter((name) => name.includes('cifrando'))).toEqual([]);
    expect(newSession().getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
  });

  it('keeps plain data whole when the final rename fails', async () => {
    writePlainData(folder, { contacts: 4, plans: 1 });
    const original = readFileSync(dataPath());
    vi.mocked(mocked.renameSync).mockImplementation((from, to) => {
      if (String(to) === dataPath()) throw new Error('renombre bloqueado');
      real.renameSync(from, to);
    });
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-failed',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(existsSync(encryptingPath())).toBe(false);

    vi.mocked(mocked.renameSync).mockImplementation(real.renameSync);
    const unlocked = track(await newSession().unlock({ password: PASSWORD }));
    expect(contactNames(unlocked.db)).toEqual(expectedNames(4));
  });

  it('fails with encryption-failed when the plain copy cannot be written', async () => {
    writePlainData(folder, { contacts: 2, plans: 0 });
    const original = readFileSync(dataPath());
    mkdirSync(join(folder, `${COPY_NAME}.parcial`));
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-failed',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(existsSync(encryptingPath())).toBe(false);
  });

  it('fails with encryption-failed when an old datos.db.cifrando cannot be cleared', async () => {
    writePlainData(folder, { contacts: 2, plans: 0 });
    const original = readFileSync(dataPath());
    mkdirSync(encryptingPath());
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'encryption-failed',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
  });

  it('creates nothing when the key file cannot be written', async () => {
    writePlainData(folder, { contacts: 2, plans: 0 });
    const original = readFileSync(dataPath());
    mkdirSync(`${keyFilePath()}.parcial`);
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    expect(await codeOf(session.completeCreation(secrets(PASSWORD, recoveryCode)))).toBe(
      'key-file-write-failed',
    );
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(existsSync(keyFilePath())).toBe(false);
    expect(unencryptedCopiesIn()).toEqual([]);
    expect(newSession().getState().status).toBe('protect-existing');
  });

  it('keeps everything as it was when the pending unlock gets a wrong password', async () => {
    const { failure } = await failPendingCreation(
      { contacts: 3, plans: 0 },
      { freeBytesIn: () => 0 },
    );
    expect(failure).toBeInstanceOf(Error);
    const original = readFileSync(dataPath());
    const keyFile = readFileSync(keyFilePath());
    expect(await codeOf(newSession().unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(readFileSync(keyFilePath()).equals(keyFile)).toBe(true);
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('reports a damaged key file and leaves plain data and key file as they were', async () => {
    const { failure } = await failPendingCreation(
      { contacts: 3, plans: 0 },
      { freeBytesIn: () => 0 },
    );
    expect(failure).toBeInstanceOf(Error);
    writeFileSync(keyFilePath(), 'dañado');
    const original = readFileSync(dataPath());
    expect(await codeOf(newSession().unlock({ password: PASSWORD }))).toBe('key-file-damaged');
    expect(readFileSync(dataPath()).equals(original)).toBe(true);
    expect(readFileSync(keyFilePath(), 'utf8')).toBe('dañado');
  });

  it('goes back to protect-existing and rejects unlock when the key file is gone', async () => {
    const { failure } = await failPendingCreation(
      { contacts: 3, plans: 0 },
      { freeBytesIn: () => 0 },
    );
    expect(failure).toBeInstanceOf(Error);
    rmSync(keyFilePath());
    const session = newSession();
    expect(session.getState().status).toBe('protect-existing');
    expect(await codeOf(session.unlock({ password: PASSWORD }))).toBe('wrong-state');
  });

  it('stops with a wrong-key error and keeps the plain copy when the key file belongs to another installation', async () => {
    const other = makeFolder();
    const otherSession = newSession(other);
    const { recoveryCode } = await otherSession.startCreation();
    track(await otherSession.completeCreation(secrets(PASSWORD, recoveryCode))).db.close();

    const unlocked = await protectExisting({ contacts: 2, plans: 0 });
    unlocked.db.close();
    const encrypted = readFileSync(dataPath());
    writeFileSync(keyFilePath(), readFileSync(keyFilePath(other)));

    expect(await errorOf(newSession().unlock({ password: PASSWORD }))).toBeInstanceOf(
      WrongKeyOrCorruptError,
    );
    expect(readFileSync(dataPath()).equals(encrypted)).toBe(true);
    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
  });

  it('never puts the password, the code or the folder in encryption errors', async () => {
    writePlainData(folder, { contacts: 2, plans: 0 });
    const errors: unknown[] = [];
    const tight = newSession(folder, { freeBytesIn: () => 0 });
    const { recoveryCode } = await tight.startCreation();
    errors.push(await errorOf(tight.completeCreation(secrets(PASSWORD, recoveryCode))));
    mkdirSync(encryptingPath());
    errors.push(await errorOf(newSession().unlock({ password: PASSWORD })));
    rmSync(encryptingPath(), { recursive: true });
    mkdirSync(join(folder, 'datos.db.sin-cifrar-2026-12-13-2.bak.parcial'));
    errors.push(await errorOf(newSession().unlock({ password: PASSWORD })));
    rmSync(join(folder, 'datos.db.sin-cifrar-2026-12-13-2.bak.parcial'), { recursive: true });
    const failing = newSession(folder, {
      afterStep: (step) => {
        if (step === 'before-replace') throw new Error(`${PASSWORD} ${recoveryCode}`);
      },
    });
    errors.push(await errorOf(failing.unlock({ password: PASSWORD })));

    for (const error of errors) {
      const text = everythingAbout(error);
      for (const secret of [PASSWORD, recoveryCode, folder, 'coachapp-cifrar-']) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe('removing the plain copies', () => {
  const DECOYS = [
    'datos-respaldo-2026-12-01.db',
    'datos.db.desde-v1-2026-12-02.bak',
    'datos.db.antes-de-restaurar-2026-12-03.bak',
    'datos.db.sin-cifrar.bak',
    'datos.db.sin-cifrar-2026-12-04.bak.clave',
    'datos.db.sin-cifrar-2026-12-05.txt',
    'otro-datos.db.sin-cifrar-2026-12-06.bak',
    'datos.db.sin-cifrar-2026-12-08.bak.cifrando',
    'notas.txt',
  ];

  async function encryptedFolderWithDecoys(): Promise<void> {
    const unlocked = await protectExisting({ contacts: 2, plans: 0 });
    unlocked.db.close();
    for (const name of DECOYS) writeFileSync(join(folder, name), name);
    mkdirSync(join(folder, 'datos.db.sin-cifrar-2026-12-09.bak'));
    writeFileSync(join(folder, 'datos.db.sin-cifrar-2026-12-09.bak', 'dentro.txt'), 'dentro');
  }

  it('removes only datos.db.sin-cifrar-*.bak and their .parcial, never any other file', async () => {
    await encryptedFolderWithDecoys();
    writeFileSync(join(folder, 'datos.db.sin-cifrar-2026-12-10-2.bak'), 'repetida');
    writeFileSync(join(folder, 'datos.db.sin-cifrar-2026-12-11.bak.parcial'), 'a medias');
    const keyFile = readFileSync(keyFilePath());

    track(await newSession().unlock({ password: PASSWORD })).db.close();

    expect(unencryptedCopiesIn()).toEqual(
      [
        'datos.db.sin-cifrar-2026-12-04.bak.clave',
        'datos.db.sin-cifrar-2026-12-05.txt',
        'datos.db.sin-cifrar-2026-12-08.bak.cifrando',
        'datos.db.sin-cifrar-2026-12-09.bak',
      ].sort(),
    );
    for (const name of DECOYS) expect(existsSync(join(folder, name))).toBe(true);
    expect(
      readFileSync(join(folder, 'datos.db.sin-cifrar-2026-12-09.bak', 'dentro.txt'), 'utf8'),
    ).toBe('dentro');
    expect(readFileSync(keyFilePath()).equals(keyFile)).toBe(true);
    expect(existsSync(dataPath())).toBe(true);
  });

  it('does not remove them with a wrong password or when the database does not open', async () => {
    await encryptedFolderWithDecoys();
    expect(await codeOf(newSession().unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    expect(unencryptedCopiesIn()).toContain(COPY_NAME);

    const damaged = readFileSync(dataPath());
    writeFileSync(dataPath(), Buffer.concat([damaged.subarray(0, 100), Buffer.alloc(4096, 1)]));
    expect(await errorOf(newSession().unlock({ password: PASSWORD }))).toBeInstanceOf(Error);
    expect(unencryptedCopiesIn()).toContain(COPY_NAME);
  });

  it('does not remove them when creating a new installation', async () => {
    writeFileSync(join(folder, COPY_NAME), 'no es de esta instalación');
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    track(await session.completeCreation(secrets(PASSWORD, recoveryCode))).db.close();
    expect(readFileSync(join(folder, COPY_NAME), 'utf8')).toBe('no es de esta instalación');
  });

  it('opens anyway when removal fails and tries again on the next opening', async () => {
    const unlocked = await protectExisting({ contacts: 2, plans: 0 });
    unlocked.db.close();
    vi.mocked(logError).mockClear();
    vi.mocked(mocked.rmSync).mockImplementation((path, options) => {
      if (String(path).endsWith(COPY_NAME)) throw new Error('archivo bloqueado');
      real.rmSync(path, options);
    });

    const first = track(await newSession().unlock({ password: PASSWORD }));
    expect(contactNames(first.db)).toEqual(expectedNames(2));
    first.db.close();
    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
    expect(vi.mocked(logError).mock.calls).toEqual([
      ['security', 'unencrypted-copies-kept', expect.any(AggregateError)],
    ]);

    vi.mocked(mocked.rmSync).mockImplementation(real.rmSync);
    track(await newSession().unlock({ password: PASSWORD })).db.close();
    expect(unencryptedCopiesIn()).toEqual([]);
  });
});

describe('an encrypted copy that differs from the original', () => {
  const mutations: { name: string; apply: (db: Database.Database) => void }[] = [
    {
      name: 'one row fewer in a table',
      apply: (db) => {
        db.prepare('DELETE FROM contacts WHERE id = (SELECT MIN(id) FROM contacts)').run();
      },
    },
    {
      name: 'a different user_version',
      apply: (db) => {
        db.pragma('user_version = 99');
      },
    },
  ];

  for (const { name, apply } of mutations) {
    it(`fails with encryption-failed and replaces nothing when the copy has ${name}`, async () => {
      const { failure } = await failPendingCreation(
        { contacts: 4, plans: 1 },
        { freeBytesIn: () => 0 },
      );
      expect(failure).toBeInstanceOf(Error);
      const key = await unlockWithPassword(readKeyFile(keyFilePath()), PASSWORD);
      const original = readFileSync(dataPath());
      const originalCounts = plainRowCounts(dataPath());

      const session = newSession(folder, {
        afterStep: (step) => {
          if (step !== 'encrypting-file-created') return;
          const copy = new Database(encryptingPath());
          try {
            copy.pragma("cipher = 'sqlcipher'");
            copy.pragma('legacy = 4');
            copy.pragma(toRawKeyPragma(key));
            apply(copy);
          } finally {
            copy.close();
          }
        },
      });
      expect(await codeOf(session.unlock({ password: PASSWORD }))).toBe('encryption-failed');

      expect(readFileSync(dataPath()).equals(original)).toBe(true);
      expect(isPlainSqliteFile(dataPath())).toBe(true);
      expect(namesIn().filter((entry) => entry.includes('cifrando'))).toEqual([]);
      expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
      expect(plainRowCounts(join(folder, COPY_NAME))).toEqual(originalCounts);
      expect(newSession().getState()).toMatchObject({ status: 'unlock', encryptionPending: true });
    });
  }
});

describe('removing the plain copies only when datos.db was there', () => {
  for (const [name, prepare] of [
    ['is missing', () => rmSync(dataPath(), { force: true })],
    ['is empty', () => writeFileSync(dataPath(), '')],
  ] as const) {
    it(`keeps the plain copy and opens an empty database when datos.db ${name}`, async () => {
      const unlocked = await protectExisting({ contacts: 3, plans: 0 });
      unlocked.db.close();
      for (const suffix of ['-wal', '-shm']) rmSync(`${dataPath()}${suffix}`, { force: true });
      prepare();
      expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);

      const reopened = track(await newSession().unlock({ password: PASSWORD }));

      expect(contactNames(reopened.db)).toEqual([]);
      expect(isPlainSqliteFile(dataPath())).toBe(false);
      expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
      expect(plainRowCounts(join(folder, COPY_NAME)).contacts).toBe(3);
    });
  }
});

describe('removing the plain copies only when the open database holds data', () => {
  it('keeps the copy across two openings when the database was recreated empty', async () => {
    const unlocked = await protectExisting({ contacts: 3, plans: 0 });
    unlocked.db.close();
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${dataPath()}${suffix}`, { force: true });

    track(await newSession().unlock({ password: PASSWORD })).db.close();
    const second = track(await newSession().unlock({ password: PASSWORD }));
    expect(contactNames(second.db)).toEqual([]);
    second.db.close();

    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
    expect(plainRowCounts(join(folder, COPY_NAME)).contacts).toBe(3);
  });

  it('keeps removing the copy when the database has real data', async () => {
    const unlocked = await protectExisting({ contacts: 3, plans: 0 });
    unlocked.db.close();
    track(await newSession().unlock({ password: PASSWORD })).db.close();
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('is enough to have rows in a single table', async () => {
    const unlocked = await protectExisting({ contacts: 0, plans: 1 });
    unlocked.db.close();
    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
    track(await newSession().unlock({ password: PASSWORD })).db.close();
    expect(unencryptedCopiesIn()).toEqual([]);
  });

  it('does not count the app_state and platform_settings rows as data', async () => {
    const unlocked = await protectExisting({ contacts: 0, plans: 0 });
    expect(unlocked.db.prepare('SELECT COUNT(*) FROM app_state').pluck().get()).toBe(1);
    unlocked.db.prepare('INSERT INTO platform_settings (id) VALUES (1)').run();
    unlocked.db.close();
    track(await newSession().unlock({ password: PASSWORD })).db.close();
    expect(unencryptedCopiesIn()).toEqual([COPY_NAME]);
  });
});
