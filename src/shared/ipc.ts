import type { Contact } from './contact';
import type { Result } from './result';

/**
 * Contrato entre la interfaz y el proceso principal.
 * Si un canal no está aquí, la interfaz no puede usarlo.
 */
export interface SystemStatus {
  sqliteVersion: string;
  isDevelopment: boolean;
}

export const IPC = {
  systemStatus: 'system:status',
  contactsCreate: 'contacts:create',
  contactsList: 'contacts:list',
  contactsUpdate: 'contacts:update',
  contactsGet: 'contacts:get',
  contactsChangeStage: 'contacts:changeStage',
} as const;

export interface ContactDraft {
  name: unknown;
  phone?: unknown;
  origin?: unknown;
  confirmDuplicate?: unknown;
}

export interface AppApi {
  getSystemStatus(): Promise<SystemStatus>;
  createContact(input: ContactDraft): Promise<Result<Contact>>;
  updateContact(input: ContactDraft & { id: unknown }): Promise<Result<Contact>>;
  getContact(input: { id: unknown }): Promise<Result<Contact>>;
  listContacts(): Promise<Result<Contact[]>>;
  changeContactStage(input: { id: unknown; stage: unknown }): Promise<Result<Contact>>;
}
