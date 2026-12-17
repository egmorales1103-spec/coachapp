import { type Contact, duplicatePhone } from '../../shared/contact';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result } from '../../shared/result';
import { validateContactInput } from '../../shared/rules/contact';
import { canChangeStage, isContactStage } from '../../shared/rules/stage';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { checkFormerClientAllowed } from '../memberships/closing';
import {
  findContactById,
  findFirstOtherContactWithPhone,
  insertContact,
  insertStageChange,
  listContacts,
  updateContactDetails,
  updateContactStage,
} from './repository';

const saveFailed = () =>
  fail(
    'contact-save-failed',
    'No se pudo guardar el contacto. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const contactNotFound = () => fail('contact-not-found', 'No se encontró el contacto.');

const confirmsDuplicate = (input: unknown): boolean =>
  readOwnField(input, 'confirmDuplicate') === true;

function validateContactId(input: unknown): Result<number> {
  const id = readOwnField(input, 'id');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return fail('contact-id-invalid', 'El identificador del contacto no es válido.');
  }
  return ok(id);
}

export function createContactHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Contact> {
  try {
    const contact = validateContactInput(input);
    if (!contact.ok) return contact;
    const skipDuplicateCheck = confirmsDuplicate(input);
    const createdOn = today();
    return db
      .transaction((): Result<Contact> => {
        const { phone } = contact.value;
        if (phone !== null && !skipDuplicateCheck) {
          const existingId = findFirstOtherContactWithPhone(db, phone, null);
          if (existingId !== undefined) return duplicatePhone(existingId);
        }
        return ok(insertContact(db, contact.value, createdOn));
      })
      .immediate();
  } catch (error) {
    return logFailure('contacts:create', error, saveFailed());
  }
}

export function updateContactHandler(db: AppDatabase, input: unknown): Result<Contact> {
  try {
    const id = validateContactId(input);
    if (!id.ok) return id;
    const contact = validateContactInput(input);
    if (!contact.ok) return contact;
    const skipDuplicateCheck = confirmsDuplicate(input);
    return db
      .transaction((): Result<Contact> => {
        const current = findContactById(db, id.value);
        if (current === undefined) return contactNotFound();
        const { phone } = contact.value;
        if (phone !== null && phone !== current.phone && !skipDuplicateCheck) {
          const existingId = findFirstOtherContactWithPhone(db, phone, id.value);
          if (existingId !== undefined) return duplicatePhone(existingId);
        }
        const updated = updateContactDetails(db, id.value, contact.value);
        return updated === undefined ? contactNotFound() : ok(updated);
      })
      .immediate();
  } catch (error) {
    return logFailure('contacts:update', error, saveFailed());
  }
}

export function getContactHandler(db: AppDatabase, input: unknown): Result<Contact> {
  try {
    const id = validateContactId(input);
    if (!id.ok) return id;
    const contact = findContactById(db, id.value);
    return contact === undefined ? contactNotFound() : ok(contact);
  } catch (error) {
    return logFailure(
      'contacts:get',
      error,
      fail('contact-load-failed', 'No se pudo cargar el contacto. Intentá de nuevo.'),
    );
  }
}

export function listContactsHandler(db: AppDatabase): Result<Contact[]> {
  try {
    return ok(listContacts(db));
  } catch (error) {
    return logFailure(
      'contacts:list',
      error,
      fail('contact-list-failed', 'No se pudieron cargar los contactos. Intentá de nuevo.'),
    );
  }
}

export function changeContactStageHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Contact> {
  try {
    const id = validateContactId(input);
    if (!id.ok) return id;
    const stage = readOwnField(input, 'stage');
    if (!isContactStage(stage)) {
      return fail('stage-invalid', 'La etapa elegida no existe.');
    }
    const changedOn = today();
    return db
      .transaction((): Result<Contact> => {
        const current = findContactById(db, id.value);
        if (current === undefined) return contactNotFound();
        const allowed = canChangeStage(current.stage, stage, 'manual');
        if (!allowed.ok) return allowed;
        const updated = updateContactStage(db, id.value, stage);
        if (updated === undefined) return contactNotFound();
        insertStageChange(db, id.value, current.stage, stage, changedOn);
        return ok(updated);
      })
      .immediate();
  } catch (error) {
    return logFailure(
      'contacts:changeStage',
      error,
      fail(
        'stage-change-failed',
        'No se pudo cambiar la etapa. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
      ),
    );
  }
}

export function becomeFormerClientHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<Contact> {
  try {
    const id = validateContactId({ id: readOwnField(input, 'contactId') });
    if (!id.ok) return id;
    const changedOn = today();
    return db
      .transaction((): Result<Contact> => {
        const current = findContactById(db, id.value);
        if (current === undefined) return contactNotFound();
        const allowed = checkFormerClientAllowed(db, current, null);
        if (!allowed.ok) return allowed;
        const updated = updateContactStage(db, id.value, 'ex_cliente');
        if (updated === undefined) return contactNotFound();
        insertStageChange(db, id.value, current.stage, 'ex_cliente', changedOn);
        return ok(updated);
      })
      .immediate();
  } catch (error) {
    return logFailure(
      'contacts:becomeFormerClient',
      error,
      fail(
        'stage-change-failed',
        'No se pudo cambiar la etapa. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
      ),
    );
  }
}
