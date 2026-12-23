import type { AppDatabase } from '../db/open';
import { assignRevocationsWithoutConnection, forgetUploads } from './access-repository';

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
  id: number;
  token: string;
}

export const listOtherConnections = (db: AppDatabase, serverUrl: string): ServerConnection[] =>
  db
    .prepare<[string], ServerConnection>(
      `SELECT id, server_token AS token FROM server_connections
       WHERE server_url = ? AND id IS NOT (SELECT connection_id FROM platform_settings WHERE id = 1)
       ORDER BY id DESC`,
    )
    .all(serverUrl);

export function switchConnection(db: AppDatabase, connectionId: number): void {
  db.transaction(() => {
    db.prepare('INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING').run();
    db.prepare(
      `UPDATE server_connections SET events_cursor = s.events_cursor
       FROM platform_settings s WHERE s.connection_id = server_connections.id`,
    ).run();
    db.prepare<[number]>(
      `UPDATE platform_settings SET connection_id = c.id, server_url = c.server_url,
         server_token = c.server_token, events_cursor = c.events_cursor
       FROM server_connections c WHERE c.id = ?`,
    ).run(connectionId);
    assignRevocationsWithoutConnection(db);
    forgetUploads(db);
  }).immediate();
}

export function saveEnrollment(db: AppDatabase, serverUrl: string, token: string): void {
  db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare<[string, string]>(
        'INSERT INTO server_connections (server_url, server_token) VALUES (?, ?)',
      )
      .run(serverUrl, token);
    switchConnection(db, Number(lastInsertRowid));
    db.prepare<[string, number | bigint]>(
      `DELETE FROM server_connections AS s WHERE s.server_url = ? AND s.id <> ?
         AND NOT EXISTS (SELECT 1 FROM possible_accesses WHERE connection_id = s.id)
         AND NOT EXISTS (SELECT 1 FROM client_revocations WHERE connection_id = s.id)`,
    ).run(serverUrl, lastInsertRowid);
  }).immediate();
}

export function saveEventsCursor(db: AppDatabase, cursor: number): void {
  db.prepare<[number]>('UPDATE platform_settings SET events_cursor = ? WHERE id = 1').run(cursor);
}

export function saveLastSync(db: AppDatabase, at: string): void {
  db.prepare<[string]>('UPDATE platform_settings SET last_synced_at = ? WHERE id = 1').run(at);
}
