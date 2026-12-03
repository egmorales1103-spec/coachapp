import { fail, ok, type Result } from '../result';
import { CONTACT_STAGES, type ContactStage } from './contact';

export const STAGE_CHANGE_REASONS = ['manual', 'conversion', 'membership-closed'] as const;

export type StageChangeReason = (typeof STAGE_CHANGE_REASONS)[number];

type TransitionsFrom = Readonly<Partial<Record<ContactStage, StageChangeReason>>>;

export const STAGE_TRANSITIONS: Readonly<Record<ContactStage, TransitionsFrom>> = {
  lead: { contactado: 'manual', negociando: 'manual', perdido: 'manual', cliente: 'conversion' },
  contactado: { lead: 'manual', negociando: 'manual', perdido: 'manual', cliente: 'conversion' },
  negociando: { lead: 'manual', contactado: 'manual', perdido: 'manual', cliente: 'conversion' },
  cliente: { ex_cliente: 'membership-closed' },
  ex_cliente: { contactado: 'manual', negociando: 'manual' },
  perdido: { contactado: 'manual', negociando: 'manual' },
};

export const isContactStage = (value: unknown): value is ContactStage =>
  typeof value === 'string' && (CONTACT_STAGES as readonly string[]).includes(value);

function reasonRequiredFor(from: ContactStage, to: ContactStage): StageChangeReason | undefined {
  const transitionsFrom = STAGE_TRANSITIONS[from];
  return Object.hasOwn(transitionsFrom, to) ? transitionsFrom[to] : undefined;
}

export function allowedNextStages(from: ContactStage, reason: StageChangeReason): ContactStage[] {
  return CONTACT_STAGES.filter((to) => reasonRequiredFor(from, to) === reason);
}

export function canChangeStage(
  from: ContactStage,
  to: ContactStage,
  reason: StageChangeReason,
): Result<void> {
  if (from === to) {
    return fail('stage-unchanged', 'El contacto ya está en esa etapa.');
  }
  const requiredReason = reasonRequiredFor(from, to);
  if (requiredReason === reason) return ok(undefined);
  if (requiredReason === 'conversion') {
    return fail(
      'stage-requires-conversion',
      'Para pasar a cliente hay que convertirlo y crear su membresía.',
    );
  }
  if (requiredReason === 'membership-closed') {
    return fail(
      'stage-requires-membership-closed',
      'Un cliente pasa a ex cliente solo al cerrar su última membresía.',
    );
  }
  if (to === 'perdido' && (from === 'cliente' || from === 'ex_cliente')) {
    return fail('stage-client-cannot-be-lost', 'Un cliente o ex cliente no pasa a perdido.');
  }
  if (from === 'perdido' || from === 'ex_cliente') {
    return fail(
      'stage-reentry-required',
      'Para volver, un perdido o ex cliente reingresa como contactado o negociando.',
    );
  }
  return fail('stage-change-not-allowed', 'Ese cambio de etapa no está permitido.');
}
