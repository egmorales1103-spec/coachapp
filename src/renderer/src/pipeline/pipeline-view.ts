import type { Contact } from '../../../shared/contact';
import type { PendingFollowUp } from '../../../shared/follow-up';
import { CONTACT_STAGES, type ContactStage } from '../../../shared/rules/contact';
import { allowedNextStages } from '../../../shared/rules/stage';
import { stageLabel } from '../contacts/contacts-view';
import { stageActionsFor } from '../contacts/stage-view';
import { pendingByContact } from '../follow-ups/next-follow-up-view';

export const PIPELINE_TITLE = 'Pipeline';
export const PIPELINE_ERROR_TITLE = 'No se pudo cargar el pipeline.';
export const GO_TO_CONTACTS_LABEL = 'Ir a contactos';
export const BACK_TO_PIPELINE_LABEL = 'Volver al pipeline';

export const STAGES_COLLAPSED_BY_DEFAULT: readonly ContactStage[] = ['ex_cliente', 'perdido'];

export type PipelineCard = { contact: Contact; followUp: PendingFollowUp | null };

export type PipelineColumn = { stage: ContactStage; cards: PipelineCard[] };

const CARD_RANK = { overdue: 0, dated: 1, undated: 2, withoutFollowUp: 3 } as const;

function rankOf(card: PipelineCard): number {
  if (card.followUp === null) return CARD_RANK.withoutFollowUp;
  if (card.followUp.overdue) return CARD_RANK.overdue;
  return card.followUp.due_on === null ? CARD_RANK.undated : CARD_RANK.dated;
}

export function compareCards(first: PipelineCard, second: PipelineCard): number {
  const rankDifference = rankOf(first) - rankOf(second);
  if (rankDifference !== 0) return rankDifference;
  const firstDue = first.followUp?.due_on ?? '';
  const secondDue = second.followUp?.due_on ?? '';
  if (firstDue < secondDue) return -1;
  if (firstDue > secondDue) return 1;
  return 0;
}

export function buildPipeline(
  contacts: readonly Contact[],
  pendingFollowUps: readonly PendingFollowUp[],
): PipelineColumn[] {
  const followUpByContact = pendingByContact(pendingFollowUps);
  const cardsByStage = new Map<ContactStage, PipelineCard[]>(
    CONTACT_STAGES.map((stage) => [stage, []]),
  );
  for (const contact of contacts) {
    cardsByStage
      .get(contact.stage)
      ?.push({ contact, followUp: followUpByContact.get(contact.id) ?? null });
  }
  return CONTACT_STAGES.map((stage) => ({
    stage,
    cards: (cardsByStage.get(stage) ?? []).sort(compareCards),
  }));
}

export function isCollapsedByDefault(stage: ContactStage): boolean {
  return STAGES_COLLAPSED_BY_DEFAULT.includes(stage);
}

export function toggleStageLabel(stage: ContactStage, isExpanded: boolean): string {
  return `${isExpanded ? 'Ocultar' : 'Mostrar'} ${stageLabel(stage)}`;
}

export const MOVE_TO_MENU_LABEL = 'Mover a…';

export type DropTargetKind = 'origin' | 'target' | 'invalid';

export function dropTargetKindFor(from: ContactStage, to: ContactStage): DropTargetKind {
  if (from === to) return 'origin';
  return allowedNextStages(from, 'manual').includes(to) ? 'target' : 'invalid';
}

export function dropTargetDescription(from: ContactStage, to: ContactStage): string {
  const kind = dropTargetKindFor(from, to);
  if (kind === 'origin') return `${stageLabel(to)}: etapa actual`;
  if (kind === 'target') return `Soltar para mover a ${stageLabel(to)}`;
  return `${stageLabel(to)}: destino no válido`;
}

export type DropOutcome = { kind: 'noop' } | { kind: 'confirm-lose' } | { kind: 'call' };

export function dropOutcome(from: ContactStage, to: ContactStage): DropOutcome {
  if (from === to) return { kind: 'noop' };
  const action = stageActionsFor(from).find((candidate) => candidate.to === to);
  return action?.kind === 'lose' ? { kind: 'confirm-lose' } : { kind: 'call' };
}
