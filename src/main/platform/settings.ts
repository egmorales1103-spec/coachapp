import type { AppDatabase } from '../db/open';
import { forgetUploads } from './access-repository';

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

export function saveEnrollment(db: AppDatabase, serverUrl: string, token: string): void {
  db.transaction(() => {
    db.prepare<[string, string]>(
      `INSERT INTO platform_settings (id, server_url, server_token) VALUES (1, ?, ?)
       ON CONFLICT (id) DO UPDATE SET server_url = excluded.server_url,
         server_token = excluded.server_token, events_cursor = 0`,
    ).run(serverUrl, token);
    forgetUploads(db);
  }).immediate();
}

export function saveEventsCursor(db: AppDatabase, cursor: number): void {
  db.prepare<[number]>('UPDATE platform_settings SET events_cursor = ? WHERE id = 1').run(cursor);
}

export function saveLastSync(db: AppDatabase, at: string): void {
  db.prepare<[string]>('UPDATE platform_settings SET last_synced_at = ? WHERE id = 1').run(at);
}
