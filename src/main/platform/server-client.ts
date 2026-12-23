import {
  ACCESS_THROUGH_PARAMETER,
  type AcknowledgeRequest,
  API_VERSION,
  COACH_API,
  type CoachStatusClient,
  type CoachStatusResponse,
  type EnrollRequest,
  type EventsPage,
  type InvitationRequest,
} from '../../shared/platform/api';
import {
  field,
  InputError,
  readBoolean,
  readInstant,
  readInteger,
  readList,
  readRecord,
  readText,
  readUuid,
  toResult,
} from '../../shared/platform/input';
import { MAX_REVISION, type VersionedSnapshot } from '../../shared/platform/snapshot';

export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 4_000_000;
const MAX_STATUS_CLIENTS = 10_000;
const MAX_CLIENT_NAME = 200;
const TOKEN_FORMAT = /^[\x21-\x7E]{20,512}$/;
const REQUEST_TIMED_OUT = 408;
const TOO_MANY_REQUESTS = 429;
const SERVER_FAILURE = 500;
const NO_CONTENT = 204;

export interface Timers {
  set: (action: () => void, ms: number) => unknown;
  clear: (timer: unknown) => void;
}

export class ServerUnavailableError extends Error {
  override readonly name = 'ServerUnavailableError';
}

export class ServerFailureError extends Error {
  override readonly name = 'ServerFailureError';
  readonly code: string;

  constructor(readonly status: number) {
    super('El servidor no pudo atender la solicitud.');
    this.code = `ERR_HTTP_${status}`;
  }
}

export class ServerUnauthorizedError extends Error {
  override readonly name = 'ServerUnauthorizedError';
}

export class ServerRejectionError extends Error {
  override readonly name = 'ServerRejectionError';
  readonly code: string;

  constructor(
    readonly status: number,
    readonly reason: string,
    readonly body: unknown = null,
  ) {
    super('El servidor rechazó la solicitud.');
    this.code = `ERR_HTTP_${status}`;
  }
}

export interface ServerClientOptions {
  serverUrl: string;
  token: string | null;
  fetch: typeof fetch;
  timers: Timers;
  signal: AbortSignal;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface UntrustedEvents {
  events: readonly unknown[];
  hasMore: EventsPage['hasMore'];
}

export interface ServerClient {
  enroll: (request: EnrollRequest) => Promise<string>;
  fetchStatus: () => Promise<CoachStatusResponse>;
  fetchEvents: (after: number) => Promise<UntrustedEvents>;
  acknowledge: (request: AcknowledgeRequest) => Promise<void>;
  revoke: (clientUid: string, through: number) => Promise<void>;
  invite: (clientUid: string, invitation: InvitationRequest) => Promise<void>;
  publish: (clientUid: string, published: VersionedSnapshot) => Promise<void>;
}

const readField = (body: unknown, name: string): unknown =>
  typeof body === 'object' && body !== null ? field(body, name) : undefined;

function reasonOf(body: unknown): string {
  const code = readField(readField(body, 'error'), 'code');
  return typeof code === 'string' ? code : 'unknown';
}

export function currentRevisionOf({ body }: ServerRejectionError): number | null {
  const revision = toResult(() =>
    readInteger(readField(body, 'currentRevision'), {
      label: 'Revisión',
      min: 1,
      max: MAX_REVISION,
    }),
  );
  return revision.ok ? revision.value : null;
}

function readDisplayName(input: unknown): string | null {
  const name = toResult(() => readText(input, { label: 'Nombre', max: MAX_CLIENT_NAME }));
  return name.ok && name.value !== '' ? name.value : null;
}

function readStatusClient(input: unknown): CoachStatusClient {
  const client = readRecord(input, 'Acceso');
  const revision = field(client, 'publishedRevision');
  const joinedAt = field(client, 'joinedAt');
  return {
    clientId: readUuid(field(client, 'clientId'), 'Acceso'),
    name: readDisplayName(field(client, 'name')),
    publishedRevision:
      revision === null
        ? null
        : readInteger(revision, { label: 'Revisión', min: 1, max: MAX_REVISION }),
    joinedAt: joinedAt === null ? null : readInstant(joinedAt, 'Ingreso'),
  };
}

function readServerStatus(input: unknown): CoachStatusResponse {
  const status = readRecord(input, 'Estado');
  return {
    apiVersion: readInteger(field(status, 'apiVersion'), {
      label: 'Versión',
      min: API_VERSION,
      max: API_VERSION,
    }),
    acknowledgedThrough: readInteger(field(status, 'acknowledgedThrough'), {
      label: 'Acuse',
      min: 0,
      max: Number.MAX_SAFE_INTEGER,
    }),
    clients: readList(field(status, 'clients'), 'Accesos', MAX_STATUS_CLIENTS).map(
      readStatusClient,
    ),
  };
}

async function readLimitedText(response: Response): Promise<string> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new ServerRejectionError(response.status, 'response-too-large');
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

function understood<T>(status: number, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof InputError) throw new ServerRejectionError(status, 'response-invalid');
    throw error;
  }
}

export function createServerClient({
  serverUrl,
  token,
  fetch: send,
  timers,
  signal,
}: ServerClientOptions): ServerClient {
  async function exchange(method: Method, path: string, payload?: object) {
    const deadline = new AbortController();
    const timer = timers.set(() => deadline.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await send(new URL(path, serverUrl), {
        method,
        headers: {
          Accept: 'application/json',
          ...(payload && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: payload ? JSON.stringify(payload) : undefined,
        redirect: 'error',
        signal: AbortSignal.any([deadline.signal, signal]),
      });
      return { status: response.status, isOk: response.ok, text: await readLimitedText(response) };
    } catch (error) {
      deadline.abort();
      if (error instanceof ServerRejectionError) throw error;
      throw new ServerUnavailableError('No hay conexión con el servidor.', { cause: error });
    } finally {
      timers.clear(timer);
    }
  }

  async function request(method: Method, path: string, payload?: object) {
    const { status, isOk, text } = await exchange(method, path, payload);
    if (status >= SERVER_FAILURE) throw new ServerFailureError(status);
    if (status === REQUEST_TIMED_OUT || status === TOO_MANY_REQUESTS) {
      throw new ServerUnavailableError('El servidor no pudo atender la solicitud.');
    }
    const body = status === NO_CONTENT ? null : parseJson(text);
    if (status === 401 && token !== null) throw new ServerUnauthorizedError('Token rechazado.');
    if (!isOk) throw new ServerRejectionError(status, reasonOf(body), body);
    if (body === undefined) throw new ServerRejectionError(status, 'response-invalid');
    return { status, body };
  }

  return {
    enroll: async (enrollment) => {
      const { status, body } = await request('POST', COACH_API.enroll, enrollment);
      const received = readField(body, 'token');
      if (typeof received !== 'string' || !TOKEN_FORMAT.test(received)) {
        throw new ServerRejectionError(status, 'response-invalid');
      }
      return received;
    },
    fetchStatus: async () => {
      const { status, body } = await request('GET', COACH_API.status);
      return understood(status, () => readServerStatus(body));
    },
    fetchEvents: async (after) => {
      const { status, body } = await request('GET', `${COACH_API.events}?after=${after}`);
      return understood(status, () => {
        const page = readRecord(body, 'Registros');
        const events = field(page, 'events');
        if (!Array.isArray(events)) {
          throw new InputError('list-invalid', 'Registros: el formato no es válido.');
        }
        return { events, hasMore: readBoolean(field(page, 'hasMore'), 'Registros') };
      });
    },
    acknowledge: async (acknowledgement) => {
      await request('POST', COACH_API.acknowledge, acknowledgement);
    },
    revoke: async (clientUid, through) => {
      const { status, body } = await request(
        'DELETE',
        `${COACH_API.access(clientUid)}?${ACCESS_THROUGH_PARAMETER}=${through}`,
      );
      const isRemoved =
        readField(body, 'clientId') === clientUid && readField(body, 'removed') === true;
      if (!isRemoved) throw new ServerRejectionError(status, 'response-invalid');
    },
    invite: async (clientUid, invitation) => {
      await request('PUT', COACH_API.invitation(clientUid), invitation);
    },
    publish: async (clientUid, published) => {
      const { status, body } = await request('PUT', COACH_API.snapshot(clientUid), published);
      understood(status, () =>
        readInteger(field(readRecord(body, 'Publicación'), 'revision'), {
          label: 'Revisión',
          min: published.revision,
          max: published.revision,
        }),
      );
    },
  };
}
