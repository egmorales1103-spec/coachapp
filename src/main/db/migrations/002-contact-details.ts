import { CONTACT_STAGES } from '../../../shared/rules';
import type { Migration } from '../migrate';

export const CONTACT_ORIGINS = [
  'instagram',
  'facebook',
  'tiktok',
  'whatsapp',
  'referido',
  'gimnasio',
  'otro',
] as const;

export const FOLLOW_UP_NOTE_MAX_LENGTH = 200;
export const CONTACT_PHONE_MAX_LENGTH = 20;

const sqlList = (values: readonly string[]) => values.map((value) => `'${value}'`).join(', ');
const STAGES_SQL = sqlList(CONTACT_STAGES);
const ORIGINS_SQL = sqlList(CONTACT_ORIGINS);

const dateChecks = (column: string, optional: boolean) => {
  const guard = optional ? `${column} IS NULL OR ` : '';
  return `
    CHECK (${guard}typeof(${column}) = 'text')
    CHECK (${guard}${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
    CHECK (${guard}date(${column}) IS ${column})`;
};

const ADD_PHONE = `
ALTER TABLE contacts ADD COLUMN phone TEXT
  CHECK (phone IS NULL OR (typeof(phone) = 'text' AND length(phone) BETWEEN 1 AND ${CONTACT_PHONE_MAX_LENGTH}))`;

const ADD_ORIGIN = `
ALTER TABLE contacts ADD COLUMN origin TEXT
  CHECK (origin IS NULL OR origin IN (${ORIGINS_SQL}))`;

const CREATE_STAGE_CHANGES = `
CREATE TABLE contact_stage_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  from_stage TEXT NOT NULL CHECK (from_stage IN (${STAGES_SQL})),
  to_stage TEXT NOT NULL CHECK (to_stage IN (${STAGES_SQL})),
  changed_on TEXT NOT NULL${dateChecks('changed_on', false)}
)`;

const CREATE_FOLLOW_UPS = `
CREATE TABLE follow_ups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  due_on TEXT${dateChecks('due_on', true)},
  note TEXT NOT NULL
    CHECK (typeof(note) = 'text')
    CHECK (length(note) BETWEEN 1 AND ${FOLLOW_UP_NOTE_MAX_LENGTH}),
  done_on TEXT${dateChecks('done_on', true)}
)`;

const CREATE_ONE_PENDING_PER_CONTACT = `
CREATE UNIQUE INDEX follow_ups_one_pending_per_contact
  ON follow_ups (contact_id) WHERE done_on IS NULL`;

const CREATE_STAGE_CHANGES_INDEX = `
CREATE INDEX contact_stage_changes_by_contact ON contact_stage_changes (contact_id)`;

export const addContactDetails: Migration = {
  version: 2,
  description: 'teléfono, origen, historial de etapas y seguimientos',
  up: (db) => {
    db.exec(ADD_PHONE);
    db.exec(ADD_ORIGIN);
    db.exec(CREATE_STAGE_CHANGES);
    db.exec(CREATE_STAGE_CHANGES_INDEX);
    db.exec(CREATE_FOLLOW_UPS);
    db.exec(CREATE_ONE_PENDING_PER_CONTACT);
  },
};
