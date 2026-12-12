import { existsSync, renameSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3-multiple-ciphers';
import type { AppDatabase } from '../db/open';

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

function assertCopyIsUsable(copyPath: string, expectedVersion: unknown): void {
  let copy: Database.Database | undefined;
  try {
    copy = new Database(copyPath, { readonly: true, fileMustExist: true });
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

function discardPartialCopy(partialPath: string, copyError: unknown): void {
  try {
    rmSync(partialPath, { force: true });
  } catch (cleanupError) {
    throw new VerifiedCopyError(
      copyError instanceof VerifiedCopyError ? copyError.kind : 'copy-failed',
      { cause: new AggregateError([copyError, cleanupError]) },
    );
  }
}

export function writeVerifiedCopy(db: AppDatabase, targetPath: string): void {
  const partialPath = `${targetPath}.parcial`;
  if (existsSync(partialPath)) throw new VerifiedCopyError('copy-failed');
  try {
    db.prepare('VACUUM INTO ?').run(partialPath);
    assertCopyIsUsable(partialPath, db.pragma('user_version', { simple: true }));
    if (existsSync(targetPath)) throw new VerifiedCopyError('copy-failed');
    renameSync(partialPath, targetPath);
  } catch (error) {
    discardPartialCopy(partialPath, error);
    if (error instanceof VerifiedCopyError) throw error;
    throw new VerifiedCopyError('copy-failed', { cause: error });
  }
}
