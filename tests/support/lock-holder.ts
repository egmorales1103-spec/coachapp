import { spawn } from 'node:child_process';
import { join } from 'node:path';

export type LockMode = 'IMMEDIATE' | 'EXCLUSIVE';

export interface LockHolder {
  locked: Promise<void>;
  exitCode: Promise<number | null>;
  stop: () => Promise<void>;
}

const REPO_ROOT = join(__dirname, '..', '..');

const LOCK_HOLDER_SCRIPT = `
const Database = require('better-sqlite3-multiple-ciphers');
const [databasePath, mode, holdMs] = process.argv.slice(1);
const db = new Database(databasePath);
db.exec('BEGIN ' + mode);
setTimeout(() => {
  db.exec('ROLLBACK');
  db.close();
}, Number(holdMs));
process.stdout.write('locked\\n');
`;

export function startLockHolder(databasePath: string, mode: LockMode, holdMs: number): LockHolder {
  const child = spawn(
    process.execPath,
    ['-e', LOCK_HOLDER_SCRIPT, databasePath, mode, `${holdMs}`],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let errorOutput = '';
  child.stderr.on('data', (chunk) => {
    errorOutput += String(chunk);
  });
  const exitCode = new Promise<number | null>((resolve) => {
    child.on('close', (code) => resolve(code));
    child.on('error', () => resolve(null));
  });
  const locked = new Promise<void>((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('locked')) resolve();
    });
    child.on('error', reject);
    child.on('close', (code) =>
      reject(
        new Error(`el proceso que bloquea terminó con ${code} antes de bloquear: ${errorOutput}`),
      ),
    );
  });
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exitCode;
  };
  return { locked, exitCode, stop };
}
