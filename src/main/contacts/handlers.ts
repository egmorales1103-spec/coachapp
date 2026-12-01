import type { Contact } from '../../shared/contact';
import { fail, ok, type Result } from '../../shared/result';
import { validateContactName } from '../../shared/rules/contact';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { insertContact, listContacts } from './repository';

export function createContactHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Contact> {
  try {
    const rawName =
      typeof input === 'object' && input !== null ? Reflect.get(input, 'name') : undefined;
    const name = validateContactName(rawName);
    if (!name.ok) return name;
    return ok(insertContact(db, name.value, today()));
  } catch {
    return fail(
      'contact-save-failed',
      'No se pudo guardar el contacto. Revisá que haya espacio en el disco e intentá de nuevo.',
    );
  }
}

export function listContactsHandler(db: AppDatabase): Result<Contact[]> {
  try {
    return ok(listContacts(db));
  } catch {
    return fail('contact-list-failed', 'No se pudieron cargar los contactos. Intentá de nuevo.');
  }
}
