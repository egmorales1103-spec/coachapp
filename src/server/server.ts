import {
  createServer,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { ApiError } from './api-error';
import { createClientRoutes } from './client-routes';
import { createClientStore } from './client-store';
import { createCoachRoutes } from './coach-routes';
import { createCoachStore } from './coach-store';
import { openServerDatabase } from './database';
import { addressKey, createRateLimiter, type LimitRule } from './rate-limit';
import { assertJsonRequest, readJsonBody } from './request-body';
import { type AttemptKind, PATH_PARAMETER, type Route, type RouteInput } from './route';
import { isSameOrigin } from './session-cookie';
import { loadStaticFiles } from './static-files';

const HEALTH_PATH = '/salud';
const READ_METHODS = ['GET', 'HEAD'];
const CLOSE_GRACE_MS = 3000;

const SECURITY_HEADERS: OutgoingHttpHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export interface RequestLog {
  method: string;
  route: string;
  status: number;
  durationMs: number;
}

export interface ServerLogger {
  request(entry: RequestLog): void;
  failure(route: string, error: unknown): void;
}

export interface PlatformLimits {
  general: LimitRule;
  enroll: LimitRule;
  redeem: LimitRule;
}

export const DEFAULT_LIMITS: PlatformLimits = {
  general: { max: 600, windowMs: 60_000 },
  enroll: { max: 10, windowMs: 10 * 60_000 },
  redeem: { max: 10, windowMs: 10 * 60_000 },
};

export interface PlatformServerOptions {
  databasePath: string;
  clientFolder: string;
  enrollmentKey: string;
  allowsPlainHttp?: boolean;
  limits?: Partial<PlatformLimits>;
  logger: ServerLogger;
  now?: () => Date;
}

export interface PlatformServer {
  listen(port: number, host: string): Promise<AddressInfo>;
  close(): Promise<void>;
}

interface Match {
  template: string;
  pathParameter: string;
  candidates: Route[];
}

interface Outcome {
  status: number;
  headers: OutgoingHttpHeaders;
  contents: Buffer | null;
}

function matchTemplate(template: string, path: string): string | null {
  const [before = '', after] = template.split(PATH_PARAMETER);
  if (after === undefined) return path === template ? '' : null;
  if (!path.startsWith(before) || !path.endsWith(after)) return null;
  const parameter = path.slice(before.length, path.length - after.length);
  return parameter && !parameter.includes('/') ? parameter : null;
}

function findMatch(routes: readonly Route[], path: string): Match | null {
  for (const { template } of routes) {
    const pathParameter = matchTemplate(template, path);
    if (pathParameter !== null) {
      const candidates = routes.filter((route) => route.template === template);
      return { template, pathParameter, candidates };
    }
  }
  return null;
}

function jsonOutcome(status: number, body: unknown, headers: OutgoingHttpHeaders = {}): Outcome {
  const contents = Buffer.from(JSON.stringify(body), 'utf8');
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': contents.length,
      'Cache-Control': 'no-store',
      ...headers,
    },
    contents,
  };
}

function assertMethod(request: IncomingMessage, allowed: readonly string[]): void {
  if (allowed.includes(request.method ?? '')) return;
  throw new ApiError(405, 'method-not-allowed', 'Esa operación no existe en esta dirección.', {
    headers: { Allow: allowed.join(', ') },
  });
}

const notFound = () => new ApiError(404, 'not-found', 'Esa dirección no existe.');

export function createPlatformServer({
  databasePath,
  clientFolder,
  enrollmentKey,
  allowsPlainHttp = false,
  limits,
  logger,
  now = () => new Date(),
}: PlatformServerOptions): PlatformServer {
  const files = loadStaticFiles(clientFolder);
  const db = openServerDatabase(databasePath);
  const services = {
    coach: createCoachStore(db),
    client: createClientStore(db),
    enrollmentKey,
    allowsPlainHttp,
  };
  const routes = [...createCoachRoutes(services), ...createClientRoutes(services)];
  const rules = { ...DEFAULT_LIMITS, ...limits };
  const limiters = {
    general: createRateLimiter(rules.general),
    enroll: createRateLimiter(rules.enroll),
    redeem: createRateLimiter(rules.redeem),
  };

  const enforceLimit = (request: IncomingMessage, kind: 'general' | AttemptKind) => {
    const address = addressKey(request.socket.remoteAddress);
    const seconds = limiters[kind].retryAfterSeconds(address, now().getTime());
    if (seconds !== null) {
      throw new ApiError(
        429,
        'too-many-requests',
        'Hiciste muchos intentos seguidos. Esperá un momento y volvé a probar.',
        { headers: { 'Retry-After': String(seconds) } },
      );
    }
  };

  const runRoute = async (
    route: Route,
    request: IncomingMessage,
    pathParameter: string,
    query: URLSearchParams,
  ): Promise<Outcome> => {
    if (route.isClientWrite && !isSameOrigin(request)) {
      throw new ApiError(403, 'origin-rejected', 'La solicitud viene de otro sitio.');
    }
    if (route.attempts) enforceLimit(request, route.attempts);
    const input = (body: unknown): RouteInput => ({
      request,
      pathParameter,
      query,
      body,
      now: now(),
    });
    route.authorize?.(input(null));
    if (route.takesBody) assertJsonRequest(request);
    const { body, headers } = route.handle(
      input(route.takesBody ? await readJsonBody(request) : null),
    );
    return jsonOutcome(200, body, headers);
  };

  const serveStatic = async (request: IncomingMessage, path: string): Promise<Outcome> => {
    assertMethod(request, READ_METHODS);
    if (!files.isBuilt) {
      throw new ApiError(
        503,
        'client-not-built',
        'La app del cliente todavía no está construida. Corré npm run build:cliente.',
      );
    }
    const file = files.find(path);
    if (!file) throw notFound();
    return files.reply(file, request);
  };

  const serveHealth = (request: IncomingMessage): Outcome => {
    assertMethod(request, READ_METHODS);
    db.prepare('SELECT 1').get();
    return jsonOutcome(200, { estado: 'ok' });
  };

  const respond = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const startedAt = performance.now();
    const url = request.url ?? '';
    const queryStart = url.indexOf('?');
    const path = queryStart === -1 ? url : url.slice(0, queryStart);
    const query = new URLSearchParams(queryStart === -1 ? '' : url.slice(queryStart + 1));
    const isApi = path === '/api' || path.startsWith('/api/');
    const match = isApi ? findMatch(routes, path) : null;
    const label = match?.template ?? (isApi ? '/api/*' : path === HEALTH_PATH ? path : 'app');

    const run = async (): Promise<Outcome> => {
      enforceLimit(request, 'general');
      if (path === HEALTH_PATH) return serveHealth(request);
      if (!isApi) return serveStatic(request, path);
      if (!match) throw notFound();
      assertMethod(
        request,
        match.candidates.map(({ method }) => method),
      );
      const route = match.candidates.find(({ method }) => method === request.method);
      if (!route) throw notFound();
      return runRoute(route, request, match.pathParameter, query);
    };

    let outcome: Outcome;
    try {
      outcome = await run();
    } catch (error) {
      if (!(error instanceof ApiError)) logger.failure(label, error);
      const failure =
        error instanceof ApiError
          ? error
          : new ApiError(500, 'internal', 'El servidor tuvo un problema. Probá de nuevo.');
      outcome = jsonOutcome(failure.status, failure.body, failure.details.headers);
    }
    const hasUnreadBody = !request.complete;
    response.writeHead(outcome.status, {
      ...SECURITY_HEADERS,
      ...outcome.headers,
      ...(hasUnreadBody ? { Connection: 'close' } : {}),
    });
    response.end(request.method === 'HEAD' ? undefined : (outcome.contents ?? undefined));
    logger.request({
      method: request.method ?? '',
      route: label,
      status: outcome.status,
      durationMs: Math.round(performance.now() - startedAt),
    });
  };

  const server = createServer(
    {
      requestTimeout: 30_000,
      headersTimeout: 10_000,
      keepAliveTimeout: 5000,
      connectionsCheckingInterval: 5000,
      maxHeaderSize: 16_384,
    },
    (request, response) => {
      respond(request, response).catch((error: unknown) => {
        logger.failure('respuesta', error);
        response.destroy();
      });
    },
  );
  server.maxConnections = 500;
  server.setTimeout(60_000);

  return {
    listen: (port, host) =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          server.on('error', (error) => logger.failure('servidor', error));
          const address = server.address();
          if (address === null || typeof address === 'string') {
            reject(new Error('El servidor no informó su puerto'));
            return;
          }
          resolve(address);
        });
      }),
    close: async () => {
      if (server.listening) {
        await new Promise<void>((resolve) => {
          const forced = setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS);
          server.close(() => {
            clearTimeout(forced);
            resolve();
          });
          server.closeIdleConnections();
        });
      }
      if (db.open) db.close();
    },
  };
}
