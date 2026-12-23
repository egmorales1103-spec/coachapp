import type { Migration } from '../migrate';

const UID_CHECK = `CHECK (typeof(uid) = 'text' AND length(uid) = 36)`;

const INSTANT_CHECK = (column: string) =>
  `CHECK (${column} IS NULL OR (typeof(${column}) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS ${column}))`;

const CREATE_SERVER_CONNECTIONS = `
CREATE TABLE server_connections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_url TEXT NOT NULL CHECK (typeof(server_url) = 'text' AND server_url <> ''),
  server_token TEXT NOT NULL CHECK (typeof(server_token) = 'text' AND server_token <> ''),
  events_cursor INTEGER NOT NULL DEFAULT 0
    CHECK (typeof(events_cursor) = 'integer' AND events_cursor >= 0)
)`;

const CREATE_POSSIBLE_ACCESSES = `
CREATE TABLE possible_accesses (
  connection_id INTEGER NOT NULL REFERENCES server_connections(id) ON DELETE RESTRICT,
  uid TEXT NOT NULL ${UID_CHECK},
  PRIMARY KEY (connection_id, uid)
) WITHOUT ROWID`;

const CREATE_CLIENT_REVOCATIONS = `
CREATE TABLE client_revocations_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL ${UID_CHECK},
  contact_id INTEGER REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  connection_id INTEGER REFERENCES server_connections(id) ON DELETE RESTRICT,
  revoked_at TEXT NOT NULL ${INSTANT_CHECK('revoked_at')},
  uploaded_at TEXT ${INSTANT_CHECK('uploaded_at')},
  dismissed_at TEXT ${INSTANT_CHECK('dismissed_at')}
)`;

export const rememberServerConnections: Migration = {
  version: 7,
  description: 'conexiones con el servidor y dónde puede seguir abierto cada acceso',
  up: (db) => {
    db.exec(CREATE_SERVER_CONNECTIONS);
    db.exec(CREATE_POSSIBLE_ACCESSES);
    db.exec(
      `INSERT INTO server_connections (server_url, server_token, events_cursor)
       SELECT server_url, server_token, events_cursor FROM platform_settings
       WHERE server_url IS NOT NULL`,
    );
    db.exec(
      'ALTER TABLE platform_settings ADD COLUMN connection_id INTEGER REFERENCES server_connections(id)',
    );
    db.exec('UPDATE platform_settings SET connection_id = (SELECT id FROM server_connections)');
    db.exec(
      `INSERT INTO possible_accesses (connection_id, uid)
       SELECT s.id, a.uid FROM server_connections s, client_access a
       WHERE a.revoked_at IS NULL AND (a.revision > 0 OR a.joined_at IS NOT NULL OR EXISTS (
         SELECT 1 FROM client_invitations i WHERE i.contact_id = a.contact_id))`,
    );
    db.exec(CREATE_CLIENT_REVOCATIONS);
    db.exec(
      `INSERT INTO client_revocations_next (id, uid, contact_id, connection_id, revoked_at, uploaded_at)
       SELECT id, uid, contact_id, (SELECT id FROM server_connections), revoked_at, uploaded_at
       FROM client_revocations`,
    );
    db.exec('DROP TABLE client_revocations');
    db.exec('ALTER TABLE client_revocations_next RENAME TO client_revocations');
    db.exec(
      'CREATE UNIQUE INDEX client_revocations_by_connection ON client_revocations (uid, COALESCE(connection_id, 0))',
    );
  },
};
