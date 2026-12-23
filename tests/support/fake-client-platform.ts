import type { IncomingMessage, ServerResponse } from 'node:http';
import { readOwnField } from '../../src/shared/own-field';
import { formatInvitationCode, parseInvitationCode } from '../../src/shared/platform/access';
import {
  CLIENT_API,
  CONSENT_VERSION,
  SPACE_HEADER,
  SPACE_MISMATCH_CODE,
} from '../../src/shared/platform/api';
import { type ClientEvent, parseEventBatch } from '../../src/shared/platform/client-events';
import type { VersionedSnapshot } from '../../src/shared/platform/snapshot';
import { fakeHistory, fakeSnapshot } from './fake-client-data';

const SESSION_COOKIE = 'sesion_ficticia';

export const FAKE_CODE = 'F1CT1C1A0001AAAA';
export const OTHER_FAKE_CODE = 'F1CT1C1A0002BBBB';

export interface FakeClient {
  code: string;
  spaceId: string;
  consentVersion: number | null;
  published: VersionedSnapshot | null;
  events: ClientEvent[];
}

export interface FakePlatform {
  clients: Map<string, FakeClient>;
  receivedBatches: number;
  isDown: boolean;
  rejectedEventIds: Set<string>;
  closeSessions: () => void;
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>;
}

interface PlatformOptions {
  now?: Date;
  trainsToday?: boolean;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? null : JSON.parse(text);
}

const sessionCookie = (session: string): string =>
  `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`;

const sessionOf = (request: IncomingMessage): string | null =>
  new RegExp(`${SESSION_COOKIE}=([\\w-]+)`).exec(request.headers.cookie ?? '')?.[1] ?? null;

export function createFakePlatform({
  now = new Date(),
  trainsToday = true,
}: PlatformOptions = {}): FakePlatform {
  const first: FakeClient = {
    code: FAKE_CODE,
    spaceId: 'a'.repeat(64),
    consentVersion: null,
    published: fakeSnapshot({ now, trainsToday }),
    events: fakeHistory({ now }),
  };
  const second: FakeClient = {
    code: OTHER_FAKE_CODE,
    spaceId: 'b'.repeat(64),
    consentVersion: null,
    published: fakeSnapshot({ now, clientName: 'Hugo Ficticio Araya', idOffset: 1000 }),
    events: [],
  };
  const sessions = new Map<string, FakeClient>();

  const send = (response: ServerResponse, status: number, body: unknown, cookie?: string) => {
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(cookie ? { 'set-cookie': cookie } : {}),
    });
    response.end(JSON.stringify(body));
  };
  const refuse = (response: ServerResponse, status: number, code: string, message: string) =>
    send(response, status, { error: { code, message } });

  const askConsent = (response: ServerResponse, { spaceId }: FakeClient) =>
    send(response, 403, {
      error: { code: 'consent-required', message: 'Falta aceptar el uso de los datos.' },
      spaceId,
    });

  const platform: FakePlatform = {
    clients: new Map([
      [first.code, first],
      [second.code, second],
    ]),
    receivedBatches: 0,
    isDown: false,
    rejectedEventIds: new Set(),
    closeSessions: () => sessions.clear(),
    handle: async (request, response) => {
      const path = request.url ?? '';
      if (platform.isDown) {
        refuse(response, 503, 'unavailable', 'El servidor no está disponible.');
        return;
      }
      const body = request.method === 'POST' ? await readBody(request) : null;
      if (path === CLIENT_API.redeem) {
        const code = parseInvitationCode(readOwnField(body, 'code'));
        const client = code.ok ? platform.clients.get(code.value) : undefined;
        if (!client) {
          refuse(
            response,
            400,
            'code-invalid',
            'El código no es válido. Revisalo o pedile uno nuevo a tu coach.',
          );
          return;
        }
        const session = crypto.randomUUID();
        sessions.set(session, client);
        send(response, 200, { spaceId: client.spaceId }, sessionCookie(session));
        return;
      }
      const session = sessionOf(request);
      const client = session ? sessions.get(session) : undefined;
      if (!session || !client) {
        refuse(response, 401, 'session-required', 'Tu sesión terminó.');
        return;
      }
      if (path === CLIENT_API.logout) {
        sessions.delete(session);
        send(response, 200, {}, `${SESSION_COOKIE}=; Path=/; Max-Age=0`);
        return;
      }
      const declared = request.headers[SPACE_HEADER];
      const mayOmit = request.method === 'GET' && declared === undefined;
      if (!mayOmit && declared !== client.spaceId) {
        refuse(response, 409, SPACE_MISMATCH_CODE, 'Es otro espacio.');
        return;
      }
      if (path === CLIENT_API.consent) {
        client.consentVersion = CONSENT_VERSION;
        send(response, 200, {});
        return;
      }
      const hasConsent = client.consentVersion === CONSENT_VERSION;
      if (path === CLIENT_API.me && !hasConsent) {
        askConsent(response, client);
        return;
      }
      if (path === CLIENT_API.me) {
        const { spaceId, consentVersion, published, events } = client;
        send(response, 200, { spaceId, consentVersion, published, events });
        return;
      }
      if (path === CLIENT_API.export) {
        send(response, 200, { ...client, code: undefined });
        return;
      }
      if (path === CLIENT_API.events) {
        platform.receivedBatches += 1;
        const batch = parseEventBatch(body);
        const isRejected =
          batch.ok && batch.value.some(({ id }) => platform.rejectedEventIds.has(id));
        if (!batch.ok || isRejected) {
          const message = batch.ok ? 'El registro no es válido.' : batch.errors[0]?.message;
          refuse(response, 400, 'event-invalid', message ?? '');
          return;
        }
        const allowed = batch.value.filter(({ type }) => hasConsent || type === 'deletion-request');
        if (allowed.length === 0) {
          askConsent(response, client);
          return;
        }
        const known = new Set(client.events.map(({ id }) => id));
        client.events.push(...allowed.filter(({ id }) => !known.has(id)));
        send(response, 200, { accepted: allowed.map(({ id }) => id) });
        return;
      }
      refuse(response, 404, 'not-found', 'Esa ruta no existe.');
    },
  };
  return platform;
}

export const fakeInvitationPath = (code: string): string =>
  `/entrar#codigo=${formatInvitationCode(code)}`;
