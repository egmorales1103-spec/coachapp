import type { Migration } from '../migrate';

const UID_CHECK = (column: string) => `
    CHECK (typeof(${column}) = 'text' AND length(${column}) = 36)`;

const INSTANT_CHECK = (column: string) => `
    CHECK (${column} IS NULL OR (typeof(${column}) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS ${column}))`;

const COUNTER_CHECK = (column: string) =>
  `CHECK (typeof(${column}) = 'integer' AND ${column} >= 0)`;

const FLAG = (column: string, initial: 0 | 1) =>
  `${column} INTEGER NOT NULL DEFAULT ${initial} CHECK (${column} IN (0, 1))`;

const CREATE_PROGRAMS = `
CREATE TABLE programs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE${UID_CHECK('uid')},
  kind TEXT NOT NULL CHECK (kind IN ('routine', 'diet')),
  name TEXT NOT NULL CHECK (typeof(name) = 'text' AND length(trim(name)) > 0 AND length(name) <= 80),
  body TEXT NOT NULL CHECK (typeof(body) = 'text' AND json_valid(body)),
  contact_id INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL${INSTANT_CHECK('created_at')},
  updated_at TEXT NOT NULL${INSTANT_CHECK('updated_at')},
  archived_at TEXT${INSTANT_CHECK('archived_at')}
)`;

const CREATE_CLIENT_ACCESS = `
CREATE TABLE client_access (
  contact_id INTEGER PRIMARY KEY REFERENCES contacts(id) ON DELETE RESTRICT,
  uid TEXT NOT NULL UNIQUE${UID_CHECK('uid')},
  ${FLAG('shares_billing', 0)},
  revision INTEGER NOT NULL DEFAULT 0 ${COUNTER_CHECK('revision')},
  uploaded_revision INTEGER NOT NULL DEFAULT 0 ${COUNTER_CHECK('uploaded_revision')},
  snapshot TEXT CHECK (snapshot IS NULL OR json_valid(snapshot)),
  published_at TEXT${INSTANT_CHECK('published_at')},
  joined_at TEXT${INSTANT_CHECK('joined_at')},
  revoked_at TEXT${INSTANT_CHECK('revoked_at')},
  deletion_requested_at TEXT${INSTANT_CHECK('deletion_requested_at')},
  CHECK ((snapshot IS NULL) = (published_at IS NULL)),
  CHECK (uploaded_revision <= revision)
)`;

const CREATE_CLIENT_REVOCATIONS = `
CREATE TABLE client_revocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE${UID_CHECK('uid')},
  contact_id INTEGER NOT NULL REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  revoked_at TEXT NOT NULL${INSTANT_CHECK('revoked_at')},
  uploaded_at TEXT${INSTANT_CHECK('uploaded_at')}
)`;

const CREATE_CLIENT_INVITATIONS = `
CREATE TABLE client_invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE${UID_CHECK('uid')},
  contact_id INTEGER NOT NULL REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64 AND code_hash NOT GLOB '*[^0-9a-f]*'),
  created_at TEXT NOT NULL${INSTANT_CHECK('created_at')},
  expires_at TEXT NOT NULL${INSTANT_CHECK('expires_at')},
  uploaded_at TEXT${INSTANT_CHECK('uploaded_at')},
  cancelled_at TEXT${INSTANT_CHECK('cancelled_at')}
)`;

const CREATE_CLIENT_EVENTS = `
CREATE TABLE client_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE${UID_CHECK('uid')},
  contact_id INTEGER NOT NULL REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('workout', 'meal-check', 'plan-request', 'deletion-request')),
  happened_on TEXT NOT NULL CHECK (date(happened_on) IS happened_on),
  body TEXT NOT NULL CHECK (typeof(body) = 'text' AND json_valid(body)),
  received_at TEXT NOT NULL${INSTANT_CHECK('received_at')},
  resolved_at TEXT${INSTANT_CHECK('resolved_at')}
)`;

const CREATE_PLATFORM_SETTINGS = `
CREATE TABLE platform_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  coach_name TEXT NOT NULL DEFAULT '' CHECK (length(coach_name) <= 80),
  server_url TEXT,
  server_token TEXT,
  events_cursor INTEGER NOT NULL DEFAULT 0 ${COUNTER_CHECK('events_cursor')},
  last_synced_at TEXT${INSTANT_CHECK('last_synced_at')},
  CHECK ((server_url IS NULL) = (server_token IS NULL))
)`;

export const addClientPlatform: Migration = {
  version: 5,
  description: 'rutinas, dietas, acceso de clientes y sincronización',
  up: (db) => {
    db.exec(CREATE_PROGRAMS);
    db.exec('CREATE INDEX programs_by_contact ON programs (contact_id, kind)');
    db.exec(CREATE_CLIENT_ACCESS);
    db.exec(CREATE_CLIENT_REVOCATIONS);
    db.exec(CREATE_CLIENT_INVITATIONS);
    db.exec('CREATE INDEX client_invitations_by_contact ON client_invitations (contact_id)');
    db.exec(CREATE_CLIENT_EVENTS);
    db.exec('CREATE INDEX client_events_by_contact ON client_events (contact_id, type)');
    db.exec(CREATE_PLATFORM_SETTINGS);
  },
};
