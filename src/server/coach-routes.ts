import {
  type AccessRemoved,
  API_VERSION,
  COACH_API,
  type CoachStatusResponse,
  type EnrollResponse,
  type SnapshotAccepted,
} from '../shared/platform/api';
import { parseVersionedSnapshot } from '../shared/platform/snapshot';
import { ApiError, valueOrBadRequest } from './api-error';
import type { Workspace } from './coach-store';
import {
  parseAcknowledge,
  parseAfter,
  parseClientId,
  parseEnrollmentKey,
  parseInvitation,
  parseThrough,
} from './request-parsers';
import {
  EMPTY_REPLY,
  PATH_PARAMETER,
  type Reply,
  type Route,
  type RouteInput,
  type Services,
  SMALL_BODY_BYTES,
} from './route';
import { createToken, hashSecret, isSameSecret, isToken } from './secrets';

const BEARER_FORMAT = /^Bearer ([^\s]+)$/i;

const revokedAccess = () =>
  new ApiError(
    410,
    'access-revoked',
    'El acceso de este cliente fue retirado. Para volver a compartir, creale una invitación nueva.',
  );

export function createCoachRoutes({ coach, cleaner, enrollmentKey }: Services): Route[] {
  const requireWorkspace = ({ request }: RouteInput): Workspace => {
    const token = BEARER_FORMAT.exec(request.headers.authorization ?? '')?.[1];
    const workspace = token && isToken(token) ? coach.findWorkspace(hashSecret(token)) : undefined;
    if (!workspace) {
      throw new ApiError(401, 'coach-unauthorized', 'Esta computadora no tiene acceso.', {
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    return workspace;
  };

  const coachRoute = (
    route: Pick<Route, 'method' | 'template' | 'takesBody'>,
    handle: (workspace: Workspace, input: RouteInput) => Reply,
  ): Route => ({
    ...route,
    authorize: requireWorkspace,
    handle: (input) => handle(requireWorkspace(input), input),
  });

  return [
    {
      method: 'POST',
      template: COACH_API.enroll,
      attempts: 'enroll',
      takesBody: true,
      maxBodyBytes: SMALL_BODY_BYTES,
      handle: ({ body, now }) => {
        if (!isSameSecret(valueOrBadRequest(parseEnrollmentKey(body)), enrollmentKey)) {
          throw new ApiError(401, 'enrollment-rejected', 'La clave de inscripción no es válida.');
        }
        const token = createToken();
        coach.createWorkspace(hashSecret(token), now.toISOString());
        return { body: { token } satisfies EnrollResponse };
      },
    },
    coachRoute(
      { method: 'GET', template: COACH_API.status, takesBody: false },
      ({ id, acknowledgedSequence }) => ({
        body: {
          apiVersion: API_VERSION,
          acknowledgedThrough: acknowledgedSequence,
          clients: coach.listClients(id),
        } satisfies CoachStatusResponse,
      }),
    ),
    coachRoute(
      { method: 'PUT', template: COACH_API.snapshot(PATH_PARAMETER), takesBody: true },
      ({ id }, { pathParameter, body, now }) => {
        const clientId = valueOrBadRequest(parseClientId(pathParameter));
        const published = valueOrBadRequest(parseVersionedSnapshot(body));
        const outcome = coach.saveSnapshot(id, clientId, published, now.toISOString());
        if (outcome.kind === 'revoked') throw revokedAccess();
        if (outcome.kind === 'stale') {
          throw new ApiError(
            409,
            'revision-stale',
            'El servidor ya tiene una publicación igual o más nueva de este cliente.',
            { extra: { currentRevision: outcome.currentRevision } },
          );
        }
        return {
          body: { revision: outcome.revision } satisfies SnapshotAccepted,
          ...(outcome.hasReplaced ? { settled: cleaner.clean() } : {}),
        };
      },
    ),
    coachRoute(
      { method: 'PUT', template: COACH_API.invitation(PATH_PARAMETER), takesBody: true },
      ({ id }, { pathParameter, body, now }) => {
        const clientId = valueOrBadRequest(parseClientId(pathParameter));
        const invitation = valueOrBadRequest(parseInvitation(body, now));
        const outcome = coach.saveInvitation(id, clientId, invitation, now.toISOString());
        if (outcome === 'revoked') throw revokedAccess();
        if (outcome === 'conflict') {
          throw new ApiError(
            409,
            'invitation-conflict',
            'Esa invitación ya existe con otro código. Creá una nueva.',
          );
        }
        return EMPTY_REPLY;
      },
    ),
    coachRoute(
      { method: 'DELETE', template: COACH_API.access(PATH_PARAMETER), takesBody: false },
      ({ id }, { pathParameter, query, now }) => {
        const clientId = valueOrBadRequest(parseClientId(pathParameter));
        const through = valueOrBadRequest(parseThrough(query));
        const outcome = coach.deleteAccess(id, clientId, through, now.toISOString());
        if (outcome.kind === 'ahead') {
          throw new ApiError(
            400,
            'through-ahead',
            'Se indicó un registro que el servidor todavía no tiene.',
          );
        }
        if (outcome.kind === 'pending') {
          throw new ApiError(
            409,
            'events-pending',
            'Este cliente tiene registros nuevos sin descargar. Sincronizá y volvé a retirar el acceso.',
            { extra: { pendingThrough: outcome.pendingThrough } },
          );
        }
        return {
          body: { clientId, removed: true } satisfies AccessRemoved,
          settled: coach.purgeRemoved().then(() => cleaner.clean()),
        };
      },
    ),
    coachRoute(
      { method: 'GET', template: COACH_API.events, takesBody: false },
      ({ id }, { query }) => ({
        body: coach.listEvents(id, valueOrBadRequest(parseAfter(query))),
      }),
    ),
    coachRoute(
      { method: 'POST', template: COACH_API.acknowledge, takesBody: true },
      ({ id }, { body }) => {
        const { through } = valueOrBadRequest(parseAcknowledge(body));
        if (!coach.acknowledge(id, through)) {
          throw new ApiError(
            409,
            'acknowledge-ahead',
            'El acuse incluye registros que el servidor todavía no tiene.',
          );
        }
        return EMPTY_REPLY;
      },
    ),
  ];
}
