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
} as const;

export interface AppApi {
  getSystemStatus(): Promise<SystemStatus>;
  createContact(input: { name: unknown }): Promise<Result<Contact>>;
  listContacts(): Promise<Result<Contact[]>>;
}
