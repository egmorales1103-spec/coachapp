import { scrypt } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppDatabase } from '../src/main/db/open';
import type { KdfParams } from '../src/main/security/key-file';
import { SecuritySession, type UnlockedSession } from '../src/main/security/session';
import { fixedSecurityError, type SecurityError } from '../src/shared/security';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, scrypt: vi.fn(actual.scrypt) };
});

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'clave-de-prueba-uno';
const NEW_PASSWORD = 'clave-de-prueba-dos';
const DERIVATION_DELAY_MS = 80;

let folder: string;
let opened: AppDatabase[];
let realScrypt: unknown;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-concurrencia-'));
  opened = [];
  realScrypt = vi.mocked(scrypt).getMockImplementation();
});

afterEach(() => {
  vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

const newSession = () =>
  new SecuritySession({ folder, isDevelopment: true, kdfParams: SMALL_PARAMS });

const secrets = (password: string, code: string) => ({
  password,
  passwordRepeat: password,
  recoveryCodeConfirmation: code,
});

function delayDerivations(): void {
  vi.mocked(scrypt).mockImplementation(((...args: unknown[]) => {
    setTimeout(() => (realScrypt as (...inner: unknown[]) => void)(...args), DERIVATION_DELAY_MS);
  }) as unknown as typeof scrypt);
}

function keep(session: UnlockedSession): UnlockedSession {
  opened.push(session.db);
  return session;
}

async function install(): Promise<string> {
  const session = newSession();
  const { recoveryCode } = await session.startCreation();
  keep(await session.completeCreation(secrets(PASSWORD, recoveryCode))).db.close();
  return recoveryCode;
}

function fulfilledSessions(results: PromiseSettledResult<unknown>[]): UnlockedSession[] {
  return results.flatMap((result) =>
    result.status === 'fulfilled' && (result.value as UnlockedSession).db !== undefined
      ? [keep(result.value as UnlockedSession)]
      : [],
  );
}

function rejectionCodes(results: PromiseSettledResult<unknown>[]): string[] {
  return results.flatMap((result) =>
    result.status === 'rejected' ? [(result.reason as SecurityError).code] : [],
  );
}

describe('operations of one session do not overlap', () => {
  it('startRecovery in flight cannot zero the key that completeRecovery returns', async () => {
    const recoveryCode = await install();
    const session = newSession();
    const { newRecoveryCode } = await session.startRecovery({ recoveryCode });
    delayDerivations();
    const results = await Promise.allSettled([
      session.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)),
      session.startRecovery({ recoveryCode }),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);

    const [unlocked] = fulfilledSessions(results);
    expect(unlocked).toBeDefined();
    expect(unlocked?.key.some((byte) => byte !== 0)).toBe(true);
    expect(rejectionCodes(results)).toEqual(['already-unlocked']);
    unlocked?.db.close();

    const reopened = keep(await newSession().unlock({ password: NEW_PASSWORD }));
    expect(Buffer.from(reopened.key).equals(Buffer.from(unlocked?.key ?? []))).toBe(true);
  });

  it('a pending key is not replaced while completeRecovery is using it', async () => {
    const recoveryCode = await install();
    const session = newSession();
    const first = await session.startRecovery({ recoveryCode });
    delayDerivations();
    const results = await Promise.allSettled([
      session.completeRecovery(secrets(NEW_PASSWORD, first.newRecoveryCode)),
      session.startRecovery({ recoveryCode }),
      session.startRecovery({ recoveryCode }),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
    expect(fulfilledSessions(results)).toHaveLength(1);
    expect(rejectionCodes(results)).toEqual(['already-unlocked', 'already-unlocked']);
  });

  it('unlock and completeRecovery together never leave two open connections', async () => {
    const recoveryCode = await install();
    const session = newSession();
    const { newRecoveryCode } = await session.startRecovery({ recoveryCode });
    delayDerivations();
    const results = await Promise.allSettled([
      session.unlock({ password: PASSWORD }),
      session.completeRecovery(secrets(NEW_PASSWORD, newRecoveryCode)),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
    expect(fulfilledSessions(results)).toHaveLength(1);
    expect(rejectionCodes(results)).toEqual(['already-unlocked']);
    expect(opened.filter((db) => db.open)).toHaveLength(1);
  });

  it('two unlocks together leave one connection and one already-unlocked', async () => {
    await install();
    const session = newSession();
    delayDerivations();
    const results = await Promise.allSettled([
      session.unlock({ password: PASSWORD }),
      session.unlock({ password: PASSWORD }),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
    expect(fulfilledSessions(results)).toHaveLength(1);
    expect(rejectionCodes(results)).toEqual(['already-unlocked']);
  });

  it('two creations together leave one database and one already-unlocked', async () => {
    const session = newSession();
    const { recoveryCode } = await session.startCreation();
    delayDerivations();
    const results = await Promise.allSettled([
      session.completeCreation(secrets(PASSWORD, recoveryCode)),
      session.completeCreation(secrets(PASSWORD, recoveryCode)),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
    expect(fulfilledSessions(results)).toHaveLength(1);
    expect(rejectionCodes(results)).toEqual(['already-unlocked']);
  });

  it('an operation waiting its turn reads the state again when it starts', async () => {
    const recoveryCode = await install();
    const session = newSession();
    delayDerivations();
    const results = await Promise.allSettled([
      session.unlock({ password: PASSWORD }),
      session.startRecovery({ recoveryCode }),
      session.completeRecovery(secrets(NEW_PASSWORD, 'AAAA-AAAA-AAAA-AAAA-AAAA')),
    ]);
    vi.mocked(scrypt).mockImplementation(realScrypt as typeof scrypt);
    expect(fulfilledSessions(results)).toHaveLength(1);
    expect(rejectionCodes(results)).toEqual(['already-unlocked', 'already-unlocked']);
  });

  it('keeps five wrong-password and ninety-five too-many-attempts for 100 parallel calls', async () => {
    await install();
    const session = newSession();
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => session.unlock({ password: 'contrasena-incorrecta' })),
    );
    const codes = rejectionCodes(results);
    expect(codes.filter((code) => code === 'wrong-password')).toHaveLength(5);
    expect(codes.filter((code) => code === 'too-many-attempts')).toHaveLength(95);
  });
});

describe('every failure comes out as a rejected promise', () => {
  const invalid = { extra: 1 };
  const calls: [string, (session: SecuritySession) => Promise<unknown>, string][] = [
    ['unlock', (session) => session.unlock(invalid), 'invalid-input'],
    ['startRecovery', (session) => session.startRecovery(invalid), 'invalid-input'],
    ['completeCreation', (session) => session.completeCreation(invalid), 'wrong-state'],
    ['completeRecovery', (session) => session.completeRecovery(invalid), 'invalid-input'],
  ];

  it.each(calls)('%s does not throw synchronously', async (_name, call, expectedCode) => {
    await install();
    const session = newSession();
    let promise: Promise<unknown> | undefined;
    expect(() => {
      promise = call(session);
    }).not.toThrow();
    const error = await (promise as Promise<unknown>).catch((caught: unknown) => caught);
    expect((error as SecurityError).code).toBe(expectedCode);
    expect((error as SecurityError).message).toBe(
      fixedSecurityError(expectedCode as 'invalid-input' | 'wrong-state').message,
    );
  });

  it('startCreation does not throw synchronously when the state does not allow it', async () => {
    await install();
    const session = newSession();
    let promise: Promise<unknown> | undefined;
    expect(() => {
      promise = session.startCreation();
    }).not.toThrow();
    const error = await (promise as Promise<unknown>).catch((caught: unknown) => caught);
    expect((error as SecurityError).code).toBe('wrong-state');
  });
});
