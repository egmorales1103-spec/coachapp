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
} as const;

export interface AppApi {
  getSystemStatus(): Promise<SystemStatus>;
}
