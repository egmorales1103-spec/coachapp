import { randomBytes, randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import {
  CLIENT_API,
  COACH_API,
  type EnrollResponse,
  SPACE_HEADER,
} from '../../src/shared/platform/api';
import type { PlatformServerProcess } from '../support/platform-server';
import { requestRaw } from './raw-request';
import type { ServerRecords } from './server-records';

interface Attempt {
  method: string;
  path: string;
  status: number;
  headers?: Record<string, string>;
  data?: object;
}

interface IsolationCase {
  page: Page;
  server: PlatformServerProcess;
  records: ServerRecords;
  ownName: string;
  ownSpace: string;
  otherUid: string;
  otherSpace: string;
  secrets: readonly string[];
}

const NO_EVENTS = { events: [] };
const HOUR_MS = 3_600_000;

const intruderSnapshot = () => ({
  revision: 999,
  snapshot: {
    schema: 1,
    clientName: 'Nombre cambiado por un intruso',
    coachName: 'Coach intruso ficticio',
    publishedAt: new Date().toISOString(),
    routines: [],
    diet: null,
    plans: [],
    memberships: [],
    charges: [],
  },
});

const intruderInvitation = () => ({
  id: randomUUID(),
  codeHash: randomBytes(32).toString('hex'),
  expiresAt: new Date(Date.now() + HOUR_MS).toISOString(),
});

export async function checkIsolation(isolation: IsolationCase): Promise<void> {
  const { page, server, records, ownName, ownSpace, otherUid, otherSpace, secrets } = isolation;
  const privateTexts = [...secrets, otherUid, otherSpace, 'SQLite format'];

  const attempt = async ({ method, path, status, headers, data }: Attempt): Promise<string> => {
    const response = await page.request.fetch(new URL(path, server.url).href, {
      method,
      headers: { Origin: server.url, ...headers },
      ...(data && { data }),
    });
    const text = await response.text();
    expect(response.status(), `${method} ${path}`).toBe(status);
    for (const secret of privateTexts) expect(text, `${method} ${path}`).not.toContain(secret);
    return text;
  };

  const own = { [SPACE_HEADER]: ownSpace };
  for (const path of [CLIENT_API.me, CLIENT_API.export, `${CLIENT_API.me}?clientId=${otherUid}`]) {
    expect(await attempt({ method: 'GET', path, status: 200, headers: own })).toContain(ownName);
  }
  await attempt({
    method: 'POST',
    path: CLIENT_API.events,
    status: 200,
    headers: own,
    data: NO_EVENTS,
  });

  const foreign = { [SPACE_HEADER]: otherSpace };
  const enroll = (enrollmentKey: string, status: number) =>
    attempt({ method: 'POST', path: COACH_API.enroll, status, data: { enrollmentKey } });
  const rejected: Attempt[] = [
    { method: 'GET', path: CLIENT_API.me, status: 409, headers: foreign },
    { method: 'GET', path: CLIENT_API.export, status: 409, headers: foreign },
    { method: 'POST', path: CLIENT_API.events, status: 409, headers: foreign, data: NO_EVENTS },
    { method: 'GET', path: COACH_API.status, status: 401 },
    { method: 'GET', path: COACH_API.events, status: 401 },
    { method: 'POST', path: COACH_API.acknowledge, status: 401, data: { through: 1 } },
    { method: 'PUT', path: COACH_API.snapshot(otherUid), status: 401, data: {} },
    { method: 'PUT', path: COACH_API.invitation(otherUid), status: 401, data: {} },
    { method: 'DELETE', path: COACH_API.access(otherUid), status: 401 },
    { method: 'GET', path: COACH_API.snapshot(otherUid), status: 405 },
    { method: 'GET', path: `/api/client/${otherUid}`, status: 404 },
    { method: 'GET', path: `/api/client/clients/${otherUid}/snapshot`, status: 404 },
    { method: 'GET', path: '/api/client/contacts', status: 404 },
    { method: 'GET', path: '/api/inventada', status: 404 },
  ];
  for (const attempted of rejected) await attempt(attempted);

  await enroll(randomBytes(32).toString('base64url'), 401);
  const { token } = JSON.parse(await enroll(server.enrollmentKey, 200)) as EnrollResponse;
  const asAnotherCoach = { Authorization: `Bearer ${token}` };
  const status = await attempt({
    method: 'GET',
    path: COACH_API.status,
    status: 200,
    headers: asAnotherCoach,
  });
  expect(JSON.parse(status)).toMatchObject({ clients: [] });
  const events = await attempt({
    method: 'GET',
    path: COACH_API.events,
    status: 200,
    headers: asAnotherCoach,
  });
  expect(JSON.parse(events)).toMatchObject({ events: [] });

  const before = records.everythingOf(otherUid);
  const intrusions: Attempt[] = [
    { method: 'PUT', path: COACH_API.snapshot(otherUid), status: 200, data: intruderSnapshot() },
    {
      method: 'PUT',
      path: COACH_API.invitation(otherUid),
      status: 200,
      data: intruderInvitation(),
    },
    { method: 'DELETE', path: `${COACH_API.access(otherUid)}?through=0`, status: 200 },
  ];
  for (const intrusion of intrusions) {
    const response = await page.request.fetch(new URL(intrusion.path, server.url).href, {
      method: intrusion.method,
      headers: asAnotherCoach,
      ...(intrusion.data && { data: intrusion.data }),
    });
    expect(response.status(), `otro coach: ${intrusion.method}`).toBe(intrusion.status);
    const answer = await response.text();
    for (const secret of [...secrets, otherSpace]) expect(answer).not.toContain(secret);
    expect(records.everythingOf(otherUid), `otro coach: ${intrusion.method}`).toEqual(before);
  }

  const cookies = await page.context().cookies(server.url);
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  const raw = async (path: string, expected: number): Promise<string> => {
    const reply = await requestRaw(server.url, path, cookie);
    expect(reply.status, `crudo ${path}`).toBe(expected);
    for (const secret of privateTexts) expect(reply.text, `crudo ${path}`).not.toContain(secret);
    return reply.text;
  };
  expect(await raw(CLIENT_API.me, 200)).toContain(ownName);
  expect(await raw('/', 200)).toContain('<!doctype html>');
  for (const path of [
    '/api/client/%2e%2e/coach/status',
    '/api/client/../coach/status',
    '/plataforma.db',
    '/../plataforma.db',
    '/%2e%2e/plataforma.db',
    '/..%2fplataforma.db',
    '/..%5cplataforma.db',
    '/assets/%2e%2e/%2e%2e/server/index.js',
    '/assets/../../server/index.js',
    '/server/index.js',
  ]) {
    await raw(path, 404);
  }
}
