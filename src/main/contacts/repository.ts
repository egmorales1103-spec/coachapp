import type { Contact } from '../../shared/contact';
import type { AppDatabase } from '../db/open';

const nameCollator = new Intl.Collator('es', { sensitivity: 'base' });

export function insertContact(db: AppDatabase, name: string, createdOn: string): Contact {
  return db
    .prepare<[string, string], Contact>(
      "INSERT INTO contacts (name, stage, created_on) VALUES (?, 'lead', ?) RETURNING id, name, stage, created_on",
    )
    .get(name, createdOn) as Contact;
}

export function listContacts(db: AppDatabase): Contact[] {
  const contacts = db
    .prepare<[], Contact>('SELECT id, name, stage, created_on FROM contacts ORDER BY id')
    .all();
  return contacts.sort(
    (first, second) => nameCollator.compare(first.name, second.name) || first.id - second.id,
  );
}
