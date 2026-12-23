import { localDate } from '../../src/renderer/src/platform/shared/time-view';
import type { Contact } from '../../src/shared/contact';
import type { AppApi } from '../../src/shared/ipc';
import type { ContactCharge, ContactMembership } from '../../src/shared/membership';
import type { PlatformApi } from '../../src/shared/platform/coach-ipc';
import { fail, ok } from '../../src/shared/result';
import { addDays, periodOf } from '../../src/shared/rules/date';
import { createFakePlatform, type Scenario } from './fake-platform';

const SCENARIOS: readonly Scenario[] = [
  'normal',
  'sin-internet',
  'error',
  'apagado',
  'vacio',
  'sin-nombre',
  'pide-borrado',
  'sin-dueno',
  'ex-cliente',
  'cambio-servidor',
];

const requested = new URLSearchParams(window.location.search).get('escenario');
const scenario = SCENARIOS.find((known) => known === requested) ?? 'normal';
const today = localDate(new Date());

const contact = (id: number, name: string, stage: Contact['stage']): Contact => ({
  id,
  name,
  stage,
  created_on: addDays(today, -90 - id),
  phone: `+5061000000${id}`,
  origin: 'referido',
});

const contacts: Contact[] = [
  contact(1, 'Gabriela Ficticia Núñez', scenario === 'ex-cliente' ? 'ex_cliente' : 'cliente'),
  contact(2, 'Marco Inventado Solís', 'cliente'),
  contact(3, 'Lucía de Prueba', 'cliente'),
  contact(4, 'Andrés Imaginario', 'lead'),
  contact(5, 'N'.repeat(80), 'cliente'),
];

const charge = (id: number, monthsAgo: number, paid: boolean): ContactCharge => {
  const dueOn = addDays(today, 5 - monthsAgo * 30);
  return {
    id,
    membership_id: 1,
    period: periodOf(dueOn),
    due_on: dueOn,
    amount_cents: 2_500_000,
    currency: 'CRC',
    created_on: addDays(dueOn, -7),
    paid_on: paid ? dueOn : null,
    voided_on: null,
    status: paid ? 'pagado' : 'pendiente',
  };
};

const membership: ContactMembership = {
  id: 1,
  contact_id: 1,
  plan_id: 1,
  start_on: addDays(today, -85),
  day_of_month: 28,
  price_cents: 2_500_000,
  currency: 'CRC',
  created_on: addDays(today, -85),
  closed_on: null,
  plan_name: 'Mensual',
  charges: [charge(3, 0, false), charge(2, 1, true), charge(1, 2, true)],
};

const colones = { totalCents: 2_500_000, currency: 'CRC' } as const;

const appApi: Partial<AppApi> = {
  getSecurityState: async () => ok({ status: 'fictitious', waitSeconds: 0 }),
  getSystemStatus: async () => ({ sqliteVersion: 'simulada', isDevelopment: true }),
  leaveWindow: async () => window.location.reload(),
  listContacts: async () => ok(contacts),
  getContact: async ({ id }) => {
    const found = contacts.find((candidate) => candidate.id === id);
    return found ? ok(found) : fail('contact-not-found', 'No se encontró el contacto.');
  },
  listPendingFollowUps: async () => ok({ today, items: [] }),
  listFollowUpsForContact: async () => ok({ pending: null, done: [] }),
  listPlans: async () => ok([]),
  listMembershipsForContact: async ({ contactId }) =>
    ok({ today, memberships: contactId === 1 ? [membership] : [] }),
  listCharges: async () => ok({ today, charges: [], count: 0, totalCents: 0, currency: 'CRC' }),
  getDashboard: async () =>
    ok({
      today,
      month: periodOf(today),
      income: { count: 1, ...colones },
      receivable: { count: 1, ...colones },
      overdue: { count: 0, totalCents: 0, currency: 'CRC' },
      newLeads: { count: 1 },
      overdueFollowUps: { count: 0 },
      contactCount: contacts.length,
    }),
  getBackupStatus: async () =>
    ok({
      folder: 'D:\\Respaldos ficticios',
      lastBackupOn: today,
      lastAttempt: { outcome: 'already-today' },
      today,
    }),
  getGenerationReport: async () =>
    ok({ outcome: 'generated', today, lastSeenOn: today, skipped: [], problem: null }),
  onGenerationReport: () => () => undefined,
};

const platform: PlatformApi = createFakePlatform({
  scenario,
  contactNames: new Map(contacts.map(({ id, name }) => [id, name])),
});

Reflect.set(window, 'api', { ...appApi, ...platform });
