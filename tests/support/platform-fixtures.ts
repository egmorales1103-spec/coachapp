import { randomUUID } from 'node:crypto';
import { payChargeHandler } from '../../src/main/charges/handlers';
import { createContactHandler } from '../../src/main/contacts/handlers';
import type { AppDatabase } from '../../src/main/db/open';
import { setNextFollowUpHandler } from '../../src/main/follow-ups/handlers';
import { convertToClientHandler } from '../../src/main/memberships/handlers';
import { createPlanHandler } from '../../src/main/plans/handlers';
import { createPlatformContext, type PlatformContext } from '../../src/main/platform/context';
import { createProgramHandler } from '../../src/main/platform/programs';
import type { Timers } from '../../src/main/platform/server-client';
import { renameCoachHandler } from '../../src/main/platform/service';
import type { ClientEvent } from '../../src/shared/platform/client-events';
import type { Result } from '../../src/shared/result';

export const NOW = '2026-12-23T18:00:00.000Z';
export const TODAY = '2026-12-23';
const today = () => TODAY;

export const ENABLED = { isPackaged: false, env: { COACHDESK_ACCESO_CLIENTES: '1' } };

export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw new Error(result.errors.map(({ code }) => code).join(', '));
}

export const codeOf = (result: Result<unknown>): string | null =>
  result.ok ? null : (result.errors[0]?.code ?? 'sin código');

export const enabledContext = (db: AppDatabase): PlatformContext =>
  createPlatformContext(db, ENABLED, { now: () => new Date(NOW) });

export const routineDraft = (name = 'Fuerza ficticia') => ({
  kind: 'routine' as const,
  name,
  body: {
    days: [
      {
        id: randomUUID(),
        name: 'Día A',
        weekdays: [1, 3],
        exercises: [
          {
            id: randomUUID(),
            exerciseId: 'sentadilla-barra',
            sets: 4,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
            loadHint: '40 kg',
            note: '',
          },
        ],
      },
    ],
  },
});

export const dietDraft = (name = 'Dieta ficticia') => ({
  kind: 'diet' as const,
  name,
  body: {
    guidance: '',
    meals: [
      { id: randomUUID(), name: 'Desayuno', time: '07:00', weekdays: [], description: 'Pinto' },
      { id: randomUUID(), name: 'Cena', time: '19:00', weekdays: [3], description: 'Sopa' },
    ],
  },
});

export interface Clients {
  ana: number;
  beto: number;
}

export function addClients(db: AppDatabase): Clients {
  const plan = unwrap(
    createPlanHandler(db, { name: 'Mensual', amountCents: 2_500_000, currency: 'CRC' }, today),
  );
  const add = (name: string, phone: string, note: string) => {
    const contact = unwrap(createContactHandler(db, { name, phone, origin: 'instagram' }, today));
    const followUp = { contactId: contact.id, dueOn: '2027-01-15', note };
    unwrap(setNextFollowUpHandler(db, followUp, today));
    const { charges } = unwrap(
      convertToClientHandler(
        db,
        { contactId: contact.id, planId: plan.id, startOn: TODAY, expectedChargeCount: 1 },
        today,
      ),
    );
    return { id: contact.id, chargeId: charges[0]?.id };
  };
  const ana = add('Ana Ficticia', '1000 0021', 'Nota privada de Ana');
  const beto = add('Beto Ficticio', '1000 0022', 'Nota privada de Beto');
  unwrap(payChargeHandler(db, { chargeId: beto.chargeId, paidOn: TODAY }, today));
  unwrap(renameCoachHandler(enabledContext(db), { name: 'Coach Ficticia' }));
  return { ana: ana.id, beto: beto.id };
}

export const giveRoutine = (context: PlatformContext, contactId: number, name?: string) =>
  unwrap(createProgramHandler(context, { ...routineDraft(name), contactId }));

export const giveDiet = (context: PlatformContext, contactId: number, name?: string) =>
  unwrap(createProgramHandler(context, { ...dietDraft(name), contactId }));

export const clientUid = (db: AppDatabase, contactId: number): string =>
  db
    .prepare<[number], string>('SELECT uid FROM client_access WHERE contact_id = ?')
    .pluck()
    .get(contactId) as string;

export const workoutEvent = (changes: object = {}): ClientEvent => ({
  type: 'workout',
  id: randomUUID(),
  routineId: randomUUID(),
  routineName: 'Fuerza ficticia',
  dayId: randomUUID(),
  dayName: 'Día A',
  performedOn: TODAY as never,
  startedAt: '2026-12-23T16:00:00.000Z',
  finishedAt: '2026-12-23T17:00:00.000Z',
  plannedSets: 4,
  sets: [],
  ...changes,
});

export const planRequestEvent = (changes: object = {}): ClientEvent => ({
  type: 'plan-request',
  id: randomUUID(),
  planId: 1,
  planName: 'Mensual',
  requestedAt: '2026-12-23T17:30:00.000Z',
  ...changes,
});

export const deletionEvent = (): ClientEvent => ({
  type: 'deletion-request',
  id: randomUUID(),
  requestedAt: '2026-12-23T17:45:00.000Z',
});

export class ManualTimers implements Timers {
  readonly waiting = new Map<number, { action: () => void; ms: number }>();
  #next = 0;

  set = (action: () => void, ms: number): number => {
    this.#next += 1;
    this.waiting.set(this.#next, { action, ms });
    return this.#next;
  };

  clear = (timer: unknown): void => {
    this.waiting.delete(timer as number);
  };

  delays(): number[] {
    return [...this.waiting.values()].map(({ ms }) => ms);
  }

  fire(ms: number): void {
    const found = [...this.waiting].find(([, timer]) => timer.ms === ms);
    if (!found) throw new Error(`no hay un temporizador de ${ms} ms`);
    this.waiting.delete(found[0]);
    found[1].action();
  }
}
