import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatInvitationCode } from '../src/shared/platform/access';
import {
  API_VERSION,
  CLIENT_API,
  type ClientSpace,
  COACH_API,
  EVENTS_PAGE_BYTES,
  type EventsPage,
  RECENT_EVENTS_BYTES,
  RECENT_EVENTS_SIZE,
} from '../src/shared/platform/api';
import type { ClientEvent } from '../src/shared/platform/client-events';
import {
  deletionRequest,
  enrollCoach,
  hashCode,
  joinClient,
  longWorkout,
  newCode,
  planRequest,
  publication,
  startPlatform,
  type TestCoach,
  TestDevice,
  type TestPlatform,
} from './support/platform-server';

const DAY_MS = 86_400_000;

let platform: TestPlatform;
let coach: TestCoach;

beforeEach(async () => {
  platform = await startPlatform();
  coach = await enrollCoach(platform);
});

afterEach(async () => {
  await platform.stop();
  expect(platform.failures).toEqual([]);
});

const sequencesOf = (page: unknown) => (page as EventsPage).events.map(({ sequence }) => sequence);

describe('recorrido completo', () => {
  it('publica, invita, entra, acepta, registra y sincroniza', async () => {
    const clientId = randomUUID();
    const code = newCode();
    expect((await coach.call(COACH_API.status)).json).toEqual({
      apiVersion: API_VERSION,
      acknowledgedThrough: 0,
      clients: [],
    });
    expect((await coach.publish(clientId, publication(1))).json).toEqual({ revision: 1 });
    expect((await coach.invite(clientId, code)).status).toBe(200);

    const device = new TestDevice(platform);
    const redeemed = await device.redeem(formatInvitationCode(code).toLowerCase());
    expect(redeemed.status).toBe(200);
    expect(redeemed.headers['set-cookie']?.[0]).toMatch(
      /^coachdesk_sesion=[\w-]{43}; Path=\/; Max-Age=7776000; HttpOnly; SameSite=Strict$/,
    );
    expect((await device.consent()).status).toBe(200);
    expect((await device.me()).json).toEqual({
      spaceId: device.spaceId,
      consentVersion: 1,
      published: publication(1),
      events: [],
    });

    const event = planRequest();
    expect((await device.send(event)).json).toEqual({ accepted: [event.id] });
    expect((await coach.events()).json).toEqual({
      events: [{ sequence: 1, clientId, event }],
      hasMore: false,
    });
    expect((await coach.acknowledge(1)).status).toBe(200);
    expect((await coach.acknowledge(0)).status).toBe(200);
    expect((await coach.call(COACH_API.status)).json).toMatchObject({ acknowledgedThrough: 1 });
    expect((await device.me()).json).toMatchObject({ events: [event] });

    const exported = await device.call(CLIENT_API.export);
    expect(exported.headers['content-disposition']).toContain('attachment');
    expect(exported.json).toMatchObject({
      consent: { version: 1 },
      published: publication(1),
      events: [{ event }],
      sessions: [{ createdAt: platform.now().toISOString() }],
    });
    expect((await device.post(CLIENT_API.logout)).status).toBe(200);
    expect((await device.me()).status).toBe(401);
  });

  it('conserva todo después de reiniciar', async () => {
    const { clientId, device } = await joinClient(coach, 'Gabriela Ficticia');
    const event = planRequest();
    await device.send(event);
    await platform.restart();
    expect((await device.me()).json).toMatchObject({ events: [event] });
    expect((await coach.events()).json).toMatchObject({ events: [{ sequence: 1, clientId }] });
  });
});

describe('publicaciones', () => {
  it('acepta la repetición y rechaza lo viejo o distinto', async () => {
    const clientId = randomUUID();
    await coach.publish(clientId, publication(5));
    expect((await coach.publish(clientId, publication(5))).status).toBe(200);
    for (const body of [publication(4), publication(5, { clientName: 'Otro nombre' })]) {
      const stale = await coach.publish(clientId, body);
      expect(stale.status).toBe(409);
      expect(stale.json).toMatchObject({ currentRevision: 5, error: { code: 'revision-stale' } });
    }
    expect((await coach.publish(clientId, publication(9))).json).toEqual({ revision: 9 });
  });

  it('rechaza un cobro sin su membresía', async () => {
    const charge = {
      id: 1,
      membershipId: 9,
      dueOn: '2026-12-23',
      amountCents: 100,
      currency: 'CRC',
      paidOn: null,
    };
    const answer = await coach.publish(randomUUID(), publication(1, { charges: [charge] }));
    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({ error: { code: 'charge-orphan' } });
  });
});

describe('registros', () => {
  it('ignora repetidos entre lotes, dentro del lote y en paralelo', async () => {
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    const [first, second] = [planRequest(), planRequest()];
    expect((await device.send(first, first)).json).toEqual({ accepted: [first.id] });
    const answers = await Promise.all(Array.from({ length: 20 }, () => device.send(first, second)));
    expect(answers.map(({ status }) => status)).toEqual(Array(20).fill(200));
    expect(sequencesOf((await coach.events()).json)).toEqual([1, 2]);
  });

  it('no pierde envíos simultáneos de varios clientes', async () => {
    const joined = await Promise.all(
      ['Ana Ficticia', 'Beto Ficticio', 'Carla Ficticia'].map((name) => joinClient(coach, name)),
    );
    await Promise.all(
      joined.flatMap(({ device }) => Array.from({ length: 15 }, () => device.send(planRequest()))),
    );
    expect(sequencesOf((await coach.events()).json)).toEqual(
      Array.from({ length: 45 }, (_, index) => index + 1),
    );
  });

  it('entrega por páginas y en orden', async () => {
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    for (let batch = 0; batch < 3; batch += 1) {
      await device.send(...Array.from({ length: 40 }, () => planRequest()));
    }
    const first = (await coach.events()).json as EventsPage;
    expect([first.events.length, first.hasMore]).toEqual([100, true]);
    const second = (await coach.events(100)).json as EventsPage;
    expect([sequencesOf(second)[0], second.events.length, second.hasMore]).toEqual([
      101,
      20,
      false,
    ]);
  });

  it('corta las páginas también por peso y no pierde ninguno', async () => {
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    const sent: string[] = [];
    for (let batch = 0; batch < 10; batch += 1) {
      const workouts = Array.from({ length: 10 }, () => longWorkout(300));
      sent.push(...workouts.map(({ id }) => id));
      expect((await device.send(...workouts)).status).toBe(200);
    }
    const received: string[] = [];
    let pages = 0;
    let after = 0;
    let hasMore = true;
    while (hasMore) {
      const answer = await coach.events(after);
      expect(answer.bytes.length).toBeLessThanOrEqual(EVENTS_PAGE_BYTES);
      const page = answer.json as EventsPage;
      expect(page.events.length).toBeGreaterThan(0);
      received.push(...page.events.map(({ event }) => event.id));
      after = page.events.at(-1)?.sequence ?? after;
      hasMore = page.hasMore;
      pages += 1;
    }
    expect(received).toEqual(sent);
    expect(pages).toBeGreaterThan(1);

    const space = await device.me();
    const recent = (space.json as ClientSpace).events.map(({ id }) => id);
    expect(space.bytes.length).toBeLessThan(RECENT_EVENTS_BYTES + 5000);
    expect(recent.length).toBeGreaterThan(5);
    expect(recent).toEqual(sent.slice(-recent.length));

    const copy = (await device.call(CLIENT_API.export)).json as {
      events: { event: ClientEvent }[];
    };
    expect(copy.events.map(({ event }) => event.id)).toEqual(sent);
  }, 20_000);

  it('devuelve al cliente solo sus registros más recientes', async () => {
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    const sent: string[] = [];
    for (let batch = 0; batch < 21; batch += 1) {
      const events = Array.from({ length: 50 }, () => planRequest());
      sent.push(...events.map(({ id }) => id));
      await device.send(...events);
    }
    const { events } = (await device.me()).json as ClientSpace;
    expect(events.map(({ id }) => id)).toEqual(sent.slice(-RECENT_EVENTS_SIZE));
  }, 20_000);

  it('guarda una sola solicitud de borrado por cliente', async () => {
    const { device } = await joinClient(coach, 'Ana Ficticia');
    const other = await joinClient(coach, 'Beto Ficticio');
    const requests = [deletionRequest(), deletionRequest(), deletionRequest()] as const;
    const [first, second, third] = requests;
    expect((await device.send(first, second)).json).toEqual({ accepted: [first.id, second.id] });
    expect((await device.send(third)).json).toEqual({ accepted: [third.id] });
    await other.device.send(deletionRequest());
    expect(sequencesOf((await coach.events()).json)).toEqual([1, 2]);
    expect((await coach.events()).json).toMatchObject({ events: [{ event: first }, {}] });
  });

  it('guarda el registro aunque otro cliente ya haya usado el mismo identificador', async () => {
    const first = await joinClient(coach, 'Ana Ficticia');
    const second = await joinClient(coach, 'Beto Ficticio');
    const event = planRequest();
    const other = { ...event, planName: 'Quincenal' };
    const accepted = await first.device.send(event);
    const repeated = await second.device.send(other);
    expect(repeated.json).toEqual(accepted.json);
    expect((await second.device.me()).json).toMatchObject({ events: [other] });
    expect((await coach.events()).json).toMatchObject({
      events: [
        { clientId: first.clientId, event },
        { clientId: second.clientId, event: other },
      ],
    });
  });

  it('no reutiliza secuencias después de borrar, ni al reiniciar', async () => {
    const first = await joinClient(coach, 'Ana Ficticia');
    await first.device.send(planRequest(), planRequest());
    await coach.revoke(first.clientId);
    await platform.restart();
    const second = await joinClient(coach, 'Beto Ficticio');
    await second.device.send(planRequest());
    expect(sequencesOf((await coach.events()).json)).toEqual([3]);
  });

  it('rechaza un acuse de algo que todavía no existe', async () => {
    expect((await coach.acknowledge(7)).status).toBe(409);
    expect((await coach.call(COACH_API.status)).json).toMatchObject({ acknowledgedThrough: 0 });
  });
});

describe('invitaciones', () => {
  it('sirve en tres dispositivos y rechaza igual todo código que no sirve', async () => {
    const { clientId, code } = await joinClient(coach, 'Gabriela Ficticia');
    const second = new TestDevice(platform);
    expect((await second.redeem(code)).status).toBe(200);
    expect((await second.redeem(code)).status).toBe(200);
    expect((await new TestDevice(platform).redeem(code)).status).toBe(200);

    const exhausted = await new TestDevice(platform).redeem(code);
    const unknown = await new TestDevice(platform).redeem(newCode());
    const malformed = await new TestDevice(platform).redeem('hola');

    const cancelledCode = newCode();
    await coach.invite(clientId, cancelledCode);
    const currentCode = newCode();
    await coach.invite(clientId, currentCode);
    const cancelled = await new TestDevice(platform).redeem(cancelledCode);
    platform.advance(3 * DAY_MS);
    const expired = await new TestDevice(platform).redeem(currentCode);

    for (const answer of [exhausted, unknown, malformed, cancelled, expired]) {
      expect(answer.status).toBe(400);
      expect(answer.text).toBe(unknown.text);
      expect(answer.headers['set-cookie']).toBeUndefined();
    }
  });

  it('respeta el máximo de dispositivos con entradas simultáneas', async () => {
    const code = newCode();
    await coach.invite(randomUUID(), code);
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => new TestDevice(platform).redeem(code)),
    );
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(3);
  });

  it('repetir una invitación reemplazada no la revive', async () => {
    const clientId = randomUUID();
    const [oldCode, newerCode] = [newCode(), newCode()];
    const id = randomUUID();
    await coach.invite(clientId, oldCode, { id });
    expect((await coach.invite(clientId, oldCode, { id })).status).toBe(200);
    expect((await coach.invite(clientId, newerCode, { id })).status).toBe(409);
    await coach.invite(clientId, newerCode);
    expect((await coach.invite(clientId, oldCode, { id })).status).toBe(200);
    expect((await new TestDevice(platform).redeem(oldCode)).status).toBe(400);
    expect((await new TestDevice(platform).redeem(newerCode)).status).toBe(200);
  });

  it('nunca acepta más de 72 horas', async () => {
    const at = (ms: number) => new Date(platform.now().getTime() + ms).toISOString();
    const tooLong = await coach.invite(randomUUID(), newCode(), {
      expiresAt: at(3 * DAY_MS + 600_000),
    });
    expect(tooLong.json).toMatchObject({ error: { code: 'expiry-too-late' } });

    const code = newCode();
    const drifted = await coach.invite(randomUUID(), code, { expiresAt: at(3 * DAY_MS + 60_000) });
    expect(drifted.status).toBe(200);
    platform.advance(3 * DAY_MS);
    expect((await new TestDevice(platform).redeem(code)).status).toBe(400);
  });
});

describe('sesiones', () => {
  it('vencen a los 90 días sin uso y se renuevan con el uso', async () => {
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    platform.advance(80 * DAY_MS);
    expect((await device.me()).headers['set-cookie']?.[0]).toContain('Max-Age=7776000');
    platform.advance(80 * DAY_MS);
    expect((await device.me()).status).toBe(200);
    platform.advance(90 * DAY_MS);
    expect((await device.me()).status).toBe(401);
  });

  it('guarda solo huellas de tokens y códigos', async () => {
    const { device, code } = await joinClient(coach, 'Gabriela Ficticia');
    const db = new Database(platform.databasePath, { readonly: true });
    const stored = JSON.stringify([
      db.prepare('SELECT * FROM sessions').all(),
      db.prepare('SELECT * FROM invitations').all(),
      db.prepare('SELECT * FROM workspaces').all(),
    ]);
    db.close();
    const sessionToken = device.cookie.split('=')[1] ?? '';
    for (const secret of [sessionToken, code, coach.token]) {
      expect(stored).not.toContain(secret);
      expect(stored).toContain(hashCode(secret));
    }
  });
});

describe('estado para el coach', () => {
  it('lista los accesos vigentes y conserva el primer ingreso', async () => {
    const other = await enrollCoach(platform);
    await joinClient(other, 'Cliente Ajeno');
    const joinedAt = platform.now().toISOString();
    const { clientId, device, code } = await joinClient(coach, 'Gabriela Ficticia');
    const invited = randomUUID();
    await coach.invite(invited, newCode());
    const revoked = await joinClient(coach, 'Hugo Ficticio');
    await coach.revoke(revoked.clientId);

    const clients = [
      { clientId, name: 'Gabriela Ficticia', publishedRevision: 1, joinedAt },
      { clientId: invited, name: null, publishedRevision: null, joinedAt: null },
    ];
    const status = async () => (await coach.call(COACH_API.status)).json;
    expect(await status()).toMatchObject({ clients });
    platform.advance(1000);
    await device.post(CLIENT_API.logout);
    await new TestDevice(platform).redeem(code);
    platform.advance(100 * DAY_MS);
    await platform.restart();
    expect(await status()).toEqual({ apiVersion: API_VERSION, acknowledgedThrough: 0, clients });
  });
});

describe('retiro del acceso', () => {
  it('no borra nada si quedan registros sin bajar', async () => {
    const ana = await joinClient(coach, 'Ana Ficticia');
    const beto = await joinClient(coach, 'Beto Ficticio');
    await ana.device.send(planRequest(), planRequest());
    await beto.device.send(planRequest());

    const pending = await coach.revoke(ana.clientId, 1);
    expect(pending.status).toBe(409);
    expect(pending.json).toMatchObject({ error: { code: 'events-pending' }, pendingThrough: 2 });
    expect((await ana.device.me()).json).toMatchObject({ published: { revision: 1 } });
    expect((await coach.publish(ana.clientId, publication(2))).status).toBe(200);

    const removed = { clientId: ana.clientId, removed: true };
    expect((await coach.revoke(ana.clientId, 2)).json).toEqual(removed);
    expect((await coach.revoke(ana.clientId, 0)).json).toEqual(removed);
    expect(sequencesOf((await coach.events()).json)).toEqual([3]);
  });

  it('no acepta un punto que el servidor todavía no tiene', async () => {
    const { clientId, device } = await joinClient(coach, 'Ana Ficticia');
    await device.send(planRequest());
    const answer = await coach.revoke(clientId, 2);
    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({ error: { code: 'through-ahead' } });
    expect((await device.me()).status).toBe(200);
    expect((await coach.publish(clientId, publication(2))).status).toBe(200);
  });

  it.each(['', '?through=', '?through=-1', '?through=1.5', '?through=x', '?through=1&through=9'])(
    'exige saber hasta dónde se bajó: «%s»',
    async (query) => {
      const { clientId, device } = await joinClient(coach, 'Ana Ficticia');
      const answer = await coach.call(`${COACH_API.access(clientId)}${query}`, {
        method: 'DELETE',
      });
      expect(answer.status).toBe(400);
      expect(answer.json).toMatchObject({ error: { code: 'through-invalid' } });
      expect((await device.me()).status).toBe(200);
    },
  );

  it('cierra las sesiones, borra todo y recuerda el identificador retirado', async () => {
    const { clientId, device, code } = await joinClient(coach, 'Gabriela Ficticia');
    await device.send(planRequest());
    expect(sequencesOf((await coach.events()).json)).toEqual([1]);

    expect((await coach.revoke(clientId)).status).toBe(200);
    expect((await device.me()).status).toBe(401);
    expect((await device.send(planRequest())).status).toBe(401);
    expect((await new TestDevice(platform).redeem(code)).status).toBe(400);
    expect((await coach.events()).json).toEqual({ events: [], hasMore: false });
    expect((await coach.revoke(clientId)).status).toBe(200);

    await platform.restart();
    for (const answer of [
      await coach.publish(clientId, publication(99)),
      await coach.invite(clientId, newCode()),
    ]) {
      expect(answer.status).toBe(410);
      expect(answer.json).toMatchObject({ error: { code: 'access-revoked' } });
    }

    const db = new Database(platform.databasePath, { readonly: true });
    const count = (table: string) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
    expect(['clients', 'invitations', 'sessions', 'events'].map(count)).toEqual([0, 0, 0, 0]);
    expect(db.prepare('SELECT uid FROM revoked_clients').pluck().all()).toEqual([clientId]);
    db.close();
  });

  it('recuerda el retiro de un cliente que nunca se publicó', async () => {
    const clientId = randomUUID();
    expect((await coach.revoke(clientId)).status).toBe(200);
    expect((await coach.publish(clientId, publication(1))).status).toBe(410);
  });

  it('permite volver a invitar con un identificador nuevo', async () => {
    const { clientId } = await joinClient(coach, 'Gabriela Ficticia');
    await coach.revoke(clientId);
    const { device } = await joinClient(coach, 'Gabriela Ficticia');
    expect((await device.me()).json).toMatchObject({ events: [], published: { revision: 1 } });
  });
});
