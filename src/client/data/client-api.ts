import {
  CLIENT_API,
  type ClientSpace,
  CONSENT_VERSION,
  type ConsentRequest,
  type EventsAccepted,
  type RedeemAccepted,
  type RedeemRequest,
  SPACE_HEADER,
  SPACE_MISMATCH_CODE,
} from '../../shared/platform/api';
import { type ClientEvent, parseClientEvent } from '../../shared/platform/client-events';
import {
  field,
  InputError,
  readInteger,
  readList,
  readRecord,
  readUuid,
  toResult,
} from '../../shared/platform/input';
import { readVersionedSnapshot } from '../../shared/platform/snapshot';
import type { Result } from '../../shared/result';

const REQUEST_TIMEOUT_MS = 15_000;
export const STORAGE_FULL_STATUS = 507;
const MAX_LISTED_EVENTS = 100_000;
const CONSENT_REQUIRED_CODE = 'consent-required';
const UNREADABLE_CODE = 'response-unreadable';

const UNREADABLE_MESSAGE =
  'No se pudo leer la respuesta. Puede que haya una versión nueva de la app: cerrala y volvé a abrirla.';
const GENERIC_REJECTION = 'El servidor no aceptó la solicitud.';

export type ApiOutcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'unauthorized' }
  | { kind: 'consent-required'; spaceId: string }
  | { kind: 'space-mismatch' }
  | { kind: 'rejected'; status: number; code: string; message: string }
  | { kind: 'unavailable'; cause: 'network' | 'server' | 'busy' };

export type ApiFailureOutcome = Exclude<ApiOutcome<never>, { kind: 'ok' }>;

interface RequestOptions<T> {
  path: string;
  spaceId?: string | null;
  body?: unknown;
  read: (response: Response) => Promise<Result<T>>;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function readFailure(input: unknown, status: number): { code: string; message: string } {
  const parsed = toResult(() => {
    const error = readRecord(field(readRecord(input, 'Error'), 'error'), 'Error');
    return { code: field(error, 'code'), message: field(error, 'message') };
  });
  const { code, message } = parsed.ok ? parsed.value : { code: null, message: null };
  return {
    code: typeof code === 'string' ? code : `http-${status}`,
    message: typeof message === 'string' && message.length > 0 ? message : GENERIC_REJECTION,
  };
}

const SPACE_ID = /^[0-9a-f]{64}$/;

function readSpaceId(input: unknown): string {
  const spaceId = field(readRecord(input, 'Espacio'), 'spaceId');
  if (typeof spaceId !== 'string' || !SPACE_ID.test(spaceId)) {
    throw new InputError('space-invalid', 'La respuesta no dice de qué espacio es.');
  }
  return spaceId;
}

const readRedeemed = (input: unknown): RedeemAccepted => ({ spaceId: readSpaceId(input) });

function readSpace(input: unknown): ClientSpace {
  const space = readRecord(input, 'Espacio');
  const spaceId = readSpaceId(space);
  const consent = field(space, 'consentVersion');
  const published = field(space, 'published');
  const events = readList(field(space, 'events'), 'Registros', MAX_LISTED_EVENTS)
    .map(parseClientEvent)
    .flatMap((event): ClientEvent[] => (event.ok ? [event.value] : []));
  return {
    spaceId,
    consentVersion:
      consent === null
        ? null
        : readInteger(consent, { label: 'Consentimiento', min: 1, max: Number.MAX_SAFE_INTEGER }),
    published: published === null ? null : readVersionedSnapshot(published),
    events,
  };
}

function readAccepted(input: unknown): EventsAccepted {
  const accepted = field(readRecord(input, 'Acuse'), 'accepted');
  return {
    accepted: readList(accepted, 'Acuse', MAX_LISTED_EVENTS).map((id) => readUuid(id, 'Acuse')),
  };
}

const readJsonWith =
  <T>(read: (input: unknown) => T) =>
  async (response: Response): Promise<Result<T>> => {
    const input = parseJson(await response.text());
    return toResult(() => read(input));
  };

function readDone(input: unknown): null {
  const reply = readRecord(input, 'Respuesta');
  if (Object.keys(reply).length > 0) {
    throw new InputError('reply-invalid', 'La respuesta no es la esperada.');
  }
  return null;
}

const unreadable = (status: number): ApiFailureOutcome => ({
  kind: 'rejected',
  status,
  code: UNREADABLE_CODE,
  message: UNREADABLE_MESSAGE,
});

export class ClientApi {
  readonly #fetch: typeof fetch;

  constructor(fetchFunction: typeof fetch = (input, init) => fetch(input, init)) {
    this.#fetch = fetchFunction;
  }

  async #request<T>(options: RequestOptions<T>): Promise<ApiOutcome<T>> {
    try {
      return await this.#exchange(options);
    } catch (error) {
      if (error instanceof TypeError || error instanceof DOMException) {
        return { kind: 'unavailable', cause: 'network' };
      }
      throw error;
    }
  }

  async #exchange<T>({ path, spaceId, body, read }: RequestOptions<T>): Promise<ApiOutcome<T>> {
    const hasBody = body !== undefined;
    const response = await this.#fetch(path, {
      method: hasBody ? 'POST' : 'GET',
      headers: {
        ...(hasBody && { 'content-type': 'application/json' }),
        ...(spaceId && { [SPACE_HEADER]: spaceId }),
      },
      body: hasBody ? JSON.stringify(body) : null,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 429) return { kind: 'unavailable', cause: 'busy' };
    if (
      response.status === 408 ||
      (response.status >= 500 && response.status !== STORAGE_FULL_STATUS)
    ) {
      return { kind: 'unavailable', cause: 'server' };
    }
    if (response.ok) {
      const value = await read(response);
      return value.ok ? { kind: 'ok', value: value.value } : unreadable(response.status);
    }
    const input = parseJson(await response.text());
    const failure = readFailure(input, response.status);
    if (response.status === 403 && failure.code === CONSENT_REQUIRED_CODE) {
      const recognized = toResult(() => readSpaceId(input));
      return recognized.ok
        ? { kind: 'consent-required', spaceId: recognized.value }
        : unreadable(response.status);
    }
    if (response.status === 409 && failure.code === SPACE_MISMATCH_CODE) {
      return { kind: 'space-mismatch' };
    }
    if (response.status === 401 && path !== CLIENT_API.redeem) return { kind: 'unauthorized' };
    return { kind: 'rejected', status: response.status, ...failure };
  }

  redeem(code: string): Promise<ApiOutcome<RedeemAccepted>> {
    const body: RedeemRequest = { code };
    return this.#request({ path: CLIENT_API.redeem, body, read: readJsonWith(readRedeemed) });
  }

  loadSpace(spaceId: string | null): Promise<ApiOutcome<ClientSpace>> {
    return this.#request({ path: CLIENT_API.me, spaceId, read: readJsonWith(readSpace) });
  }

  consent(spaceId: string): Promise<ApiOutcome<null>> {
    const body: ConsentRequest = { version: CONSENT_VERSION };
    return this.#request({ path: CLIENT_API.consent, spaceId, body, read: readJsonWith(readDone) });
  }

  sendEvents(events: readonly ClientEvent[], spaceId: string): Promise<ApiOutcome<EventsAccepted>> {
    return this.#request({
      path: CLIENT_API.events,
      spaceId,
      body: { events },
      read: readJsonWith(readAccepted),
    });
  }

  exportData(spaceId: string | null): Promise<ApiOutcome<Blob>> {
    return this.#request({
      path: CLIENT_API.export,
      spaceId,
      read: async (response) => ({ ok: true, value: await response.blob() }),
    });
  }

  logout(): Promise<ApiOutcome<null>> {
    return this.#request({ path: CLIENT_API.logout, body: {}, read: readJsonWith(readDone) });
  }
}
