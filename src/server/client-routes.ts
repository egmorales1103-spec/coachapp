import type { IncomingMessage } from 'node:http';
import { parseInvitationCode } from '../shared/platform/access';
import {
  CLIENT_API,
  type ClientSpace,
  CONSENT_VERSION,
  type EventsAccepted,
  type RedeemAccepted,
  SPACE_HEADER,
  SPACE_MISMATCH_CODE,
} from '../shared/platform/api';
import { parseEventBatch } from '../shared/platform/client-events';
import { field } from '../shared/platform/input';
import { ApiError, valueOrBadRequest } from './api-error';
import type { ClientSession } from './client-store';
import { parseConsent } from './request-parsers';
import {
  EMPTY_REPLY,
  type Reply,
  type Route,
  type RouteInput,
  type Services,
  SMALL_BODY_BYTES,
} from './route';
import { createToken, hashSecret } from './secrets';
import {
  expiredCookie,
  needsSecureCookie,
  readSessionToken,
  sessionCookie,
} from './session-cookie';

const DAY_SECONDS = 86_400;
const SESSION_SECONDS = 90 * DAY_SECONDS;
const RENEW_BELOW_SECONDS = SESSION_SECONDS - DAY_SECONDS;
const MAX_EVENT_BYTES_PER_CLIENT = 20_000_000;

const rejectedCode = () =>
  new ApiError(
    400,
    'code-invalid',
    'El código no es válido. Revisalo o pedile uno nuevo a tu coach.',
  );

const sessionExpiry = (now: Date): string =>
  new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString();

const readCode = (body: unknown): unknown =>
  typeof body === 'object' && body !== null ? field(body, 'code') : undefined;

export function createClientRoutes({ client, originPolicy }: Services): Route[] {
  const findSession = (request: IncomingMessage, now: Date): ClientSession | undefined => {
    const token = readSessionToken(request);
    return token ? client.findSession(hashSecret(token), now.toISOString()) : undefined;
  };

  const assertSpace = ({ request }: RouteInput, { spaceId }: ClientSession): void => {
    const declared = request.headers[SPACE_HEADER];
    const mayOmit = request.method === 'GET' && declared === undefined;
    if (!mayOmit && declared !== spaceId) {
      throw new ApiError(
        409,
        SPACE_MISMATCH_CODE,
        'En este dispositivo se abrió otro espacio. No se guardó nada.',
      );
    }
  };

  const requireSession = (input: RouteInput): ClientSession => {
    const { request, now } = input;
    const session = findSession(request, now);
    if (!session) {
      throw new ApiError(
        401,
        'session-required',
        'Tu acceso venció o fue retirado. Pedile un enlace nuevo a tu coach.',
      );
    }
    assertSpace(input, session);
    return session;
  };

  const assertConsent = (session: ClientSession): void => {
    if (session.consentVersion !== CONSENT_VERSION) {
      throw new ApiError(
        403,
        'consent-required',
        'Antes de ver tu espacio, leé cómo se guardan tus datos y aceptalo.',
        { extra: { spaceId: session.spaceId } },
      );
    }
  };

  const requireConsent = (input: RouteInput): ClientSession => {
    const session = requireSession(input);
    assertConsent(session);
    return session;
  };

  const newCookie = (request: IncomingMessage, token: string) => ({
    'Set-Cookie': sessionCookie(token, SESSION_SECONDS, needsSecureCookie(request, originPolicy)),
  });

  const renewalHeaders = ({ request, now }: RouteInput, session: ClientSession) => {
    const remainingSeconds = (Date.parse(session.expiresAt) - now.getTime()) / 1000;
    const token = readSessionToken(request);
    if (remainingSeconds >= RENEW_BELOW_SECONDS || token === null) return {};
    client.renewSession(session.id, sessionExpiry(now));
    return newCookie(request, token);
  };

  const sessionRoute = (
    route: Pick<Route, 'method' | 'template' | 'takesBody' | 'maxBodyBytes'>,
    authorize: (input: RouteInput) => ClientSession,
    handle: (session: ClientSession, input: RouteInput) => Reply,
  ): Route => ({
    ...route,
    isClientWrite: route.method !== 'GET',
    authorize,
    handle: (input) => {
      const session = authorize(input);
      const reply = handle(session, input);
      return { ...reply, headers: { ...renewalHeaders(input, session), ...reply.headers } };
    },
  });

  return [
    {
      method: 'POST',
      template: CLIENT_API.redeem,
      attempts: 'redeem',
      isClientWrite: true,
      takesBody: true,
      maxBodyBytes: SMALL_BODY_BYTES,
      handle: ({ request, body, now }) => {
        const code = parseInvitationCode(readCode(body));
        if (!code.ok) throw rejectedCode();
        client.deleteExpiredSessions(now.toISOString());
        const token = createToken();
        const current = findSession(request, now);
        const outcome = client.redeem(hashSecret(code.value), current, {
          tokenHash: hashSecret(token),
          now: now.toISOString(),
          expiresAt: sessionExpiry(now),
        });
        if (outcome === 'rejected') throw rejectedCode();
        const session =
          outcome === 'kept' ? current : client.findSession(hashSecret(token), now.toISOString());
        if (!session) throw new Error('El canje no dejó una sesión abierta');
        return {
          body: { spaceId: session.spaceId } satisfies RedeemAccepted,
          headers: outcome === 'kept' ? {} : newCookie(request, token),
        };
      },
    },
    sessionRoute(
      { method: 'GET', template: CLIENT_API.me, takesBody: false },
      requireConsent,
      ({ clientId, consentVersion, spaceId }) => ({
        body: { spaceId, consentVersion, ...client.readSpace(clientId) } satisfies ClientSpace,
      }),
    ),
    sessionRoute(
      {
        method: 'POST',
        template: CLIENT_API.consent,
        takesBody: true,
        maxBodyBytes: SMALL_BODY_BYTES,
      },
      requireSession,
      ({ clientId }, { body, now }) => {
        client.saveConsent(clientId, valueOrBadRequest(parseConsent(body)), now.toISOString());
        return EMPTY_REPLY;
      },
    ),
    sessionRoute(
      { method: 'POST', template: CLIENT_API.events, takesBody: true },
      requireSession,
      (session, { body, now }) => {
        const received = valueOrBadRequest(parseEventBatch(body));
        const requests = received.filter(({ type }) => type === 'deletion-request');
        if (requests.length === 0) assertConsent(session);
        const events = session.consentVersion === CONSENT_VERSION ? received : requests;
        const accepted = client.saveEvents(
          session,
          events,
          now.toISOString(),
          MAX_EVENT_BYTES_PER_CLIENT,
        );
        if (events.length > 0 && accepted.length === 0) {
          throw new ApiError(
            507,
            'storage-full',
            'Tu espacio está lleno. Avisale a tu coach; tus registros siguen en este dispositivo.',
          );
        }
        return { body: { accepted } satisfies EventsAccepted };
      },
    ),
    sessionRoute(
      { method: 'GET', template: CLIENT_API.export, takesBody: false },
      requireSession,
      ({ clientId }, { now }) => ({
        ...EMPTY_REPLY,
        text: client.exportText(clientId, now.toISOString()),
        headers: { 'Content-Disposition': 'attachment; filename="mis-datos-coachdesk.json"' },
      }),
    ),
    {
      method: 'POST',
      template: CLIENT_API.logout,
      isClientWrite: true,
      takesBody: true,
      maxBodyBytes: SMALL_BODY_BYTES,
      handle: ({ request }) => {
        const token = readSessionToken(request);
        if (token) client.deleteSession(hashSecret(token));
        return {
          ...EMPTY_REPLY,
          headers: { 'Set-Cookie': expiredCookie(needsSecureCookie(request, originPolicy)) },
        };
      },
    },
  ];
}
