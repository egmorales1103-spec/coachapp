import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isPlainSqliteFile } from '../src/main/db/file-header';
import { MIGRATIONS } from '../src/main/db/migrations';
import { openDatabase } from '../src/main/db/open';
import { readStartupState } from '../src/main/security/startup-state';

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-estado-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

function writePlainDatabase(): void {
  const db = openDatabase(join(folder, 'datos.db'), MIGRATIONS, { isDevelopment: true });
  db.close();
}

const writeKeyFileStub = () => writeFileSync(join(folder, 'datos.db.clave'), '{}');
const writeEncryptedLookingData = () => writeFileSync(join(folder, 'datos.db'), randomBytes(4096));

describe('readStartupState', () => {
  it('create: no data and no key file', () => {
    expect(readStartupState(folder)).toEqual({ status: 'create', encryptionPending: false });
  });

  it('create: an empty datos.db counts as no data', () => {
    writeFileSync(join(folder, 'datos.db'), '');
    expect(readStartupState(folder).status).toBe('create');
  });

  it('protect-existing: plain data without key file', () => {
    writePlainDatabase();
    expect(readStartupState(folder)).toEqual({
      status: 'protect-existing',
      encryptionPending: false,
    });
  });

  it('unlock: key file and encrypted-looking data', () => {
    writeKeyFileStub();
    writeEncryptedLookingData();
    expect(readStartupState(folder)).toEqual({ status: 'unlock', encryptionPending: false });
  });

  it('unlock with pending encryption: key file and plain data', () => {
    writeKeyFileStub();
    writePlainDatabase();
    expect(readStartupState(folder)).toEqual({ status: 'unlock', encryptionPending: true });
  });

  it('unlock without data: key file only', () => {
    writeKeyFileStub();
    expect(readStartupState(folder)).toEqual({ status: 'unlock', encryptionPending: false });
  });

  it('missing-key-file: data that is not plain SQLite and no key file', () => {
    writeEncryptedLookingData();
    expect(readStartupState(folder).status).toBe('missing-key-file');
  });

  it('does not create files or touch datos.db', () => {
    writeKeyFileStub();
    writeEncryptedLookingData();
    const before = statSync(join(folder, 'datos.db')).mtimeMs;
    const names = readdirSync(folder).sort();
    readStartupState(folder);
    expect(readdirSync(folder).sort()).toEqual(names);
    expect(statSync(join(folder, 'datos.db')).mtimeMs).toBe(before);
  });
});

describe('isPlainSqliteFile', () => {
  it('recognises the plain header and rejects other content', () => {
    writePlainDatabase();
    expect(isPlainSqliteFile(join(folder, 'datos.db'))).toBe(true);
    writeFileSync(join(folder, 'otro.db'), 'corto');
    expect(isPlainSqliteFile(join(folder, 'otro.db'))).toBe(false);
  });

  it('fails when the file does not exist instead of answering false', () => {
    expect(() => isPlainSqliteFile(join(folder, 'no-existe.db'))).toThrow();
  });
});
