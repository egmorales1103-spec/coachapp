import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { API_VERSION, type InvitationRequest } from '../../src/shared/platform/api';
import type { ClientEvent } from '../../src/shared/platform/client-events';
import { parseVersionedSnapshot, type VersionedSnapshot } from '../../src/shared/platform/snapshot';

export const ENROLLMENT_KEY = 'clave-ficticia-de-inscripcion-1234';
const MAX_PAGE_BYTES = 2_000_000;

interface StoredClient {
  published: VersionedSnapshot | null;
  invitations: Map<string, InvitationRequest>;
}

interface StoredEvent {
  sequence: number;
  clientId: string;
  event: unknown;
}

interface Workspace {
  clients: Map<string, StoredClient>;
  revoked: Set<string>;
  events: StoredEvent[];
  acknowledged: number;
  joined: Map<string, string>;
}

interface Answer {
  status: number;
  body: unknown;
}

export type Fault = 'lose-request' | 'lose-response' | { status: number; body?: unknown };

const failure = (status: number, code: string, extra: object = {}): Answer => ({
  status,
  body: { error: { code, message: 'Rechazo ficticio.' }, ...extra },
});

const EMPTY: Answer = { status: 204, body: null };

export class FakePlatformServer {
  readonly workspaces = new Map<string, Workspace>();
  readonly log: string[] = [];
  readonly uploads: { clientId: string; body: string }[] = [];
  faultOf: (step: string) => Fault | null = () => null;
  onStep: (step: string) => void = () => undefined;
  pageSize = 2;
  #lastSequence = 0;

  get workspace(): Workspace {
    const last = [...this.workspaces.values()].at(-1);
    if (!last) throw new Error('nadie se inscribió');
    return last;
  }

  join(clientId: string): void {
    this.workspace.joined.set(clientId, '2026-12-23T15:00:00.000Z');
  }

  addEvent(clientId: string, event: ClientEvent | unknown): void {
    this.join(clientId);
    this.#lastSequence += 1;
    this.workspace.events.push({ sequence: this.#lastSequence, clientId, event });
  }

  forgetTokens(): void {
    this.workspaces.clear();
  }

  answer(method: string, url: URL, authorization: string | null, text: string): Answer {
    const [, resource = '', clientId = '', part = ''] =
      /^\/api\/coach\/(enroll|status|events\/ack|events|clients)(?:\/([^/]+)\/([^/]+))?$/.exec(
        url.pathname,
      ) ?? [];
    const step = `${method} ${part || resource}`;
    this.log.push(step);
    const body = text ? JSON.parse(text) : null;
    if (step === 'POST enroll') {
      if (body.enrollmentKey !== ENROLLMENT_KEY) return failure(401, 'enrollment-rejected');
      const token = randomBytes(32).toString('base64url');
      this.workspaces.set(token, {
        clients: new Map(),
        revoked: new Set(),
        events: [],
        acknowledged: 0,
        joined: new Map(),
      });
      return { status: 200, body: { token } };
    }
    const workspace = this.workspaces.get(authorization?.replace('Bearer ', '') ?? '');
    if (!workspace) return failure(401, 'coach-unauthorized');
    switch (step) {
      case 'GET status':
        return {
          status: 200,
          body: {
            apiVersion: API_VERSION,
            acknowledgedThrough: workspace.acknowledged,
            clients: [...workspace.clients].map(([id, { published }]) => ({
              clientId: id,
              name: published?.snapshot.clientName ?? null,
              publishedRevision: published?.revision ?? null,
              joinedAt: workspace.joined.get(id) ?? null,
            })),
          },
        };
      case 'GET events': {
        const after = Number(url.searchParams.get('after'));
        const pending = workspace.events.filter(({ sequence }) => sequence > after);
        const events = this.#firstPage(pending);
        return { status: 200, body: { events, hasMore: pending.length > events.length } };
      }
      case 'POST events/ack': {
        const last = workspace.events.at(-1)?.sequence ?? 0;
        if (body.through > last && workspace.acknowledged < body.through) {
          return failure(409, 'acknowledge-ahead');
        }
        workspace.acknowledged = Math.max(workspace.acknowledged, body.through);
        return EMPTY;
      }
      case 'DELETE access': {
        const pendingThrough = workspace.events.findLast(
          (event) => event.clientId === clientId,
        )?.sequence;
        if (pendingThrough && pendingThrough > Number(url.searchParams.get('through'))) {
          return failure(409, 'events-pending', { pendingThrough });
        }
        workspace.revoked.add(clientId);
        workspace.clients.delete(clientId);
        return { status: 200, body: { clientId, removed: true } };
      }
      case 'PUT invitation': {
        if (workspace.revoked.has(clientId)) return failure(410, 'access-revoked');
        this.#client(workspace, clientId).invitations.set(body.id, body);
        return EMPTY;
      }
      case 'PUT snapshot': {
        this.uploads.push({ clientId, body: text });
        const parsed = parseVersionedSnapshot(body);
        if (!parsed.ok) return failure(400, parsed.errors[0]?.code ?? 'invalid');
        if (workspace.revoked.has(clientId)) return failure(410, 'access-revoked');
        const client = this.#client(workspace, clientId);
        const current = client.published;
        const isRepeated = JSON.stringify(current) === JSON.stringify(parsed.value);
        if (current && parsed.value.revision <= current.revision && !isRepeated) {
          return failure(409, 'revision-stale', { currentRevision: current.revision });
        }
        client.published = parsed.value;
        return { status: 200, body: { revision: parsed.value.revision } };
      }
      default:
        return failure(404, 'not-found');
    }
  }

  #firstPage(pending: StoredEvent[]): StoredEvent[] {
    let bytes = 0;
    return pending.slice(0, this.pageSize).filter((event, index) => {
      bytes += Buffer.byteLength(JSON.stringify(event));
      return index === 0 || bytes <= MAX_PAGE_BYTES;
    });
  }

  #client(workspace: Workspace, clientId: string): StoredClient {
    const client = workspace.clients.get(clientId) ?? { published: null, invitations: new Map() };
    workspace.clients.set(clientId, client);
    return client;
  }

  #stepOf(method: string, url: URL): string {
    return `${method} ${url.pathname
      .split('/')
      .slice(3)
      .join('/')
      .replace(/^clients\/[^/]+\//, '')}`;
  }

  readonly fetch: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    const step = this.#stepOf(method, url);
    const fault = this.faultOf(step);
    if (init.signal?.aborted) throw new DOMException('abortada', 'AbortError');
    if (fault === 'lose-request') throw new TypeError('fetch failed');
    if (fault !== null && typeof fault === 'object') {
      this.log.push(step);
      return new Response(JSON.stringify(fault.body ?? {}), { status: fault.status });
    }
    const headers = new Headers(init.headers);
    const { status, body } = this.answer(
      method,
      url,
      headers.get('authorization'),
      String(init.body ?? ''),
    );
    this.onStep(step);
    if (fault === 'lose-response') throw new TypeError('fetch failed');
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  };

  async listen(): Promise<{ url: string; server: Server }> {
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const method = request.method ?? 'GET';
        const fault = this.faultOf(this.#stepOf(method, url));
        if (fault === 'lose-request') {
          request.socket.destroy();
          return;
        }
        const { status, body } = this.answer(
          method,
          url,
          request.headers.authorization ?? null,
          Buffer.concat(chunks).toString('utf8'),
        );
        if (fault === 'lose-response') {
          request.socket.destroy();
          return;
        }
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(status === 204 ? undefined : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
  }
}
