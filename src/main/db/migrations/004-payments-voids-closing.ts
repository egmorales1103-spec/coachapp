import { VOID_REASON_MAX_LENGTH } from '../../../shared/rules';
import { type Migration, MigrationError } from '../migrate';

const INVISIBLE_AND_SPACE_CODE_POINTS = [
  9, 10, 11, 12, 13, 32, 133, 160, 173, 1564, 4447, 4448, 5760, 6158, 8192, 8193, 8194, 8195, 8196,
  8197, 8198, 8199, 8200, 8201, 8202, 8203, 8204, 8205, 8206, 8207, 8232, 8233, 8234, 8235, 8236,
  8237, 8238, 8239, 8287, 8288, 8289, 8290, 8291, 8292, 10240, 12288, 12644, 65279, 65440,
].join(',');

const CHARGE_EVENT_KINDS = [
  'payment',
  'payment_voided',
  'charge_voided',
  'charge_void_undone',
] as const;

const KINDS_SQL = CHARGE_EVENT_KINDS.map((kind) => `'${kind}'`).join(', ');

const dateChecks = (column: string, optional: boolean) => {
  const guard = optional ? `${column} IS NULL OR ` : '';
  return `
    CHECK (${guard}typeof(${column}) = 'text')
    CHECK (${guard}${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
    CHECK (${guard}date(${column}) IS ${column})`;
};

const FIND_DUPLICATED_MEMBERSHIP = `
SELECT 1 FROM memberships GROUP BY contact_id, plan_id HAVING COUNT(*) > 1 LIMIT 1`;

const ADD_PAID_ON = `
ALTER TABLE charges ADD COLUMN paid_on TEXT${dateChecks('paid_on', true)}`;

const ADD_VOIDED_ON = `
ALTER TABLE charges ADD COLUMN voided_on TEXT${dateChecks('voided_on', true)}
    CHECK (paid_on IS NULL OR voided_on IS NULL)`;

const CREATE_CHARGES_PAID_ON_INDEX = `
CREATE INDEX charges_by_paid_on ON charges (paid_on)`;

const CREATE_CHARGE_EVENTS = `
CREATE TABLE charge_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT CHECK (id > 0),
  charge_id INTEGER NOT NULL REFERENCES charges(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN (${KINDS_SQL})),
  occurred_on TEXT NOT NULL${dateChecks('occurred_on', false)},
  reason TEXT
    CHECK (reason IS NULL OR typeof(reason) = 'text')
    CHECK (reason IS NULL OR instr(reason, char(0)) = 0)
    CHECK (reason IS NULL OR length(trim(reason, char(${INVISIBLE_AND_SPACE_CODE_POINTS}))) > 0)
    CHECK (reason IS NULL OR length(reason) <= ${VOID_REASON_MAX_LENGTH}),
  created_on TEXT NOT NULL${dateChecks('created_on', false)},
  CHECK ((kind = 'payment' AND reason IS NULL) OR (kind <> 'payment' AND reason IS NOT NULL))
)`;

const CREATE_CHARGE_EVENTS_INDEX = `
CREATE INDEX charge_events_by_charge ON charge_events (charge_id)`;

const FORBID_CHARGE_EVENT_UPDATE = `
CREATE TRIGGER charge_events_no_update BEFORE UPDATE ON charge_events
BEGIN
  SELECT RAISE(ABORT, 'Los eventos de un cobro no se modifican: se agrega uno nuevo.');
END`;

const FORBID_CHARGE_EVENT_DELETE = `
CREATE TRIGGER charge_events_no_delete BEFORE DELETE ON charge_events
BEGIN
  SELECT RAISE(ABORT, 'Los eventos de un cobro no se borran: se agrega uno nuevo.');
END`;

const FORBID_CHARGE_EVENT_REPLACE = `
CREATE TRIGGER charge_events_no_replace BEFORE INSERT ON charge_events
WHEN NEW.id > 0 AND EXISTS (SELECT 1 FROM charge_events WHERE id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'Los eventos de un cobro no se reemplazan: se agrega uno nuevo.');
END`;

const ADD_CLOSED_ON = `
ALTER TABLE memberships ADD COLUMN closed_on TEXT${dateChecks('closed_on', true)}`;

const CREATE_ONE_ACTIVE_MEMBERSHIP_PER_PLAN = `
CREATE UNIQUE INDEX memberships_one_active_per_contact_plan
  ON memberships (contact_id, plan_id) WHERE closed_on IS NULL`;

const CREATE_APP_STATE = `
CREATE TABLE app_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_seen_on TEXT${dateChecks('last_seen_on', true)}
)`;

const INSERT_APP_STATE_ROW = `
INSERT INTO app_state (id, last_seen_on) VALUES (1, NULL)`;

const FORBID_APP_STATE_DELETE = `
CREATE TRIGGER app_state_no_delete BEFORE DELETE ON app_state
BEGIN
  SELECT RAISE(ABORT, 'El estado de la aplicación no se borra.');
END`;

export const addPaymentsVoidsClosing: Migration = {
  version: 4,
  description: 'pagos, anulaciones con motivo, cierre de membresía y última apertura',
  up: (db) => {
    if (db.prepare(FIND_DUPLICATED_MEMBERSHIP).get() !== undefined) {
      throw new MigrationError(
        'failed',
        'No se pudo actualizar tu base de datos a la versión 4 porque una persona tiene dos membresías con el mismo plan. El cambio se deshizo y tus datos quedaron como estaban; avisá al soporte.',
      );
    }
    db.exec(ADD_PAID_ON);
    db.exec(ADD_VOIDED_ON);
    db.exec(CREATE_CHARGES_PAID_ON_INDEX);
    db.exec(CREATE_CHARGE_EVENTS);
    db.exec(CREATE_CHARGE_EVENTS_INDEX);
    db.exec(FORBID_CHARGE_EVENT_UPDATE);
    db.exec(FORBID_CHARGE_EVENT_DELETE);
    db.exec(FORBID_CHARGE_EVENT_REPLACE);
    db.exec(ADD_CLOSED_ON);
    db.exec(CREATE_ONE_ACTIVE_MEMBERSHIP_PER_PLAN);
    db.exec(CREATE_APP_STATE);
    db.exec(INSERT_APP_STATE_ROW);
    db.exec(FORBID_APP_STATE_DELETE);
  },
};
