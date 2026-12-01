import type { ContactStage } from '../../../shared/contact';
import type { Result } from '../../../shared/result';

export const EMPTY_LIST_MESSAGE = 'Todavía no hay contactos. Escribí un nombre para empezar.';
export const SAVE_UNEXPECTED_MESSAGE = 'No se pudo guardar el contacto. Intentá de nuevo.';
export const LIST_UNEXPECTED_MESSAGE = 'No se pudieron cargar los contactos. Intentá de nuevo.';

const STAGE_LABELS: Record<ContactStage, string> = {
  lead: 'Lead',
  contactado: 'Contactado',
  negociando: 'Negociando',
  cliente: 'Cliente',
  ex_cliente: 'Ex cliente',
  perdido: 'Perdido',
};

export function stageLabel(stage: ContactStage): string {
  return STAGE_LABELS[stage];
}

export function failureMessage(result: Result<unknown>, fallback: string): string | null {
  if (result.ok) return null;
  return result.errors[0]?.message ?? fallback;
}
