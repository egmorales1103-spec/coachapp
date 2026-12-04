import {
  ACCEPTED_CURRENCIES,
  MAX_AMOUNT_CENTS,
  MEMBERSHIP_DAY_MAX,
  PLAN_NAME_MAX_LENGTH,
} from '../../../shared/rules';
import type { Migration } from '../migrate';

const INVISIBLE_AND_SPACE_CODE_POINTS = [
  9, 10, 11, 12, 13, 32, 133, 160, 173, 1564, 4447, 4448, 5760, 6158, 8192, 8193, 8194, 8195, 8196,
  8197, 8198, 8199, 8200, 8201, 8202, 8203, 8204, 8205, 8206, 8207, 8232, 8233, 8234, 8235, 8236,
  8237, 8238, 8239, 8287, 8288, 8289, 8290, 8291, 8292, 10240, 12288, 12644, 65279, 65440,
].join(',');

const CURRENCIES_SQL = ACCEPTED_CURRENCIES.map((currency) => `'${currency}'`).join(', ');

const dateChecks = (column: string, optional: boolean) => {
  const guard = optional ? `${column} IS NULL OR ` : '';
  return `
    CHECK (${guard}typeof(${column}) = 'text')
    CHECK (${guard}${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
    CHECK (${guard}date(${column}) IS ${column})`;
};

const moneyChecks = (amountColumn: string) => `
  ${amountColumn} INTEGER NOT NULL
    CHECK (typeof(${amountColumn}) = 'integer')
    CHECK (${amountColumn} BETWEEN 1 AND ${MAX_AMOUNT_CENTS}),
  currency TEXT NOT NULL CHECK (currency IN (${CURRENCIES_SQL}))`;

const CREATE_PLANS = `
CREATE TABLE plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
    CHECK (typeof(name) = 'text')
    CHECK (instr(name, char(0)) = 0)
    CHECK (length(trim(name, char(${INVISIBLE_AND_SPACE_CODE_POINTS}))) > 0)
    CHECK (length(name) <= ${PLAN_NAME_MAX_LENGTH}),${moneyChecks('price_cents')},
  created_on TEXT NOT NULL${dateChecks('created_on', false)},
  deactivated_on TEXT${dateChecks('deactivated_on', true)}
)`;

const CREATE_MEMBERSHIPS = `
CREATE TABLE memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE RESTRICT,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  start_on TEXT NOT NULL${dateChecks('start_on', false)},
  day_of_month INTEGER NOT NULL
    CHECK (typeof(day_of_month) = 'integer')
    CHECK (day_of_month BETWEEN 1 AND ${MEMBERSHIP_DAY_MAX}),${moneyChecks('price_cents')},
  created_on TEXT NOT NULL${dateChecks('created_on', false)}
)`;

const CREATE_CHARGES = `
CREATE TABLE charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  period TEXT NOT NULL
    CHECK (typeof(period) = 'text')
    CHECK (period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]')
    CHECK (date(period || '-01') IS period || '-01'),
  due_on TEXT NOT NULL${dateChecks('due_on', false)},${moneyChecks('amount_cents')},
  created_on TEXT NOT NULL${dateChecks('created_on', false)},
  UNIQUE (membership_id, period)
)`;

const CREATE_MEMBERSHIPS_INDEX = `
CREATE INDEX memberships_by_contact ON memberships (contact_id)`;

const CREATE_CHARGES_INDEX = `
CREATE INDEX charges_by_due_on ON charges (due_on)`;

export const addPlansMembershipsCharges: Migration = {
  version: 3,
  description: 'planes, membresías y cobros',
  up: (db) => {
    db.exec(CREATE_PLANS);
    db.exec(CREATE_MEMBERSHIPS);
    db.exec(CREATE_MEMBERSHIPS_INDEX);
    db.exec(CREATE_CHARGES);
    db.exec(CREATE_CHARGES_INDEX);
  },
};
