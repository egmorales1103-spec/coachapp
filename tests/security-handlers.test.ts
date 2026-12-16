import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type DatabaseKey,
  toRawKeyPragma,
  WrongKeyOrCorruptError,
} from '../src/main/db/database-key';
import { describeStartupError } from '../src/main/db/startup-error';
import { createSecurityHandlers } from '../src/main/security/handlers';
import { type KdfParams, KeyFileError } from '../src/main/security/key-file';
import { SecuritySession, type UnlockedSession } from '../src/main/security/session';
import type { Result } from '../src/shared/result';

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'clave-de-prueba-uno';
const NEW_PASSWORD = 'clave-de-prueba-dos';
const WRONG_PASSWORD = 'contrasena-incorrecta';
const UNKNOWN_CODE = 'AAAA-AAAA-AAAA-AAAA-AAAA';
const INVENTED_NAME = 'Zulema Pruebalandia';

let folders: string[];
let folder: string;
let opened: UnlockedSession[];

beforeEach(() => {
  folders = [];
  opened = [];
  folder = makeFolder();
});

afterEach(() => {
  for (const { db } of opened) if (db.open) db.close();
  for (const created of folders) rmSync(created, { recursive: true, force: true });
});

function makeFolder(): string {
  const created = mkdtempSync(join(tmpdir(), 'coachapp-canales-'));
  folders.push(created);
  return created;
}

const keyFileIn = (inFolder = folder) => join(inFolder, 'datos.db.clave');
const dataIn = (inFolder = folder) => join(inFolder, 'datos.db');

function launch(
  options: { inFolder?: string; usesFictitiousData?: boolean; picked?: string | null } = {},
) {
  const { inFolder = folder, usesFictitiousData = false } = options;
  const session = new SecuritySession({
    folder: inFolder,
    isDevelopment: true,
    kdfParams: SMALL_PARAMS,
  });
  const pickKeyFile = vi.fn(async () => options.picked ?? null);
  const stopWithError = vi.fn();
  const start = vi.fn((unlocked: UnlockedSession) => {
    opened.push(unlocked);
  });
  const handlers = createSecurityHandlers({
    session,
    folder: inFolder,
    usesFictitiousData,
    pickKeyFile,
    start,
    stopWithError,
  });
  return { handlers, session, pickKeyFile, stopWithError, start };
}

const secrets = (password: string, code: string) => ({
  password,
  passwordRepeat: password,
  recoveryCodeConfirmation: code,
});

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.errors[0]?.code);
  return result.value;
}

const codeOf = (result: Result<unknown>) => (result.ok ? 'ok' : result.errors[0]?.code);

async function install(inFolder = folder, password = PASSWORD): Promise<string> {
  const app = launch({ inFolder });
  const { recoveryCode } = unwrap(await app.handlers.startCreation());
  unwrap(await app.handlers.create(secrets(password, recoveryCode)));
  const { db } = opened[opened.length - 1] as UnlockedSession;
  db.prepare("INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', '2026-12-12')").run(
    INVENTED_NAME,
  );
  db.close();
  return recoveryCode;
}

const stateOf = (app: ReturnType<typeof launch>) => unwrap(app.handlers.getState()).status;

describe('security channels', () => {
  it('creates, reports unlocked and refuses every other action afterwards', async () => {
    const app = launch();
    expect(stateOf(app)).toBe('create');
    const { recoveryCode } = unwrap(await app.handlers.startCreation());
    const created = await app.handlers.create(secrets(PASSWORD, recoveryCode));

    expect(created).toEqual({ ok: true, value: { unlocked: true } });
    expect(app.start).toHaveBeenCalledTimes(1);
    expect(stateOf(app)).toBe('unlocked');
    for (const result of [
      await app.handlers.startCreation(),
      await app.handlers.create(secrets(PASSWORD, recoveryCode)),
      await app.handlers.unlock({ password: PASSWORD }),
      await app.handlers.startRecovery({ recoveryCode }),
      await app.handlers.completeRecovery(secrets(PASSWORD, recoveryCode)),
      await app.handlers.chooseKeyFile(),
    ]) {
      expect(codeOf(result)).toBe('already-unlocked');
    }
    expect(app.pickKeyFile).not.toHaveBeenCalled();
  });

  it('unlocks with the password and never answers with a secret', async () => {
    await install();
    const app = launch();
    expect(stateOf(app)).toBe('unlock');
    const wrong = await app.handlers.unlock({ password: WRONG_PASSWORD });
    expect(codeOf(wrong)).toBe('wrong-password');
    expect(JSON.stringify(wrong)).not.toContain(WRONG_PASSWORD);
    expect(app.start).not.toHaveBeenCalled();
    expect(await app.handlers.unlock({ password: PASSWORD })).toEqual({
      ok: true,
      value: { unlocked: true },
    });
    expect(app.stopWithError).not.toHaveBeenCalled();
  });

  it.each([undefined, 'texto', {}, { password: 5 }, { password: PASSWORD, extra: 1 }])(
    'answers invalid-input without stopping the app %#',
    async (input) => {
      await install();
      const app = launch();
      expect(codeOf(await app.handlers.unlock(input))).toBe('invalid-input');
      expect(codeOf(await app.handlers.startRecovery(input))).toBe('invalid-input');
      expect(app.stopWithError).not.toHaveBeenCalled();
    },
  );

  it('recovers with the code and starts the app once', async () => {
    const recoveryCode = await install();
    const app = launch();
    const { newRecoveryCode } = unwrap(await app.handlers.startRecovery({ recoveryCode }));
    expect(app.start).not.toHaveBeenCalled();
    unwrap(await app.handlers.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)));
    expect(app.start).toHaveBeenCalledTimes(1);
  });

  it('refuses every action with fictitious data and writes nothing', async () => {
    const app = launch({ usesFictitiousData: true });
    expect(stateOf(app)).toBe('fictitious');
    for (const result of [
      await app.handlers.startCreation(),
      await app.handlers.create(secrets(PASSWORD, UNKNOWN_CODE)),
      await app.handlers.unlock({ password: PASSWORD }),
      await app.handlers.chooseKeyFile(),
    ]) {
      expect(codeOf(result)).toBe('wrong-state');
    }
    expect(existsSync(keyFileIn())).toBe(false);
    expect(existsSync(dataIn())).toBe(false);
  });

  it('stops the app when the key does not match the data, changing nothing', async () => {
    const other = makeFolder();
    await install();
    await install(other, NEW_PASSWORD);
    writeFileSync(keyFileIn(), readFileSync(keyFileIn(other)));
    const dataBefore = readFileSync(dataIn());
    const app = launch();

    expect(codeOf(await app.handlers.unlock({ password: NEW_PASSWORD }))).toBe('startup-failed');
    expect(app.stopWithError).toHaveBeenCalledWith(expect.any(WrongKeyOrCorruptError));
    expect(app.start).not.toHaveBeenCalled();
    expect(readFileSync(dataIn()).equals(dataBefore)).toBe(true);
  });

  it('stops the app with the usual message when another program holds the data', async () => {
    await install();
    const first = launch();
    unwrap(await first.handlers.unlock({ password: PASSWORD }));
    const [{ db, key }] = opened.slice(-1) as [UnlockedSession];
    db.close();
    const holder = new Database(dataIn());
    holder.pragma("cipher = 'sqlcipher'");
    holder.pragma('legacy = 4');
    holder.pragma(toRawKeyPragma(key as DatabaseKey));
    holder.pragma('locking_mode = EXCLUSIVE');
    holder.exec('UPDATE contacts SET name = name');
    try {
      const app = launch();
      const result = await app.handlers.unlock({ password: PASSWORD });
      expect(codeOf(result)).toBe('startup-failed');
      expect(describeStartupError(app.stopWithError.mock.calls[0]?.[0])).toMatch(/otro programa/);
      expect(app.start).not.toHaveBeenCalled();
    } finally {
      holder.close();
    }
  }, 30_000);

  it('describes a missing key file without its path', () => {
    expect(describeStartupError(new KeyFileError('key-file-missing'))).toMatch(
      /Falta el archivo de clave/,
    );
  });
});

describe('choosing a key file when it is missing', () => {
  async function withoutKeyFile(): Promise<{ recoveryCode: string; saved: string }> {
    const recoveryCode = await install();
    const saved = join(makeFolder(), 'copia.db.clave');
    writeFileSync(saved, readFileSync(keyFileIn()));
    rmSync(keyFileIn());
    return { recoveryCode, saved };
  }

  async function foreignKeyFile(): Promise<string> {
    const other = makeFolder();
    await install(other, NEW_PASSWORD);
    return keyFileIn(other);
  }

  it('copies the chosen file only after its password opens the data', async () => {
    const { saved } = await withoutKeyFile();
    const app = launch({ picked: saved });
    expect(stateOf(app)).toBe('missing-key-file');
    expect(await app.handlers.chooseKeyFile()).toEqual({ ok: true, value: { chosen: true } });
    expect(stateOf(app)).toBe('unlock');
    expect(existsSync(keyFileIn())).toBe(false);

    expect(codeOf(await app.handlers.unlock({ password: WRONG_PASSWORD }))).toBe('wrong-password');
    expect(existsSync(keyFileIn())).toBe(false);

    unwrap(await app.handlers.unlock({ password: PASSWORD }));
    expect(readFileSync(keyFileIn()).equals(readFileSync(saved))).toBe(true);
    const names = opened.at(-1)?.db.prepare('SELECT name FROM contacts').pluck().all();
    expect(names).toEqual([INVENTED_NAME]);
  });

  it('also works with the recovery code of the chosen file', async () => {
    const { recoveryCode, saved } = await withoutKeyFile();
    const app = launch({ picked: saved });
    unwrap(await app.handlers.chooseKeyFile());
    const { newRecoveryCode } = unwrap(await app.handlers.startRecovery({ recoveryCode }));
    unwrap(await app.handlers.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)));
    expect(app.start).toHaveBeenCalledTimes(1);
  });

  it('leaves a way out and changes nothing after choosing the wrong file', async () => {
    const { saved } = await withoutKeyFile();
    const foreign = await foreignKeyFile();
    const dataBefore = readFileSync(dataIn());
    const app = launch({ picked: foreign });
    unwrap(await app.handlers.chooseKeyFile());

    expect(codeOf(await app.handlers.unlock({ password: NEW_PASSWORD }))).toBe('startup-failed');
    expect(app.stopWithError).toHaveBeenCalledWith(expect.any(WrongKeyOrCorruptError));
    expect(existsSync(keyFileIn())).toBe(false);
    expect(readFileSync(dataIn()).equals(dataBefore)).toBe(true);

    const restarted = launch({ picked: saved });
    expect(stateOf(restarted)).toBe('missing-key-file');
    unwrap(await restarted.handlers.chooseKeyFile());
    unwrap(await restarted.handlers.unlock({ password: PASSWORD }));
  });

  it('keeps the state when the dialog is cancelled or the file is damaged', async () => {
    await withoutKeyFile();
    const damaged = join(makeFolder(), 'mala.clave');
    writeFileSync(damaged, 'esto no es JSON');

    const cancelled = launch();
    expect(codeOf(await cancelled.handlers.chooseKeyFile())).toBe('key-file-not-chosen');
    const broken = launch({ picked: damaged });
    expect(codeOf(await broken.handlers.chooseKeyFile())).toBe('key-file-damaged');

    expect(stateOf(broken)).toBe('missing-key-file');
    expect(existsSync(keyFileIn())).toBe(false);
  });

  it('counts wrong passwords of the chosen file in the shared limiter', async () => {
    const { saved } = await withoutKeyFile();
    const app = launch({ picked: saved });
    unwrap(await app.handlers.chooseKeyFile());
    for (let count = 0; count < 5; count += 1) {
      await app.handlers.unlock({ password: WRONG_PASSWORD });
    }
    expect(codeOf(await app.handlers.unlock({ password: PASSWORD }))).toBe('too-many-attempts');
    expect(app.session.attempts.waitSeconds()).toBeGreaterThan(0);
    expect(existsSync(keyFileIn())).toBe(false);
  });

  const wrongAttempts = {
    'wrong-password': (app: ReturnType<typeof launch>) =>
      app.handlers.unlock({ password: WRONG_PASSWORD }),
    'wrong-recovery-code': (app: ReturnType<typeof launch>) =>
      app.handlers.startRecovery({ recoveryCode: UNKNOWN_CODE }),
  };

  async function withChosenFileAlreadyCopied() {
    const { recoveryCode, saved } = await withoutKeyFile();
    const app = launch({ picked: saved });
    unwrap(await app.handlers.chooseKeyFile());
    return { app, recoveryCode };
  }

  it.each(Object.entries(wrongAttempts))(
    'keeps counting %s after the chosen file was copied',
    async (expected, attempt) => {
      const { app, recoveryCode } = await withChosenFileAlreadyCopied();
      unwrap(await app.handlers.startRecovery({ recoveryCode }));
      expect(existsSync(keyFileIn())).toBe(true);

      const codes: Array<string | undefined> = [];
      for (let count = 0; count < 20; count += 1) codes.push(codeOf(await attempt(app)));

      expect(codes.slice(0, 5)).toEqual(Array(5).fill(expected));
      expect(codes.slice(5)).toEqual(Array(15).fill('too-many-attempts'));
      expect(app.session.attempts.waitSeconds()).toBeGreaterThan(0);
    },
  );

  it('keeps counting attempts that were queued while the file was being copied', async () => {
    const { app, recoveryCode } = await withChosenFileAlreadyCopied();

    const [recovery, ...results] = await Promise.all([
      app.handlers.startRecovery({ recoveryCode }),
      ...Array.from({ length: 20 }, () => wrongAttempts['wrong-password'](app)),
    ]);

    expect(recovery?.ok).toBe(true);
    expect(
      results.map(codeOf).filter((code) => code === 'too-many-attempts').length,
    ).toBeGreaterThan(9);
    expect(app.session.attempts.waitSeconds()).toBeGreaterThan(0);
  });

  it.each([
    ['unlock', (app: ReturnType<typeof launch>) => app.handlers.unlock({ password: PASSWORD })],
    [
      'startRecovery',
      (app: ReturnType<typeof launch>) =>
        app.handlers.startRecovery({ recoveryCode: UNKNOWN_CODE }),
    ],
  ])('forgets a chosen file that disappeared before %s', async (_name, attempt) => {
    const { saved } = await withoutKeyFile();
    const app = launch({ picked: saved });
    unwrap(await app.handlers.chooseKeyFile());
    rmSync(saved);

    const result = await attempt(app);

    expect(codeOf(result)).toBe('key-file-not-chosen');
    expect(result.ok ? '' : result.errors[0]?.message).toMatch(/[Vv]olvé a buscarlo/);
    expect(stateOf(app)).toBe('missing-key-file');
    expect(existsSync(keyFileIn())).toBe(false);
    expect(app.stopWithError).not.toHaveBeenCalled();
  });

  it('refuses to choose a file in any other state', async () => {
    await install();
    const app = launch();
    expect(codeOf(await app.handlers.chooseKeyFile())).toBe('wrong-state');
    expect(app.pickKeyFile).not.toHaveBeenCalled();
  });
});
