import { CLIENT_ACCESS_SIGNAL, isClientAccessEnabled } from '../shared/platform/feature';
import { fail, ok, type Result } from '../shared/result';
import { isLoopbackHost } from './session-cookie';

export const ENVIRONMENT_VARIABLE = 'COACHDESK_ENTORNO';
export const ENROLLMENT_KEY_VARIABLE = 'COACHDESK_CLAVE_INSCRIPCION';
export const HOST_VARIABLE = 'COACHDESK_SERVIDOR_HOST';
export const PORT_VARIABLE = 'COACHDESK_SERVIDOR_PUERTO';
export const DATABASE_VARIABLE = 'COACHDESK_SERVIDOR_BASE';
export const ORIGIN_VARIABLE = 'COACHDESK_SERVIDOR_ORIGEN';
export const PLAIN_HTTP_VARIABLE = 'COACHDESK_SERVIDOR_RED_LOCAL_SIN_HTTPS';

const DEVELOPMENT = 'desarrollo';
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4310;
const DEFAULT_DATABASE = 'datos-servidor/plataforma.db';
const MAX_PORT = 65_535;
const MIN_KEY_LENGTH = 24;

export interface ServerConfig {
  host: string;
  port: number;
  enrollmentKey: string;
  databasePath: string;
  publicOrigin: string | null;
  allowsPlainHttp: boolean;
}

type Environment = Readonly<Record<string, string | undefined>>;

function readPort(text: string | undefined): number | null {
  if (!text) return DEFAULT_PORT;
  const port = /^\d{1,5}$/.test(text) ? Number(text) : Number.NaN;
  return port <= MAX_PORT ? port : null;
}

function isPublicOrigin(text: string, allowsPlainHttp: boolean): boolean {
  if (!URL.canParse(text)) return false;
  const { origin, protocol, hostname } = new URL(text);
  if (origin !== text) return false;
  return (
    protocol === 'https:' || (protocol === 'http:' && (allowsPlainHttp || isLoopbackHost(hostname)))
  );
}

export function readServerConfig(env: Environment): Result<ServerConfig> {
  if (!isClientAccessEnabled({ isPackaged: false, env })) {
    return fail(
      'access-disabled',
      `El acceso de clientes está apagado. Para probarlo con datos ficticios, definí ${CLIENT_ACCESS_SIGNAL}=1.`,
    );
  }
  if (env[ENVIRONMENT_VARIABLE] !== DEVELOPMENT) {
    return fail(
      'environment-not-allowed',
      `Este servidor todavía es solo para desarrollo con datos ficticios. Definí ${ENVIRONMENT_VARIABLE}=${DEVELOPMENT}.`,
    );
  }
  const enrollmentKey = env[ENROLLMENT_KEY_VARIABLE] ?? '';
  if (enrollmentKey.length < MIN_KEY_LENGTH) {
    return fail(
      'enrollment-key-weak',
      `Definí ${ENROLLMENT_KEY_VARIABLE} con una clave al azar de ${MIN_KEY_LENGTH} caracteres o más.`,
    );
  }
  const port = readPort(env[PORT_VARIABLE]);
  if (port === null) {
    return fail('port-invalid', `${PORT_VARIABLE} debe ser un número entre 0 y ${MAX_PORT}.`);
  }
  const allowsPlainHttp = env[PLAIN_HTTP_VARIABLE] === '1';
  const publicOrigin = env[ORIGIN_VARIABLE] || null;
  if (publicOrigin !== null && !isPublicOrigin(publicOrigin, allowsPlainHttp)) {
    return fail(
      'origin-invalid',
      `${ORIGIN_VARIABLE} debe ser una dirección https sin ruta ni barra final, como https://ejemplo.com.`,
    );
  }
  return ok({
    host: env[HOST_VARIABLE] || DEFAULT_HOST,
    port,
    enrollmentKey,
    databasePath: env[DATABASE_VARIABLE] || DEFAULT_DATABASE,
    publicOrigin,
    allowsPlainHttp,
  });
}
