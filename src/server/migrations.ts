import type { Migration } from '../main/db/migrate';

const SCHEMA = `
CREATE TABLE workspaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  last_sequence INTEGER NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  acknowledged_sequence INTEGER NOT NULL DEFAULT 0
    CHECK (acknowledged_sequence BETWEEN 0 AND last_sequence),
  created_at TEXT NOT NULL
);

CREATE TABLE clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uid TEXT NOT NULL CHECK (length(uid) = 36),
  revision INTEGER CHECK (revision >= 1),
  snapshot TEXT CHECK (snapshot IS NULL OR json_valid(snapshot)),
  published_name TEXT,
  event_bytes INTEGER NOT NULL DEFAULT 0 CHECK (event_bytes >= 0),
  consent_version INTEGER,
  consented_at TEXT,
  joined_at TEXT,
  removed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (workspace_id, uid),
  CHECK (removed_at IS NULL OR (snapshot IS NULL AND published_name IS NULL)),
  CHECK ((snapshot IS NULL) = (revision IS NULL)),
  CHECK ((consent_version IS NULL) = (consented_at IS NULL))
);

CREATE INDEX removed_clients ON clients (id) WHERE removed_at IS NOT NULL;

CREATE TABLE revoked_clients (
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  uid TEXT NOT NULL CHECK (length(uid) = 36),
  revoked_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, uid)
) WITHOUT ROWID;

CREATE TABLE invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  uid TEXT NOT NULL CHECK (length(uid) = 36),
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  expires_at TEXT NOT NULL,
  uses INTEGER NOT NULL DEFAULT 0 CHECK (uses >= 0),
  cancelled_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, uid)
);
CREATE INDEX invitations_by_code ON invitations (code_hash);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX sessions_by_client ON sessions (client_id);
CREATE INDEX sessions_by_expiry ON sessions (expires_at);

CREATE TABLE events (
  workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK (sequence >= 1),
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  uid TEXT NOT NULL CHECK (length(uid) = 36),
  body TEXT NOT NULL CHECK (json_valid(body)),
  received_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, sequence),
  UNIQUE (client_id, uid)
);
CREATE INDEX events_by_client ON events (client_id, sequence);
CREATE UNIQUE INDEX one_deletion_request ON events (client_id)
  WHERE json_extract(body, '$.type') = 'deletion-request';
CREATE TRIGGER count_event_bytes AFTER INSERT ON events BEGIN
  UPDATE clients SET event_bytes = event_bytes + octet_length(NEW.body) WHERE id = NEW.client_id;
END;
`;

export const SERVER_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: 'espacios de trabajo, clientes, revocaciones, invitaciones, sesiones y registros',
    up: (db) => {
      db.exec(SCHEMA);
    },
  },
];
