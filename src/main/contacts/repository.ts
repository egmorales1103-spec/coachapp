import type { Contact, ContactStage } from '../../shared/contact';
import type { ContactInput } from '../../shared/rules/contact';
import type { AppDatabase } from '../db/open';

const nameCollator = new Intl.Collator('es', { sensitivity: 'base' });

const CONTACT_COLUMNS = 'id, name, stage, created_on, phone, origin';

type DetailParameters = [string, string | null, string | null];

const detailParameters = (input: ContactInput): DetailParameters => [
  input.name,
  input.phone,
  input.origin,
];

export function insertContact(db: AppDatabase, input: ContactInput, createdOn: string): Contact {
  return db
    .prepare<[...DetailParameters, string], Contact>(
      `INSERT INTO contacts (name, phone, origin, stage, created_on) VALUES (?, ?, ?, 'lead', ?) RETURNING ${CONTACT_COLUMNS}`,
    )
    .get(...detailParameters(input), createdOn) as Contact;
}

export function updateContactDetails(
  db: AppDatabase,
  id: number,
  input: ContactInput,
): Contact | undefined {
  return db
    .prepare<[...DetailParameters, number], Contact>(
      `UPDATE contacts SET name = ?, phone = ?, origin = ? WHERE id = ? RETURNING ${CONTACT_COLUMNS}`,
    )
    .get(...detailParameters(input), id);
}

export function findContactById(db: AppDatabase, id: number): Contact | undefined {
  return db
    .prepare<[number], Contact>(`SELECT ${CONTACT_COLUMNS} FROM contacts WHERE id = ?`)
    .get(id);
}

export function findFirstOtherContactWithPhone(
  db: AppDatabase,
  phone: string,
  excludedId: number | null,
): number | undefined {
  return db
    .prepare<[string, number | null], number>(
      'SELECT id FROM contacts WHERE phone = ? AND id IS NOT ? ORDER BY id LIMIT 1',
    )
    .pluck()
    .get(phone, excludedId);
}

export function listContacts(db: AppDatabase): Contact[] {
  const contacts = db
    .prepare<[], Contact>(`SELECT ${CONTACT_COLUMNS} FROM contacts ORDER BY id`)
    .all();
  return contacts.sort(
    (first, second) => nameCollator.compare(first.name, second.name) || first.id - second.id,
  );
}

export function updateContactStage(
  db: AppDatabase,
  id: number,
  stage: ContactStage,
): Contact | undefined {
  return db
    .prepare<[ContactStage, number], Contact>(
      `UPDATE contacts SET stage = ? WHERE id = ? RETURNING ${CONTACT_COLUMNS}`,
    )
    .get(stage, id);
}

export function insertStageChange(
  db: AppDatabase,
  contactId: number,
  fromStage: ContactStage,
  toStage: ContactStage,
  changedOn: string,
): void {
  db.prepare<[number, ContactStage, ContactStage, string]>(
    'INSERT INTO contact_stage_changes (contact_id, from_stage, to_stage, changed_on) VALUES (?, ?, ?, ?)',
  ).run(contactId, fromStage, toStage, changedOn);
}
