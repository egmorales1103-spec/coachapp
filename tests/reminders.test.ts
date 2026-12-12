import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listChargesHandler } from '../src/main/charges/list';
import type { AppDatabase } from '../src/main/db/open';
import { formatReminderAmount, formatReminderDate } from '../src/main/whatsapp/format';
import { buildWhatsAppLink } from '../src/main/whatsapp/link';
import { OPEN_TIMEOUT_MS, openReminderHandler } from '../src/main/whatsapp/reminder';
import { formatMoney } from '../src/renderer/src/money/money-format';
import type { IsoDate } from '../src/shared/rules/date';
import { openTestDatabase } from './support/test-database';

vi.mock('../src/main/whatsapp/link', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/main/whatsapp/link')>();
  return { ...original, buildWhatsAppLink: vi.fn(original.buildWhatsAppLink) };
});

const TODAY = '2026-12-08';
const PHONE = '+50610000001';
const NAME = 'Ana Ficticia';
const PERSONAL_DATA = /Ana|Ficticia|10000001|25\D?000|2500000|wa\.me/;

let db: AppDatabase;
let openExternal: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>;

interface Seed {
  name?: string;
  phone?: string | null;
  dueOn?: string;
  paidOn?: string | null;
  voidedOn?: string | null;
}

function seedCharge({
  name = NAME,
  phone = PHONE,
  dueOn = '2026-12-10',
  paidOn = null,
  voidedOn = null,
}: Seed = {}): number {
  const contactId = db
    .prepare(
      "INSERT INTO contacts (name, phone, stage, created_on) VALUES (?, ?, 'cliente', '2026-01-01')",
    )
    .run(name, phone).lastInsertRowid;
  const planId = db
    .prepare(
      "INSERT INTO plans (name, price_cents, currency, created_on) VALUES (?, 1, 'CRC', '2026-01-01')",
    )
    .run(`Plan ${String(contactId)}`).lastInsertRowid;
  const membershipId = db
    .prepare(
      "INSERT INTO memberships (contact_id, plan_id, start_on, day_of_month, price_cents, currency, created_on) VALUES (?, ?, '2026-01-01', 10, 1, 'CRC', '2026-01-01')",
    )
    .run(contactId, planId).lastInsertRowid;
  return Number(
    db
      .prepare(
        "INSERT INTO charges (membership_id, period, due_on, amount_cents, currency, created_on, paid_on, voided_on) VALUES (?, '2026-12', ?, 2500000, 'CRC', '2026-01-01', ?, ?)",
      )
      .run(membershipId, dueOn, paidOn, voidedOn).lastInsertRowid,
  );
}

const remind = (input: unknown) => openReminderHandler(db, input, openExternal, () => TODAY);

const openedUrl = (): URL => {
  const [url] = openExternal.mock.calls[0] ?? [];
  if (url === undefined) throw new Error('no se intentó abrir ningún enlace');
  return new URL(url);
};

const totalChanges = () => db.prepare('SELECT total_changes()').pluck().get();

const expectFailure = async (input: unknown, code: string) => {
  const result = await remind(input);
  expect(result).toMatchObject({ ok: false, errors: [{ code }] });
  expect(JSON.stringify(result)).not.toMatch(PERSONAL_DATA);
};

beforeEach(() => {
  db = openTestDatabase();
  openExternal = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (db.open) db.close();
});

describe('reminders:open', () => {
  it.each([
    ['pendiente', '2026-12-10', '10 de diciembre de 2026'],
    ['que vence hoy', TODAY, '8 de diciembre de 2026'],
    ['vencido', '2026-11-05', '5 de noviembre de 2026'],
  ])('cobro %s: abre WhatsApp con el texto fijo de D29', async (_name, dueOn, spelled) => {
    const chargeId = seedCharge({ dueOn });
    await expect(remind({ chargeId })).resolves.toEqual({ ok: true, value: null });
    expect(openExternal).toHaveBeenCalledTimes(1);
    const url = openedUrl();
    expect(`${url.origin}${url.pathname}`).toBe('https://wa.me/50610000001');
    expect(url.searchParams.get('text')).toBe(
      `Hola Ana Ficticia: te escribo para recordarte el pago de ₡25\u00a0000, con fecha límite el ${spelled}. ¡Gracias!`,
    );
  });

  it('con código de país usa esos dígitos', async () => {
    await remind({ chargeId: seedCharge({ phone: '+13055550123' }) });
    expect(openedUrl().pathname).toBe('/13055550123');
  });

  it('el nombre con tildes, ñ, &, # y ? llega completo', async () => {
    const name = 'José Ñandú & Hija #2 ¿Sí? 100% Ficticia';
    await remind({ chargeId: seedCharge({ name }) });
    expect(openedUrl().searchParams.get('text')).toContain(`Hola ${name}: te escribo`);
  });

  it('abrir dos veces no cambia ningún dato', async () => {
    const chargeId = seedCharge();
    const before = totalChanges();
    await remind({ chargeId });
    await remind({ chargeId });
    expect(openExternal).toHaveBeenCalledTimes(2);
    expect(totalChanges()).toBe(before);
  });
});

describe('reminders:open con datos inválidos o faltantes', () => {
  it.each([
    ['faltante', {}],
    ['nulo', { chargeId: null }],
    ['cero', { chargeId: 0 }],
    ['negativo', { chargeId: -1 }],
    ['decimal', { chargeId: 1.5 }],
    ['texto', { chargeId: '1' }],
    ['no numérico', { chargeId: Number.NaN }],
    ['inseguro', { chargeId: Number.MAX_SAFE_INTEGER + 1 }],
    ['entrada nula', null],
    ['heredado del prototipo', Object.create({ chargeId: 1 })],
  ])('id %s: charge-id-invalid sin consultar', async (_name, input) => {
    seedCharge();
    const prepare = vi.spyOn(db, 'prepare');
    await expectFailure(input, 'charge-id-invalid');
    expect(prepare).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('cobro inexistente', async () => {
    await expectFailure({ chargeId: 999 }, 'charge-not-found');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it.each([
    ['pagado', { paidOn: '2026-12-01' }, 'charge-not-remindable'],
    ['anulado', { voidedOn: '2026-12-01' }, 'charge-not-remindable'],
    ['pagado y sin teléfono', { paidOn: '2026-12-01', phone: null }, 'charge-not-remindable'],
    ['sin teléfono', { phone: null }, 'phone-missing'],
    ['con teléfono en blanco', { phone: '   ' }, 'phone-missing'],
    ['con teléfono corto', { phone: '123' }, 'phone-invalid'],
    ['con letras en el teléfono', { phone: '8888abcd' }, 'phone-invalid'],
    ['con +506 incompleto', { phone: '+506100000' }, 'phone-invalid'],
  ])('cobro %s: %o no abre nada (%s)', async (_name, seed, code) => {
    await expectFailure({ chargeId: seedCharge(seed) }, code);
    expect(openExternal).not.toHaveBeenCalled();
  });

  it.each([
    'https://example.com/50610000001?text=hola',
    'https://wa.me.malo.com/50610000001',
    'file:///C:/Windows/System32/calc.exe',
  ])('enlace armado que no es de WhatsApp (%s): link-rejected', async (url) => {
    vi.mocked(buildWhatsAppLink).mockReturnValueOnce({ ok: true, url });
    await expectFailure({ chargeId: seedCharge() }, 'link-rejected');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('si no se puede codificar el texto: link-rejected', async () => {
    vi.mocked(buildWhatsAppLink).mockReturnValueOnce({ ok: false, reason: 'text-invalid' });
    await expectFailure({ chargeId: seedCharge() }, 'link-rejected');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('reloj ilegible: today-invalid', async () => {
    const chargeId = seedCharge();
    const result = await openReminderHandler(db, { chargeId }, openExternal, () => 'ayer');
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'today-invalid' }] });
    expect(openExternal).not.toHaveBeenCalled();
  });
});

describe('reminders:open con servicios caídos', () => {
  const secretError = new Error(`no handler for https://wa.me/50610000001?text=${NAME}`);

  it.each([
    ['rechaza', () => Promise.reject(secretError)],
    [
      'lanza de inmediato',
      () => {
        throw secretError;
      },
    ],
  ])('openExternal %s: whatsapp-open-failed sin cambios ni datos', async (_name, behaviour) => {
    const chargeId = seedCharge();
    const before = totalChanges();
    const logs = (['log', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    openExternal.mockImplementation(behaviour);
    await expectFailure({ chargeId }, 'whatsapp-open-failed');
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(totalChanges()).toBe(before);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it('openExternal sin respuesta: whatsapp-open-timeout a los 10 s y sin reintentar', async () => {
    const chargeId = seedCharge();
    vi.useFakeTimers();
    let rejectLate: (reason: Error) => void = () => undefined;
    openExternal.mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectLate = reject;
        }),
    );
    const settled = vi.fn();
    const pending = remind({ chargeId }).then((result) => {
      settled();
      return result;
    });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({
      ok: false,
      errors: [{ code: 'whatsapp-open-timeout' }],
    });
    expect(OPEN_TIMEOUT_MS).toBe(10_000);
    expect(openExternal).toHaveBeenCalledTimes(1);
    rejectLate(secretError);
    await vi.advanceTimersByTimeAsync(0);
  });

  it('al responder a tiempo no deja el temporizador vivo', async () => {
    const chargeId = seedCharge();
    vi.useFakeTimers();
    await remind({ chargeId });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['SQLITE_BUSY', 'SQLITE_IOERR'])(
    '%s al leer el cobro: reminder-failed y no abre nada',
    async (code) => {
      const chargeId = seedCharge();
      vi.spyOn(db, 'prepare').mockImplementation(() => {
        throw new Database.SqliteError(`${NAME} ${PHONE}`, code);
      });
      await expectFailure({ chargeId }, 'reminder-failed');
      expect(openExternal).not.toHaveBeenCalled();
    },
  );

  it('base cerrada: reminder-failed', async () => {
    db.close();
    await expectFailure({ chargeId: 1 }, 'reminder-failed');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('cobro pagado y anulado a la vez: reminder-failed', async () => {
    const chargeId = seedCharge();
    db.pragma('ignore_check_constraints = ON');
    db.prepare(
      "UPDATE charges SET paid_on = '2026-10-06', voided_on = '2026-10-07' WHERE id = ?",
    ).run(chargeId);
    await expectFailure({ chargeId }, 'reminder-failed');
    expect(openExternal).not.toHaveBeenCalled();
  });
});

describe('la lista y el canal opinan lo mismo', () => {
  const states: Seed[] = [
    { dueOn: '2026-12-10' },
    { dueOn: '2026-11-05' },
    { paidOn: '2026-12-01' },
    { voidedOn: '2026-12-01' },
  ];
  const phones = [PHONE, '+13055550123', null, '   ', '123', '8888abcd'];

  it('para cada estado de cobro y cada teléfono', async () => {
    for (const state of states) {
      for (const phone of phones) seedCharge({ ...state, phone });
    }
    const list = listChargesHandler(db, { filter: 'todos' }, () => TODAY);
    if (!list.ok) throw new Error('el listado de prueba falló');
    expect(list.value.charges).toHaveLength(states.length * phones.length);
    for (const row of list.value.charges) {
      const result = await remind({ chargeId: row.id });
      expect(result.ok ? null : result.errors[0]?.code).toBe(row.reminder_blocked_by);
    }
  });
});

describe('formato del mensaje', () => {
  it.each([1, 99, 100, 2_500_000, 2_500_050, 123_456_789, 100_000_000_000])(
    'el monto %i se escribe igual que en la pantalla',
    (amountCents) => {
      const money = { amountCents, currency: 'CRC' as const };
      expect(formatReminderAmount(money)).toBe(formatMoney(money));
    },
  );

  it.each([
    ['2026-01-01', '1 de enero de 2026'],
    ['2026-12-05', '5 de diciembre de 2026'],
    ['2028-02-29', '29 de febrero de 2028'],
    ['2026-12-31', '31 de diciembre de 2026'],
  ])('la fecha %s se escribe en palabras', (date, spelled) => {
    expect(formatReminderDate(date as IsoDate)).toBe(spelled);
  });
});
