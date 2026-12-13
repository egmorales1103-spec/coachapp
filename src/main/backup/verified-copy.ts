import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3-multiple-ciphers';
import { type DatabaseKey, parseDatabaseKey, toRawKeyPragma } from '../db/database-key';
import type { AppDatabase } from '../db/open';
import { readKeyFile } from '../security/key-file';

export type VerifiedCopyErrorKind = 'copy-failed' | 'copy-invalid';

export class VerifiedCopyError extends Error {
  constructor(
    readonly kind: VerifiedCopyErrorKind,
    options?: ErrorOptions,
  ) {
    super(kind, options);
    this.name = 'VerifiedCopyError';
  }
}

export interface CopyProtection {
  key: DatabaseKey;
  keyFilePath: string;
}

export const KEY_FILE_SUFFIX = '.clave';

export function toCopyProtection(
  key: DatabaseKey | undefined,
  keyFilePath: string | undefined,
): CopyProtection | undefined {
  if (key === undefined) return undefined;
  if (keyFilePath === undefined) throw new VerifiedCopyError('copy-failed');
  return { key, keyFilePath };
}

function assertCopyIsUsable(
  copyPath: string,
  expectedVersion: unknown,
  key: DatabaseKey | undefined,
): void {
  let copy: Database.Database | undefined;
  try {
    copy = new Database(copyPath, { readonly: true, fileMustExist: true });
    if (key !== undefined) {
      copy.pragma("cipher = 'sqlcipher'");
      copy.pragma('legacy = 4');
      copy.pragma(toRawKeyPragma(key));
    }
    const integrity = copy.pragma('integrity_check', { simple: true });
    const version = copy.pragma('user_version', { simple: true });
    if (integrity !== 'ok' || version !== expectedVersion) {
      throw new Error('La copia no coincide con el original');
    }
  } catch (cause) {
    throw new VerifiedCopyError('copy-invalid', { cause });
  } finally {
    copy?.close();
  }
}

function copyKeyFileExactly(keyFilePath: string, targetKeyFilePath: string): void {
  readKeyFile(keyFilePath);
  const bytes = readFileSync(keyFilePath);
  const partialPath = `${targetKeyFilePath}.parcial`;
  writeFileSync(partialPath, bytes, { flush: true });
  if (!readFileSync(partialPath).equals(bytes)) throw new VerifiedCopyError('copy-failed');
  renameSync(partialPath, targetKeyFilePath);
}

function discardLeftovers(paths: readonly string[], copyError: unknown): void {
  const cleanupErrors: unknown[] = [];
  for (const path of paths) {
    try {
      rmSync(path, { force: true });
    } catch (cleanupError) {
      cleanupErrors.push(cleanupError);
    }
  }
  if (cleanupErrors.length > 0) {
    throw new VerifiedCopyError(
      copyError instanceof VerifiedCopyError ? copyError.kind : 'copy-failed',
      { cause: new AggregateError([copyError, ...cleanupErrors]) },
    );
  }
}

export function writeVerifiedCopy(
  db: AppDatabase,
  targetPath: string,
  protection?: CopyProtection,
): void {
  const key = protection === undefined ? undefined : parseDatabaseKey(protection.key);
  const partialPath = `${targetPath}.parcial`;
  const targetKeyFilePath = `${targetPath}${KEY_FILE_SUFFIX}`;
  if (existsSync(partialPath)) throw new VerifiedCopyError('copy-failed');
  const leftovers = [partialPath];
  try {
    db.prepare('VACUUM INTO ?').run(partialPath);
    assertCopyIsUsable(partialPath, db.pragma('user_version', { simple: true }), key);
    if (existsSync(targetPath)) throw new VerifiedCopyError('copy-failed');
    if (protection !== undefined) {
      leftovers.push(`${targetKeyFilePath}.parcial`, targetKeyFilePath);
      copyKeyFileExactly(protection.keyFilePath, targetKeyFilePath);
    }
    renameSync(partialPath, targetPath);
  } catch (error) {
    discardLeftovers(leftovers, error);
    if (error instanceof VerifiedCopyError) throw error;
    throw new VerifiedCopyError('copy-failed', { cause: error });
  }
}
