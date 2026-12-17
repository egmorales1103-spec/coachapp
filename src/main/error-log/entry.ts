import { getSystemErrorMap } from 'node:util';
import type { IPC } from '../../shared/ipc';
import { readOwnField } from '../../shared/own-field';
import type { SecurityErrorCode } from '../../shared/security';
import type { VerifiedCopyErrorKind } from '../backup/verified-copy';
import type { InvalidDatabaseKeyError, WrongKeyOrCorruptError } from '../db/database-key';
import type { MigrationErrorKind } from '../db/migrate';
import type { PremigrationCopyErrorKind } from '../db/premigration-copy';
import type { KeyFileErrorKind } from '../security/key-file';

export type LogArea =
  | (typeof IPC)[keyof typeof IPC]
  | 'startup'
  | 'backup'
  | 'restore'
  | 'security'
  | 'day-watcher'
  | 'window'
  | 'uncaught';

export interface LogEntry {
  at: string;
  version: string;
  area: LogArea;
  problem: string;
  name: string;
  code: string | null;
  place: string | null;
}

type OwnKind =
  | KeyFileErrorKind
  | VerifiedCopyErrorKind
  | PremigrationCopyErrorKind
  | MigrationErrorKind
  | SecurityErrorCode
  | InvalidDatabaseKeyError['kind']
  | WrongKeyOrCorruptError['kind'];

const OWN_KINDS: Record<OwnKind, true> = {
  'already-unlocked': true,
  'copy-failed': true,
  'copy-invalid': true,
  'creation-not-started': true,
  'encryption-failed': true,
  'encryption-not-enough-space': true,
  failed: true,
  'invalid-database': true,
  'invalid-input': true,
  'invalid-key': true,
  'invalid-list': true,
  'key-derivation-failed': true,
  'key-file-damaged': true,
  'key-file-missing': true,
  'key-file-not-chosen': true,
  'key-file-unreadable': true,
  'key-file-unsupported-version': true,
  'key-file-write-failed': true,
  'newer-database': true,
  'password-blank': true,
  'password-invalid': true,
  'password-invisible-character': true,
  'password-mismatch': true,
  'password-too-long': true,
  'password-too-short': true,
  'recovery-code-mismatch': true,
  'recovery-not-started': true,
  'too-many-attempts': true,
  'wrong-key-or-corrupt': true,
  'wrong-password': true,
  'wrong-recovery-code': true,
  'wrong-state': true,
};

const KNOWN_NAMES = new Set([
  'AggregateError',
  'Error',
  'FictitiousDataError',
  'InvalidDatabaseKeyError',
  'KeyFileError',
  'MigrationError',
  'PremigrationCopyError',
  'RangeError',
  'ReferenceError',
  'SecurityError',
  'SqliteError',
  'SyntaxError',
  'TypeError',
  'VerifiedCopyError',
  'WrongKeyOrCorruptError',
]);

const SYSTEM_CODES = new Set([...getSystemErrorMap().values()].map(([name]) => name));
const LIBRARY_CODE = /^(?:SQLITE_[A-Z_]{1,60}|ERR_[A-Z0-9_]{1,60})$/;
const CAUSE_DEPTH = 3;
const STACK_FRAME = /^\s*at (?:.*? \()?(.+):(\d{1,7}):(\d{1,7})\)?\s*$/;
const SOURCE_FILE_NAME = /^[\w.-]{1,80}\.(?:[cm]?[jt]sx?|html)$/;

function readProperty(value: unknown, property: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  try {
    return (value as Record<string, unknown>)[property];
  } catch {
    return undefined;
  }
}

function causeChainOf(error: unknown): unknown[] {
  const chain = [error];
  let current = error;
  for (let depth = 0; depth < CAUSE_DEPTH; depth += 1) {
    current = readProperty(current, 'cause') ?? readProperty(readProperty(current, 'errors'), '0');
    if (current === undefined) break;
    chain.push(current);
  }
  return chain;
}

const isTechnicalCode = (value: unknown): value is string =>
  typeof value === 'string' && (SYSTEM_CODES.has(value) || LIBRARY_CODE.test(value));

const isOwnKind = (value: unknown): value is OwnKind =>
  typeof value === 'string' && readOwnField(OWN_KINDS, value) === true;

function codeOf(error: unknown): string | null {
  const chain = causeChainOf(error);
  const technical = chain.map((item) => readProperty(item, 'code')).find(isTechnicalCode);
  if (technical !== undefined) return technical;
  const own = chain
    .flatMap((item) => [readProperty(item, 'kind'), readProperty(item, 'code')])
    .find(isOwnKind);
  return own ?? null;
}

function nameOf(error: unknown): string {
  const name = readProperty(error, 'name');
  return typeof name === 'string' && KNOWN_NAMES.has(name) ? name : 'Error';
}

function framesOf(error: unknown): string | null {
  const stack = readProperty(error, 'stack');
  const message = readProperty(error, 'message');
  if (typeof stack !== 'string') return null;
  if (message !== undefined && typeof message !== 'string') return null;
  const header = message || readProperty(error, 'name');
  if (typeof header !== 'string' || header === '') return stack;
  const start = stack.indexOf(header);
  if (start >= 0) return stack.slice(start + header.length);
  return message ? null : stack;
}

function placeOfFrame(line: string): string | null {
  const match = STACK_FRAME.exec(line);
  if (match === null) return null;
  const [, location = '', row, column] = match;
  if (location.startsWith('node:') || location.includes('node_modules')) return null;
  const fileName = location.split('?')[0]?.split(/[\\/]/).at(-1) ?? '';
  return SOURCE_FILE_NAME.test(fileName) ? `${fileName}:${row}:${column}` : null;
}

function placeOf(error: unknown): string | null {
  for (const line of framesOf(error)?.split('\n') ?? []) {
    const place = placeOfFrame(line);
    if (place !== null) return place;
  }
  return null;
}

export interface LogEntryInput {
  at: Date;
  version: string;
  area: LogArea;
  problem: string;
  error?: unknown;
}

export function toLogEntry({ at, version, area, problem, error }: LogEntryInput): LogEntry {
  return {
    at: at.toISOString(),
    version,
    area,
    problem,
    name: nameOf(error),
    code: codeOf(error),
    place: placeOf(error),
  };
}

export interface ConsoleMessage {
  level: string;
  message: string;
  lineNumber: number;
  sourceId: string;
}

export function uncaughtInterfaceError({
  level,
  message,
  lineNumber,
  sourceId,
}: ConsoleMessage): { stack: string } | null {
  if (level !== 'error' || !message.startsWith('Uncaught')) return null;
  return { stack: `at ${sourceId}:${lineNumber}:0` };
}

export function goneProcessError(reason: string, exitCode: number): { code: string } {
  const cause = reason.toUpperCase().replaceAll('-', '_');
  return { code: `ERR_PROCESS_${cause}_EXIT_${exitCode >>> 0}` };
}
