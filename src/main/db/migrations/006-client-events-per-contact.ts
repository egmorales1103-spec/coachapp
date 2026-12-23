import type { Migration } from '../migrate';

const UID_CHECK = `CHECK (typeof(uid) = 'text' AND length(uid) = 36)`;

const INSTANT_CHECK = (column: string) =>
  `CHECK (${column} IS NULL OR (typeof(${column}) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS ${column}))`;

const CREATE_CLIENT_EVENTS = `
CREATE TABLE client_events_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL ${UID_CHECK},
  contact_id INTEGER NOT NULL REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('workout', 'meal-check', 'plan-request', 'deletion-request')),
  happened_on TEXT NOT NULL CHECK (date(happened_on) IS happened_on),
  body TEXT NOT NULL CHECK (typeof(body) = 'text' AND json_valid(body)),
  received_at TEXT NOT NULL ${INSTANT_CHECK('received_at')},
  resolved_at TEXT ${INSTANT_CHECK('resolved_at')},
  UNIQUE (contact_id, uid)
)`;

const CREATE_CLIENT_REVOCATIONS = `
CREATE TABLE client_revocations_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE ${UID_CHECK},
  contact_id INTEGER REFERENCES client_access(contact_id) ON DELETE RESTRICT,
  revoked_at TEXT NOT NULL ${INSTANT_CHECK('revoked_at')},
  uploaded_at TEXT ${INSTANT_CHECK('uploaded_at')}
)`;

const EVENT_COLUMNS = 'id, uid, contact_id, type, happened_on, body, received_at, resolved_at';
const REVOCATION_COLUMNS = 'id, uid, contact_id, revoked_at, uploaded_at';

export const separateEventsPerContact: Migration = {
  version: 6,
  description: 'registros únicos por contacto y retiro de accesos sin contacto',
  up: (db) => {
    db.exec(CREATE_CLIENT_EVENTS);
    db.exec(
      `INSERT INTO client_events_next (${EVENT_COLUMNS}) SELECT ${EVENT_COLUMNS} FROM client_events`,
    );
    db.exec('DROP TABLE client_events');
    db.exec('ALTER TABLE client_events_next RENAME TO client_events');
    db.exec('CREATE INDEX client_events_by_contact ON client_events (contact_id, type)');
    db.exec(CREATE_CLIENT_REVOCATIONS);
    db.exec(
      `INSERT INTO client_revocations_next (${REVOCATION_COLUMNS}) SELECT ${REVOCATION_COLUMNS} FROM client_revocations`,
    );
    db.exec('DROP TABLE client_revocations');
    db.exec('ALTER TABLE client_revocations_next RENAME TO client_revocations');
  },
};
