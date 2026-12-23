import type { Migration } from '../migrate';

const UID_CHECK = `CHECK (typeof(uid) = 'text' AND length(uid) = 36)`;

const INSTANT_CHECK = (column: string) =>
  `CHECK (${column} IS NULL OR (typeof(${column}) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS ${column}))`;

const CREATE_CLIENT_REVOCATIONS = `
CREATE TABLE client_revocations_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL ${UID_CHECK},
  contact_id INTEGER REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  revoked_at TEXT NOT NULL ${INSTANT_CHECK('revoked_at')},
  uploaded_at TEXT ${INSTANT_CHECK('uploaded_at')},
  server_url TEXT CHECK (server_url IS NULL OR (typeof(server_url) = 'text' AND server_url <> ''))
)`;

const CREATE_PREVIOUS_SERVERS = `
CREATE TABLE previous_servers (
  server_url TEXT PRIMARY KEY CHECK (typeof(server_url) = 'text' AND server_url <> ''),
  server_token TEXT NOT NULL CHECK (typeof(server_token) = 'text' AND server_token <> ''),
  events_cursor INTEGER NOT NULL CHECK (typeof(events_cursor) = 'integer' AND events_cursor >= 0)
) WITHOUT ROWID`;

const CREATE_PREVIOUS_ACCESSES = `
CREATE TABLE previous_accesses (
  server_url TEXT NOT NULL REFERENCES previous_servers(server_url) ON DELETE CASCADE,
  uid TEXT NOT NULL ${UID_CHECK},
  PRIMARY KEY (server_url, uid)
) WITHOUT ROWID`;

export const rememberPreviousServers: Migration = {
  version: 7,
  description: 'servidor de cada retiro y conexiones anteriores',
  up: (db) => {
    db.exec(CREATE_CLIENT_REVOCATIONS);
    db.exec(
      `INSERT INTO client_revocations_next (id, uid, contact_id, revoked_at, uploaded_at, server_url)
       SELECT id, uid, contact_id, revoked_at, uploaded_at,
         (SELECT server_url FROM platform_settings WHERE id = 1)
       FROM client_revocations`,
    );
    db.exec('DROP TABLE client_revocations');
    db.exec('ALTER TABLE client_revocations_next RENAME TO client_revocations');
    db.exec(
      "CREATE UNIQUE INDEX client_revocations_by_server ON client_revocations (uid, COALESCE(server_url, ''))",
    );
    db.exec(CREATE_PREVIOUS_SERVERS);
    db.exec(CREATE_PREVIOUS_ACCESSES);
  },
};
