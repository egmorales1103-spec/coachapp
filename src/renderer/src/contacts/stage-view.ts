import type { ContactStage } from '../../../shared/contact';
import type { RuleError } from '../../../shared/result';
import { allowedNextStages } from '../../../shared/rules/stage';
import { stageLabel } from './contacts-view';

export type StageActionKind = 'move' | 'lose' | 'reenter';

export type StageAction = {
  to: ContactStage;
  kind: StageActionKind;
  label: string;
};

export const STAGE_SECTION_TITLE = 'Etapa';
export const REENTRY_HINT = 'Se conserva su historial.';
export const CLIENT_STAGE_HINT =
  'Podés pasarlo a ex cliente cuando no le quede ninguna membresía activa.';
export const STAGE_CHANGE_UNEXPECTED_MESSAGE = 'No se pudo cambiar la etapa. Intentá de nuevo.';
export const LOSE_CONFIRM_LABEL = 'Marcar como perdido';
export const STAGE_CHANGING_LABEL = 'Moviendo…';

const REENTRY_STAGES: readonly ContactStage[] = ['perdido', 'ex_cliente'];

const ERRORS_THAT_INVALIDATE_CONTACT: readonly string[] = [
  'contact-not-found',
  'contact-id-invalid',
];

function actionKind(from: ContactStage, to: ContactStage): StageActionKind {
  if (to === 'perdido') return 'lose';
  return REENTRY_STAGES.includes(from) ? 'reenter' : 'move';
}

function actionLabel(kind: StageActionKind, to: ContactStage): string {
  if (kind === 'lose') return LOSE_CONFIRM_LABEL;
  if (kind === 'reenter') return `Reingresar como ${stageLabel(to)}`;
  return `Mover a ${stageLabel(to)}`;
}

export function stageActionsFor(stage: ContactStage): StageAction[] {
  return allowedNextStages(stage, 'manual').map((to) => {
    const kind = actionKind(stage, to);
    return { to, kind, label: actionLabel(kind, to) };
  });
}

export function stageSectionHint(stage: ContactStage): string | null {
  if (stage === 'cliente') return CLIENT_STAGE_HINT;
  return REENTRY_STAGES.includes(stage) ? REENTRY_HINT : null;
}

export function loseConfirmationText(name: string): string {
  return `¿Marcar a ${name} como perdido? Para volver, reingresa como contactado o negociando.`;
}

export function stageMovedMessage(stage: ContactStage): string {
  return `Ahora está en ${stageLabel(stage)}.`;
}

export type StageChangeFailure = { message: string; contactIsGone: boolean };

export function stageChangeFailure(errors: readonly RuleError[]): StageChangeFailure {
  const [firstError] = errors;
  if (firstError === undefined) {
    return { message: STAGE_CHANGE_UNEXPECTED_MESSAGE, contactIsGone: false };
  }
  return {
    message: firstError.message,
    contactIsGone: ERRORS_THAT_INVALIDATE_CONTACT.includes(firstError.code),
  };
}
