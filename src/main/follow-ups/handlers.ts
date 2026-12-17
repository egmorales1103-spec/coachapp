import type { ContactFollowUps, PendingFollowUps } from '../../shared/follow-up';
import { readOwnField } from '../../shared/own-field';
import { fail, ok, type Result } from '../../shared/result';
import type { ContactStage } from '../../shared/rules/contact';
import { type IsoDate, parseIsoDate } from '../../shared/rules/date';
import {
  type FollowUpInput,
  isFollowUpOverdue,
  validateFollowUpInput,
} from '../../shared/rules/follow-up';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import {
  findContactStage,
  findPendingFollowUp,
  listDoneFollowUps,
  listPendingFollowUpsWithStage,
  markFollowUpDone,
  upsertPendingFollowUp,
} from './repository';

const saveFailed = () =>
  fail(
    'follow-up-save-failed',
    'No se pudo guardar el seguimiento. Intentá de nuevo; si sigue pasando, revisá que haya espacio en el disco y que el archivo no esté abierto en otro programa.',
  );

const loadFailed = () =>
  fail('follow-up-load-failed', 'No se pudieron cargar los seguimientos. Intentá de nuevo.');

const contactNotFound = () => fail('contact-not-found', 'No se encontró el contacto.');

const noPendingFollowUp = () =>
  fail('follow-up-no-pending', 'Este contacto no tiene un seguimiento pendiente para completar.');

function validateContactId(input: unknown): Result<number> {
  const id = readOwnField(input, 'contactId');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return fail('contact-id-invalid', 'El identificador del contacto no es válido.');
  }
  return ok(id);
}

function validateNextFollowUp(input: unknown): Result<FollowUpInput | null> {
  const next = readOwnField(input, 'next');
  return next === undefined || next === null ? ok(null) : validateFollowUpInput(next);
}

function readToday(today: () => string): Result<IsoDate> {
  const date = parseIsoDate(today());
  return date.ok
    ? date
    : fail('clock-invalid', 'La fecha de la computadora no es válida. Revisá la fecha de Windows.');
}

function loadContactFollowUps(
  db: AppDatabase,
  contactId: number,
  stage: ContactStage,
  today: IsoDate,
): ContactFollowUps {
  const pending = findPendingFollowUp(db, contactId);
  return {
    pending:
      pending === undefined
        ? null
        : { ...pending, overdue: isFollowUpOverdue(pending, stage, today) },
    done: listDoneFollowUps(db, contactId),
  };
}

export function setNextFollowUpHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactFollowUps> {
  try {
    const contactId = validateContactId(input);
    if (!contactId.ok) return contactId;
    const followUp = validateFollowUpInput(input);
    if (!followUp.ok) return followUp;
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    return db
      .transaction((): Result<ContactFollowUps> => {
        const stage = findContactStage(db, contactId.value);
        if (stage === undefined) return contactNotFound();
        upsertPendingFollowUp(db, contactId.value, followUp.value);
        return ok(loadContactFollowUps(db, contactId.value, stage, todayDate.value));
      })
      .immediate();
  } catch (error) {
    return logFailure('followUps:setNext', error, saveFailed());
  }
}

export function completeFollowUpHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactFollowUps> {
  try {
    const contactId = validateContactId(input);
    if (!contactId.ok) return contactId;
    const next = validateNextFollowUp(input);
    if (!next.ok) return next;
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    return db
      .transaction((): Result<ContactFollowUps> => {
        const stage = findContactStage(db, contactId.value);
        if (stage === undefined) return contactNotFound();
        const pending = findPendingFollowUp(db, contactId.value);
        if (pending === undefined) return noPendingFollowUp();
        markFollowUpDone(db, pending.id, todayDate.value);
        if (next.value !== null) upsertPendingFollowUp(db, contactId.value, next.value);
        return ok(loadContactFollowUps(db, contactId.value, stage, todayDate.value));
      })
      .immediate();
  } catch (error) {
    return logFailure('followUps:complete', error, saveFailed());
  }
}

export function listFollowUpsForContactHandler(
  db: AppDatabase,
  input: unknown,
  today: () => string = localToday,
): Result<ContactFollowUps> {
  try {
    const contactId = validateContactId(input);
    if (!contactId.ok) return contactId;
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const stage = findContactStage(db, contactId.value);
    if (stage === undefined) return contactNotFound();
    return ok(loadContactFollowUps(db, contactId.value, stage, todayDate.value));
  } catch (error) {
    return logFailure('followUps:listForContact', error, loadFailed());
  }
}

export function listPendingFollowUpsHandler(
  db: AppDatabase,
  today: () => string = localToday,
): Result<PendingFollowUps> {
  try {
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    const items = listPendingFollowUpsWithStage(db).map(({ stage, ...followUp }) => ({
      ...followUp,
      overdue: isFollowUpOverdue(followUp, stage, todayDate.value),
    }));
    return ok({ today: todayDate.value, items });
  } catch (error) {
    return logFailure('followUps:listPending', error, loadFailed());
  }
}
