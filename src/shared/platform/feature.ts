export const CLIENT_ACCESS_SIGNAL = 'COACHDESK_ACCESO_CLIENTES';
export const SERVER_URL_VARIABLE = 'COACHDESK_SERVIDOR_URL';
export const DEFAULT_SERVER_URL = 'http://127.0.0.1:4310';
const CLIENT_ACCESS_SIGNAL_VALUE = '1';

export interface ClientAccessSignal {
  isPackaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
}

export const isClientAccessEnabled = ({ isPackaged, env }: ClientAccessSignal): boolean =>
  !isPackaged && env[CLIENT_ACCESS_SIGNAL] === CLIENT_ACCESS_SIGNAL_VALUE;
