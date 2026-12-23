import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type IncomingHttpHeaders, type OutgoingHttpHeaders, request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import {
  createPlatformServer,
  type PlatformLimits,
  type PlatformServer,
  type RequestLog,
} from '../../src/server/server';
import { encodeInvitationCode, formatInvitationCode } from '../../src/shared/platform/access';
import {
  ACCESS_THROUGH_PARAMETER,
  CLIENT_API,
  COACH_API,
  CONSENT_VERSION,
  type RedeemAccepted,
  SPACE_HEADER,
} from '../../src/shared/platform/api';

export const ENROLLMENT_KEY = 'clave-ficticia-de-inscripcion-1234';
const HOUR_MS = 3_600_000;
const START = '2026-12-23T12:00:00.000Z';
const OPEN_LIMIT = { max: 100_000, windowMs: 60_000 };

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  bytes: Buffer;
  json: unknown;
}

export interface CallOptions {
  method?: string;
  headers?: OutgoingHttpHeaders;
  body?: unknown;
  rawBody?: string | Buffer;
}

export interface TestPlatform {
  folder: string;
  databasePath: string;
  port: number;
  origin: string;
  logs: RequestLog[];
  failures: unknown[];
  advance(ms: number): void;
  now(): Date;
  restart(): Promise<void>;
  stop(): Promise<void>;
  call(path: string, options?: CallOptions): Promise<Answer>;
}

export interface PlatformOptions {
  limits?: Partial<PlatformLimits>;
  publicOrigin?: string;
  allowsPlainHttp?: boolean;
  files?: Readonly<Record<string, string | Buffer>>;
}

function parseJson(text: string, type: string | undefined): unknown {
  return type?.startsWith('application/json') && text ? JSON.parse(text) : undefined;
}

export async function startPlatform({
  limits,
  publicOrigin,
  allowsPlainHttp,
  files = {},
}: PlatformOptions = {}): Promise<TestPlatform> {
  const folder = mkdtempSync(join(tmpdir(), 'coachdesk-servidor-'));
  const databasePath = join(folder, 'plataforma.db');
  const clientFolder = join(folder, 'client');
  for (const [name, contents] of Object.entries(files)) {
    const path = join(clientFolder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  let time = Date.parse(START);
  const logs: RequestLog[] = [];
  const failures: unknown[] = [];
  let server: PlatformServer;

  const platform: TestPlatform = {
    folder,
    databasePath,
    port: 0,
    origin: '',
    logs,
    failures,
    advance: (ms) => {
      time += ms;
    },
    now: () => new Date(time),
    restart: async () => {
      await server.close();
      await open();
    },
    stop: async () => {
      await server.close();
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
    call: (path, { method = 'GET', headers = {}, body, rawBody } = {}) =>
      new Promise((resolve, reject) => {
        const payload = rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
        const outgoing = request(
          {
            host: '127.0.0.1',
            port: platform.port,
            path,
            method,
            agent: false,
            headers: {
              ...(payload === undefined
                ? {}
                : {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload),
                  }),
              ...headers,
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('error', reject);
            response.on('end', () => {
              const bytes = Buffer.concat(chunks);
              const text = bytes.toString('utf8');
              resolve({
                status: response.statusCode ?? 0,
                headers: response.headers,
                text,
                bytes,
                json: parseJson(text, response.headers['content-type']),
              });
            });
          },
        );
        outgoing.on('error', reject);
        outgoing.end(payload);
      }),
  };

  async function open() {
    server = createPlatformServer({
      databasePath,
      clientFolder,
      enrollmentKey: ENROLLMENT_KEY,
      ...(publicOrigin === undefined ? {} : { publicOrigin }),
      ...(allowsPlainHttp === undefined ? {} : { allowsPlainHttp }),
      limits: {
        general: OPEN_LIMIT,
        enroll: OPEN_LIMIT,
        redeem: OPEN_LIMIT,
        connectionsPerAddress: 1000,
        ...limits,
      },
      logger: {
        request: (entry) => logs.push(entry),
        failure: (_route, error) => failures.push(error),
      },
      now: () => new Date(time),
    });
    const { port } = await server.listen(0, '127.0.0.1');
    platform.port = port;
    platform.origin = `http://127.0.0.1:${port}`;
  }

  await open();
  return platform;
}

export const hashCode = (code: string): string => createHash('sha256').update(code).digest('hex');

export const newCode = (): string => encodeInvitationCode(randomBytes(16));

export class TestCoach {
  constructor(
    readonly platform: TestPlatform,
    readonly token: string,
  ) {}

  call(path: string, options: CallOptions = {}): Promise<Answer> {
    return this.platform.call(path, {
      ...options,
      headers: { Authorization: `Bearer ${this.token}`, ...options.headers },
    });
  }

  publish(clientId: string, body: unknown): Promise<Answer> {
    return this.call(COACH_API.snapshot(clientId), { method: 'PUT', body });
  }

  invite(clientId: string, code: string, changes: object = {}): Promise<Answer> {
    return this.call(COACH_API.invitation(clientId), {
      method: 'PUT',
      body: {
        id: randomUUID(),
        codeHash: hashCode(code),
        expiresAt: new Date(this.platform.now().getTime() + 72 * HOUR_MS).toISOString(),
        ...changes,
      },
    });
  }

  revoke(clientId: string, through = this.lastSequence()): Promise<Answer> {
    return this.call(`${COACH_API.access(clientId)}?${ACCESS_THROUGH_PARAMETER}=${through}`, {
      method: 'DELETE',
    });
  }

  lastSequence(): number {
    const db = new Database(this.platform.databasePath, { readonly: true });
    const sequence = db
      .prepare<[string], number>('SELECT last_sequence FROM workspaces WHERE token_hash = ?')
      .pluck()
      .get(hashCode(this.token));
    db.close();
    return sequence ?? 0;
  }

  events(after = 0): Promise<Answer> {
    return this.call(`${COACH_API.events}?after=${after}`);
  }

  acknowledge(through: number): Promise<Answer> {
    return this.call(COACH_API.acknowledge, { method: 'POST', body: { through } });
  }
}

export class TestDevice {
  cookie = '';
  spaceId = '';

  constructor(readonly platform: TestPlatform) {}

  async call(path: string, options: CallOptions = {}): Promise<Answer> {
    const answer = await this.platform.call(path, {
      ...options,
      headers: {
        Origin: this.platform.origin,
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(this.spaceId ? { [SPACE_HEADER]: this.spaceId } : {}),
        ...options.headers,
      },
    });
    const [received] = answer.headers['set-cookie'] ?? [];
    if (received) this.cookie = received.split(';')[0] ?? '';
    return answer;
  }

  post(path: string, body: unknown = {}, headers: OutgoingHttpHeaders = {}): Promise<Answer> {
    return this.call(path, { method: 'POST', body, headers });
  }

  async redeem(code: string): Promise<Answer> {
    const answer = await this.post(CLIENT_API.redeem, { code });
    if (answer.status === 200) this.spaceId = (answer.json as RedeemAccepted).spaceId;
    return answer;
  }

  consent(): Promise<Answer> {
    return this.post(CLIENT_API.consent, { version: CONSENT_VERSION });
  }

  me(): Promise<Answer> {
    return this.call(CLIENT_API.me);
  }

  send(...events: unknown[]): Promise<Answer> {
    return this.post(CLIENT_API.events, { events });
  }
}

export async function enrollCoach(platform: TestPlatform): Promise<TestCoach> {
  const answer = await platform.call(COACH_API.enroll, {
    method: 'POST',
    body: { enrollmentKey: ENROLLMENT_KEY },
  });
  return new TestCoach(platform, (answer.json as { token: string }).token);
}

export async function joinClient(
  coach: TestCoach,
  clientName: string,
  clientId: string = randomUUID(),
): Promise<{ clientId: string; device: TestDevice; code: string }> {
  const code = newCode();
  await coach.publish(clientId, publication(1, { clientName }));
  await coach.invite(clientId, code);
  const device = new TestDevice(coach.platform);
  await device.redeem(formatInvitationCode(code));
  await device.consent();
  return { clientId, device, code };
}

export const publication = (revision: number, changes: object = {}) => ({
  revision,
  snapshot: {
    schema: 1,
    clientName: 'Gabriela Ficticia',
    coachName: 'Coach Ficticio',
    publishedAt: START,
    routines: [],
    diet: null,
    plans: [{ id: 1, name: 'Mensual', priceCents: 2_500_000, currency: 'CRC' }],
    memberships: [],
    charges: [],
    ...changes,
  },
});

export const deletionRequest = () => ({
  type: 'deletion-request',
  id: randomUUID(),
  requestedAt: START,
});

export const planRequest = (changes: object = {}) => ({
  type: 'plan-request',
  id: randomUUID(),
  planId: 1,
  planName: 'Mensual',
  requestedAt: START,
  ...changes,
});

export const longWorkout = (sets: number) => ({
  type: 'workout',
  id: randomUUID(),
  routineId: randomUUID(),
  routineName: 'Fuerza ficticia',
  dayId: randomUUID(),
  dayName: 'Día A',
  performedOn: '2026-12-23',
  startedAt: START,
  finishedAt: START,
  plannedSets: sets,
  sets: Array.from({ length: sets }, (_, index) => ({
    entryId: randomUUID(),
    exerciseId: 'sentadilla-barra',
    setNumber: (index % 20) + 1,
    reps: 10,
    loadGrams: 40_000,
    doneAt: START,
  })),
});
