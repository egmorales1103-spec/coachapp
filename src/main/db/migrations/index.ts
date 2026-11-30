import type { Migration } from '../migrate';
import { createContacts } from './001-contacts';

/**
 * Lista oficial de migraciones, en orden. La primera (tablas del negocio) llega en T-07.
 * Regla: una migración ya entregada nunca se edita; los cambios van en una nueva.
 */
export const MIGRATIONS: readonly Migration[] = [createContacts];
