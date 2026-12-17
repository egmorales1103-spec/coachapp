import type { ReminderBlock } from '../../shared/charge-list';
import { fail, ok, type Result, type RuleError } from '../../shared/result';
import { chargeStatus } from '../../shared/rules/billing';
import type { IsoDate } from '../../shared/rules/date';
import { chargeStateOf, findChargeById } from '../charges/repository';
import { localToday } from '../clock';
import type { AppDatabase } from '../db/open';
import { logFailure } from '../error-log/error-log';
import { readId, readToday } from '../handler-input';
import { reminderBlockOf } from './eligibility';
import { formatReminderAmount, formatReminderDate } from './format';
import { buildReminderText, buildWhatsAppLink, isWhatsAppLink } from './link';

export const OPEN_TIMEOUT_MS = 10_000;

export type OpenExternal = (url: string) => Promise<void>;

interface Recipient {
  name: string;
  phone: string | null;
}

const MISSING_CHARGE_ID: RuleError = {
  code: 'charge-id-invalid',
  message: 'Falta el cobro que se va a recordar.',
};

const INVALID_CHARGE_ID: RuleError = {
  code: 'charge-id-invalid',
  message: 'El identificador del cobro no es válido.',
};

const BLOCK_MESSAGES: Record<ReminderBlock, string> = {
  'charge-not-remindable': 'Solo se pueden recordar cobros pendientes o vencidos.',
  'phone-missing': 'El contacto no tiene teléfono. Agregalo en su ficha para poder recordarle.',
  'phone-invalid': 'El teléfono del contacto no es válido. Corregilo en su ficha.',
};

const linkRejected = () =>
  fail('link-rejected', 'No se pudo armar un enlace de WhatsApp seguro; no se abrió nada.');

const reminderFailed = () =>
  fail(
    'reminder-failed',
    'No se pudo preparar el recordatorio; no se abrió nada. Intentá de nuevo; si sigue pasando, revisá que el archivo no esté abierto en otro programa.',
  );

function findRecipient(db: AppDatabase, membershipId: number): Recipient | undefined {
  return db
    .prepare<[number], Recipient>(
      'SELECT ct.name AS name, ct.phone AS phone FROM memberships m JOIN contacts ct ON ct.id = m.contact_id WHERE m.id = ?',
    )
    .get(membershipId);
}

function prepareReminderLink(db: AppDatabase, chargeId: number, today: IsoDate): Result<string> {
  const charge = findChargeById(db, chargeId);
  if (charge === undefined) return fail('charge-not-found', 'No se encontró el cobro.');
  const recipient = findRecipient(db, charge.membership_id);
  const status = chargeStatus(chargeStateOf(charge), today);
  if (recipient === undefined || !status.ok) {
    return logFailure('reminders:open', undefined, reminderFailed());
  }
  const block = reminderBlockOf(status.value, recipient.phone);
  if (block !== null) return fail(block, BLOCK_MESSAGES[block]);
  const text = buildReminderText({
    name: recipient.name,
    amount: formatReminderAmount({ amountCents: charge.amount_cents, currency: charge.currency }),
    dueDate: formatReminderDate(charge.due_on as IsoDate),
  });
  const link = buildWhatsAppLink(recipient.phone ?? '', text);
  if (link.ok && isWhatsAppLink(link.url)) return ok(link.url);
  return logFailure('reminders:open', undefined, linkRejected());
}

async function openOnce(openExternal: OpenExternal, url: string): Promise<Result<null>> {
  let timer: NodeJS.Timeout | undefined;
  let rejection: unknown;
  const timedOut = new Promise<Result<null>>((resolve) => {
    timer = setTimeout(() => {
      resolve(
        fail(
          'whatsapp-open-timeout',
          'La computadora tardó demasiado en abrir WhatsApp. Revisá si se abrió antes de intentar de nuevo.',
        ),
      );
    }, OPEN_TIMEOUT_MS);
  });
  const attempt = new Promise<void>((resolve) => resolve(openExternal(url))).then(
    () => ok(null),
    (error: unknown) => {
      rejection = error;
      return fail(
        'whatsapp-open-failed',
        'No se pudo abrir WhatsApp. Revisá que la computadora tenga un navegador o WhatsApp para abrir enlaces.',
      );
    },
  );
  try {
    const outcome = await Promise.race([attempt, timedOut]);
    return logFailure('reminders:open', rejection, outcome);
  } finally {
    clearTimeout(timer);
  }
}

export async function openReminderHandler(
  db: AppDatabase,
  input: unknown,
  openExternal: OpenExternal,
  today: () => string = localToday,
): Promise<Result<null>> {
  let link: Result<string>;
  try {
    const charge = readId(input, 'chargeId', MISSING_CHARGE_ID, INVALID_CHARGE_ID);
    if (charge.value === undefined) return { ok: false, errors: [charge.error] };
    const todayDate = readToday(today);
    if (!todayDate.ok) return todayDate;
    link = prepareReminderLink(db, charge.value, todayDate.value);
  } catch (error) {
    return logFailure('reminders:open', error, reminderFailed());
  }
  return link.ok ? openOnce(openExternal, link.value) : link;
}
