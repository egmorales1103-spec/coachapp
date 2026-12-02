import type { ContactStage } from '../../../shared/contact';
import type { Result } from '../../../shared/result';
import { CONTACT_NAME_MAX_LENGTH } from '../../../shared/rules/contact';

export const NAME_HINT = `Hasta ${CONTACT_NAME_MAX_LENGTH} caracteres. Enter también guarda.`;
export const EMPTY_LIST_TITLE = 'Todavía no hay contactos';
export const EMPTY_LIST_DESCRIPTION =
  'Escribí un nombre arriba para empezar. Cada contacto nuevo entra como lead.';
export const LIST_ERROR_TITLE = 'No se pudo cargar la lista de contactos.';
export const SAVE_UNEXPECTED_MESSAGE = 'No se pudo guardar el contacto. Intentá de nuevo.';
export const LIST_UNEXPECTED_MESSAGE =
  'Los datos siguen guardados en tu computadora. Probá de nuevo.';

const STAGE_LABELS: Record<ContactStage, string> = {
  lead: 'Lead',
  contactado: 'Contactado',
  negociando: 'Negociando',
  cliente: 'Cliente',
  ex_cliente: 'Ex cliente',
  perdido: 'Perdido',
};

const countFormat = new Intl.NumberFormat('es-CR');

export function stageLabel(stage: ContactStage): string {
  return STAGE_LABELS[stage];
}

export function stageTone(stage: ContactStage): 'emphasis' | 'neutral' {
  return stage === 'cliente' ? 'emphasis' : 'neutral';
}

export function contactCountLabel(count: number): string {
  if (count === 0) return 'Sin contactos';
  if (count === 1) return '1 contacto';
  return `${countFormat.format(count)} contactos`;
}

export function initialOf(name: string): string {
  const [firstCharacter = ''] = name.trim();
  return firstCharacter.toLocaleUpperCase('es-CR');
}

export function failureMessage(result: Result<unknown>, fallback: string): string | null {
  if (result.ok) return null;
  return result.errors[0]?.message ?? fallback;
}
