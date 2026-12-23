import Database from 'better-sqlite3-multiple-ciphers';
import {
  type ClientEvent,
  readClientEvent,
  type SequencedEvent,
} from '../../shared/platform/client-events';
import {
  field,
  InputError,
  readInteger,
  readRecord,
  readUuid,
  toResult,
} from '../../shared/platform/input';
import { logError } from '../error-log/error-log';
import { findContactOfClient, markJoined } from './access-repository';
import type { PlatformContext } from './context';
import { insertClientEvent, markDeletionRequested } from './events-repository';
import { readSettings, saveEventsCursor } from './settings';

const NO_SEQUENCE = 0;

const readSequence = (input: unknown): number =>
  readInteger(field(readRecord(input, 'Registro'), 'sequence'), {
    label: 'Número de registro',
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
  });

function readSequencedEvent(input: unknown): SequencedEvent {
  const entry = readRecord(input, 'Registro');
  return {
    sequence: readSequence(entry),
    clientId: readUuid(field(entry, 'clientId'), 'Cliente'),
    event: readClientEvent(field(entry, 'event')),
  };
}

const isConstraintViolation = (error: unknown): boolean =>
  error instanceof Database.SqliteError && error.code.startsWith('SQLITE_CONSTRAINT');

function saveEvent(
  { db }: PlatformContext,
  contactId: number,
  clientId: string,
  event: ClientEvent,
  receivedAt: string,
): void {
  if (!insertClientEvent(db, contactId, event, receivedAt)) return;
  markJoined(db, clientId, receivedAt);
  if (event.type === 'deletion-request') markDeletionRequested(db, clientId, event.requestedAt);
}

function saveEntry(context: PlatformContext, input: unknown, receivedAt: string): void {
  const entry = toResult(() => readSequencedEvent(input));
  if (!entry.ok) {
    logError('platform:sync', 'event-invalid');
    return;
  }
  const { clientId, event } = entry.value;
  const contactId = findContactOfClient(context.db, clientId);
  if (contactId === undefined) {
    logError('platform:sync', 'event-client-unknown');
    return;
  }
  try {
    context.db.transaction(() => saveEvent(context, contactId, clientId, event, receivedAt))();
  } catch (error) {
    if (!isConstraintViolation(error)) throw error;
    logError('platform:sync', 'event-invalid', error);
  }
}

function sequenceOf(input: unknown): number {
  try {
    return readSequence(input);
  } catch (error) {
    if (error instanceof InputError) return NO_SEQUENCE;
    throw error;
  }
}

export function saveEventsPage(context: PlatformContext, events: readonly unknown[]): number {
  const { db } = context;
  return db
    .transaction(() => {
      const receivedAt = context.now().toISOString();
      let cursor = readSettings(db).events_cursor;
      for (const entry of events) {
        saveEntry(context, entry, receivedAt);
        cursor = Math.max(cursor, sequenceOf(entry));
      }
      saveEventsCursor(db, cursor);
      return cursor;
    })
    .immediate();
}
