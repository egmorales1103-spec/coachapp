import type { Migration } from '../migrate';
import { createContacts } from './001-contacts';
import { addContactDetails } from './002-contact-details';
import { addPlansMembershipsCharges } from './003-plans-memberships-charges';
import { addPaymentsVoidsClosing } from './004-payments-voids-closing';
import { addClientPlatform } from './005-client-platform';
import { separateEventsPerContact } from './006-client-events-per-contact';
import { rememberServerConnections } from './007-server-connections';

/**
 * Lista oficial de migraciones, en orden. La primera (tablas del negocio) llega en T-07.
 * Regla: una migración ya entregada nunca se edita; los cambios van en una nueva.
 */
export const MIGRATIONS: readonly Migration[] = [
  createContacts,
  addContactDetails,
  addPlansMembershipsCharges,
  addPaymentsVoidsClosing,
  addClientPlatform,
  separateEventsPerContact,
  rememberServerConnections,
];
