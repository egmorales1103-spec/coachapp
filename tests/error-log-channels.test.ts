import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGenerationReportHandler } from '../src/main/charge-generation/summary';
import {
  payChargeHandler,
  undoChargeVoidHandler,
  voidChargeHandler,
  voidPaymentHandler,
} from '../src/main/charges/handlers';
import { listChargesHandler } from '../src/main/charges/list';
import {
  becomeFormerClientHandler,
  changeContactStageHandler,
  createContactHandler,
  getContactHandler,
  listContactsHandler,
  updateContactHandler,
} from '../src/main/contacts/handlers';
import { getDashboardHandler } from '../src/main/dashboard/handler';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { configureErrorLog, ERROR_LOG_FILE } from '../src/main/error-log/error-log';
import {
  completeFollowUpHandler,
  listFollowUpsForContactHandler,
  listPendingFollowUpsHandler,
  setNextFollowUpHandler,
} from '../src/main/follow-ups/handlers';
import { closeMembershipHandler, previewCloseHandler } from '../src/main/memberships/closing';
import {
  previewDayChangeHandler,
  updateMembershipDayHandler,
} from '../src/main/memberships/day-change';
import {
  convertToClientHandler,
  listMembershipsForContactHandler,
  previewConversionHandler,
} from '../src/main/memberships/handlers';
import {
  createPlanHandler,
  deactivatePlanHandler,
  listPlansHandler,
  reactivatePlanHandler,
  updatePlanHandler,
} from '../src/main/plans/handlers';
import { openReminderHandler } from '../src/main/whatsapp/reminder';
import type { Result } from '../src/shared/result';
import { openTestDatabase } from './support/test-database';

const TODAY = '2026-12-17';
const today = () => TODAY;
const SECRETS = ['Mariana', 'Quesada', '88887777', '8888-7777', '2500000', 'egarcia'];
const LEAK = 'Mariana Quesada 8888-7777 2500000 C:\\Users\\egarcia\\datos.db';

const contact = { id: 1, name: 'Mariana Quesada', phone: '8888-7777' };
const plan = { id: 1, name: 'Mariana Quesada', amountCents: 2_500_000, currency: 'CRC' };
const conversion = { contactId: 1, planId: 1, startOn: TODAY, expectedChargeCount: 1 };
const closing = {
  membershipId: 1,
  closedOn: TODAY,
  voidChargeIds: [],
  expectedPosteriorChargeIds: [],
  becomeFormerClient: false,
};
const dayChange = { membershipId: 1, dayOfMonth: 5, expectedChargeCount: 0 };
const voided = { chargeId: 1, reason: 'Mariana Quesada' };
const report = () => ({
  today: null,
  outcome: 'generated' as const,
  lastSeenOn: null,
  generated: [],
  skipped: [{ membershipId: 1, reasons: [] }],
  problem: null,
  errorCode: null,
});

type Run = (db: AppDatabase) => Result<unknown> | Promise<Result<unknown>>;

const CHANNELS: Array<[string, string, Run]> = [
  ['contacts:create', 'contact-save-failed', (db) => createContactHandler(db, contact, today)],
  ['contacts:update', 'contact-save-failed', (db) => updateContactHandler(db, contact)],
  ['contacts:get', 'contact-load-failed', (db) => getContactHandler(db, contact)],
  ['contacts:list', 'contact-list-failed', (db) => listContactsHandler(db)],
  [
    'contacts:changeStage',
    'stage-change-failed',
    (db) => changeContactStageHandler(db, { id: 1, stage: 'contactado' }, today),
  ],
  [
    'contacts:becomeFormerClient',
    'stage-change-failed',
    (db) => becomeFormerClientHandler(db, { contactId: 1 }, today),
  ],
  [
    'followUps:setNext',
    'follow-up-save-failed',
    (db) => setNextFollowUpHandler(db, { contactId: 1, dueOn: TODAY, note: LEAK }, today),
  ],
  [
    'followUps:complete',
    'follow-up-save-failed',
    (db) => completeFollowUpHandler(db, { contactId: 1 }, today),
  ],
  [
    'followUps:listForContact',
    'follow-up-load-failed',
    (db) => listFollowUpsForContactHandler(db, { contactId: 1 }, today),
  ],
  [
    'followUps:listPending',
    'follow-up-load-failed',
    (db) => listPendingFollowUpsHandler(db, today),
  ],
  ['plans:create', 'plan-save-failed', (db) => createPlanHandler(db, plan, today)],
  ['plans:update', 'plan-save-failed', (db) => updatePlanHandler(db, plan)],
  ['plans:list', 'plan-list-failed', (db) => listPlansHandler(db)],
  ['plans:deactivate', 'plan-save-failed', (db) => deactivatePlanHandler(db, plan, today)],
  ['plans:reactivate', 'plan-save-failed', (db) => reactivatePlanHandler(db, plan)],
  [
    'memberships:previewConversion',
    'conversion-preview-failed',
    (db) => previewConversionHandler(db, conversion, today),
  ],
  [
    'memberships:convert',
    'conversion-failed',
    (db) => convertToClientHandler(db, conversion, today),
  ],
  [
    'memberships:listForContact',
    'memberships-load-failed',
    (db) => listMembershipsForContactHandler(db, { contactId: 1 }, today),
  ],
  [
    'memberships:previewClose',
    'closing-preview-failed',
    (db) => previewCloseHandler(db, closing, today),
  ],
  ['memberships:close', 'closing-failed', (db) => closeMembershipHandler(db, closing, today)],
  [
    'memberships:previewDayChange',
    'day-change-preview-failed',
    (db) => previewDayChangeHandler(db, dayChange, today),
  ],
  [
    'memberships:updateDay',
    'day-change-failed',
    (db) => updateMembershipDayHandler(db, dayChange, today),
  ],
  [
    'charges:pay',
    'payment-failed',
    (db) => payChargeHandler(db, { chargeId: 1, paidOn: TODAY }, today),
  ],
  ['charges:voidPayment', 'void-failed', (db) => voidPaymentHandler(db, voided, today)],
  ['charges:void', 'void-failed', (db) => voidChargeHandler(db, voided, today)],
  ['charges:undoVoid', 'void-failed', (db) => undoChargeVoidHandler(db, voided, today)],
  [
    'charges:list',
    'charges-load-failed',
    (db) => listChargesHandler(db, { filter: 'todos' }, today),
  ],
  [
    'charges:getGenerationReport',
    'generation-report-unavailable',
    (db) => getGenerationReportHandler(db, report),
  ],
  ['dashboard:get', 'dashboard-load-failed', (db) => getDashboardHandler(db, today)],
  [
    'reminders:open',
    'reminder-failed',
    (db) => openReminderHandler(db, { chargeId: 1 }, async () => undefined, today),
  ],
];

let folder: string;

const logPath = () => join(folder, ERROR_LOG_FILE);
const written = () => readFileSync(logPath(), 'utf8');
const lines = () =>
  written()
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

function failingDatabase(): AppDatabase {
  const fail = () => {
    throw Object.assign(new Error(LEAK), { code: LEAK, path: LEAK });
  };
  return { prepare: fail, transaction: fail, pragma: fail } as unknown as AppDatabase;
}

function insertCharge(db: AppDatabase): number {
  const created = createContactHandler(db, contact, today);
  const createdPlan = createPlanHandler(db, plan, today);
  if (!created.ok || !createdPlan.ok) throw new Error('no se pudo preparar el contacto');
  const converted = convertToClientHandler(
    db,
    { ...conversion, contactId: created.value.id, planId: createdPlan.value.id },
    today,
  );
  if (!converted.ok) throw new Error(converted.errors[0]?.code);
  return converted.value.charges[0]?.id ?? 0;
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-channels-'));
  configureErrorLog({ folder, version: '0.1.0' });
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(folder, { recursive: true, force: true });
});

describe('falla inesperada en un canal', () => {
  it.each(CHANNELS)('%s deja una línea con %s y sin datos', async (area, problem, run) => {
    const result = await run(failingDatabase());
    expect(result).toMatchObject({ ok: false, errors: [{ code: problem }] });
    expect(lines()).toMatchObject([{ area, problem }]);
    for (const secret of SECRETS) expect(written()).not.toContain(secret);
  });

  it('un pago con disco lleno deja charges:pay, payment-failed y SQLITE_FULL', () => {
    const db = openDatabase(join(folder, 'datos.db'));
    const chargeId = insertCharge(db);
    db.exec(
      'CREATE TABLE filler (body BLOB); CREATE TEMP TRIGGER fill AFTER UPDATE ON charges BEGIN INSERT INTO filler VALUES (zeroblob(1000000)); END',
    );
    db.pragma(`max_page_count = ${db.pragma('page_count', { simple: true })}`);

    const result = payChargeHandler(db, { chargeId, paidOn: TODAY }, today);

    expect(result).toMatchObject({ ok: false, errors: [{ code: 'payment-failed' }] });
    expect(db.prepare('SELECT paid_on FROM charges').pluck().get()).toBeNull();
    db.close();
    expect(lines()).toMatchObject([
      { area: 'charges:pay', problem: 'payment-failed', code: 'SQLITE_FULL', repeated: 0 },
    ]);
    for (const secret of SECRETS) expect(written()).not.toContain(secret);
  });
});

describe('respuestas normales', () => {
  it('validaciones, datos que no existen y un plan repetido no dejan línea', async () => {
    const db = openTestDatabase();
    createContactHandler(db, { name: '' }, today);
    getContactHandler(db, { id: 99 });
    payChargeHandler(db, { chargeId: 99, paidOn: TODAY }, today);
    createPlanHandler(db, plan, today);
    createPlanHandler(db, plan, today);
    listChargesHandler(db, { filter: 'otro' }, today);
    await openReminderHandler(db, { chargeId: 99 }, async () => undefined, today);
    db.close();
    expect(existsSync(logPath())).toBe(false);
  });
});

describe('WhatsApp', () => {
  function withCharge(): { db: AppDatabase; chargeId: number } {
    const db = openTestDatabase();
    return { db, chargeId: insertCharge(db) };
  }

  it('si no se puede abrir queda una línea sin el teléfono del enlace', async () => {
    const { db, chargeId } = withCharge();
    const result = await openReminderHandler(
      db,
      { chargeId },
      async (url) => {
        throw new Error(`no se pudo abrir ${url}`);
      },
      today,
    );
    db.close();
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'whatsapp-open-failed' }] });
    expect(lines()).toMatchObject([{ area: 'reminders:open', problem: 'whatsapp-open-failed' }]);
    for (const secret of SECRETS) expect(written()).not.toContain(secret);
  });

  it('si tarda demasiado y después falla queda una sola línea', async () => {
    const { db, chargeId } = withCharge();
    vi.useFakeTimers();
    let reject: (error: Error) => void = () => undefined;
    const pending = openReminderHandler(
      db,
      { chargeId },
      () =>
        new Promise<void>((_resolve, rejectOpen) => {
          reject = rejectOpen;
        }),
      today,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const result = await pending;
    reject(new Error('tarde'));
    await vi.advanceTimersByTimeAsync(0);
    db.close();
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'whatsapp-open-timeout' }] });
    expect(lines()).toMatchObject([{ problem: 'whatsapp-open-timeout' }]);
  });
});
