import type { AppDatabase } from '../db/open';
import {
  assignRevocationsWithoutServer,
  forgetUploads,
  rememberAccessesOn,
} from './access-repository';

export interface PlatformSettings {
  coach_name: string;
  server_url: string | null;
  server_token: string | null;
  events_cursor: number;
  last_synced_at: string | null;
}

const DEFAULT_SETTINGS: PlatformSettings = {
  coach_name: '',
  server_url: null,
  server_token: null,
  events_cursor: 0,
  last_synced_at: null,
};

export const readSettings = (db: AppDatabase): PlatformSettings =>
  db
    .prepare<[], PlatformSettings>(
      'SELECT coach_name, server_url, server_token, events_cursor, last_synced_at FROM platform_settings WHERE id = 1',
    )
    .get() ?? DEFAULT_SETTINGS;

export function saveCoachName(db: AppDatabase, name: string): void {
  db.prepare<[string]>(
    'INSERT INTO platform_settings (id, coach_name) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET coach_name = excluded.coach_name',
  ).run(name);
}

export interface ServerConnection {
  serverUrl: string;
  token: string;
  eventsCursor: number;
}

export const findPreviousServer = (
  db: AppDatabase,
  serverUrl: string,
): ServerConnection | undefined =>
  db
    .prepare<[string], ServerConnection>(
      `SELECT server_url AS serverUrl, server_token AS token, events_cursor AS eventsCursor
       FROM previous_servers WHERE server_url = ?`,
    )
    .get(serverUrl);

function rememberServer(db: AppDatabase, nextUrl: string): void {
  const { server_url, server_token, events_cursor } = readSettings(db);
  if (server_url === null || server_token === null || server_url === nextUrl) return;
  db.prepare<[string, string, number]>(
    `INSERT INTO previous_servers (server_url, server_token, events_cursor) VALUES (?, ?, ?)
     ON CONFLICT (server_url) DO UPDATE SET server_token = excluded.server_token,
       events_cursor = excluded.events_cursor`,
  ).run(server_url, server_token, events_cursor);
  rememberAccessesOn(db, server_url);
}

export function saveConnection(
  db: AppDatabase,
  { serverUrl, token, eventsCursor }: ServerConnection,
): void {
  db.transaction(() => {
    rememberServer(db, serverUrl);
    db.prepare<[string]>('DELETE FROM previous_servers WHERE server_url = ?').run(serverUrl);
    db.prepare<[string, string, number]>(
      `INSERT INTO platform_settings (id, server_url, server_token, events_cursor)
       VALUES (1, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET server_url = excluded.server_url,
         server_token = excluded.server_token, events_cursor = excluded.events_cursor`,
    ).run(serverUrl, token, eventsCursor);
    assignRevocationsWithoutServer(db, serverUrl);
    forgetUploads(db);
  }).immediate();
}

export const saveEnrollment = (db: AppDatabase, serverUrl: string, token: string): void =>
  saveConnection(db, { serverUrl, token, eventsCursor: 0 });

export function saveEventsCursor(db: AppDatabase, cursor: number): void {
  db.prepare<[number]>('UPDATE platform_settings SET events_cursor = ? WHERE id = 1').run(cursor);
}

export function saveLastSync(db: AppDatabase, at: string): void {
  db.prepare<[string]>('UPDATE platform_settings SET last_synced_at = ? WHERE id = 1').run(at);
}
