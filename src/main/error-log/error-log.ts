import { appendFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type LogArea, toLogEntry } from './entry';

export const ERROR_LOG_FILE = 'errores.log';
export const PREVIOUS_ERROR_LOG_FILE = 'errores.1.log';
export const ERROR_LOG_MAX_BYTES = 512 * 1024;
export const REPEAT_WINDOW_MS = 60 * 60 * 1000;

export interface ErrorLogOptions {
  folder: string;
  version: string;
  now?: () => Date;
}

interface Repetition {
  writtenAt: number;
  omitted: number;
}

interface ErrorLog extends Required<ErrorLogOptions> {
  repetitions: Map<string, Repetition>;
  hasWarned: boolean;
}

let errorLog: ErrorLog | null = null;

export function configureErrorLog({ folder, version, now = () => new Date() }: ErrorLogOptions) {
  errorLog = { folder, version, now, repetitions: new Map(), hasWarned: false };
}

function rotateIfFull(folder: string, incomingBytes: number): void {
  const path = join(folder, ERROR_LOG_FILE);
  const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
  if (size + incomingBytes > ERROR_LOG_MAX_BYTES) {
    renameSync(path, join(folder, PREVIOUS_ERROR_LOG_FILE));
  }
}

function write(log: ErrorLog, area: LogArea, problem: string, error: unknown): void {
  const { folder, version, now, repetitions } = log;
  const at = now();
  const entry = toLogEntry({ at, version, area, problem, error });
  const signature = JSON.stringify([area, problem, entry.code, entry.place]);
  const previous = repetitions.get(signature);
  if (previous && at.getTime() - previous.writtenAt < REPEAT_WINDOW_MS) {
    previous.omitted += 1;
    return;
  }
  const line = `${JSON.stringify({ ...entry, repeated: previous?.omitted ?? 0 })}\n`;
  rotateIfFull(folder, Buffer.byteLength(line));
  appendFileSync(join(folder, ERROR_LOG_FILE), line);
  repetitions.set(signature, { writtenAt: at.getTime(), omitted: 0 });
}

export function logError(area: LogArea, problem: string, error?: unknown): void {
  const log = errorLog;
  if (log === null) return;
  try {
    write(log, area, problem, error);
  } catch {
    if (log.hasWarned) return;
    log.hasWarned = true;
    console.warn('No se pudo escribir en el registro de errores.');
  }
}
