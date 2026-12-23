import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressKey } from '../src/server/rate-limit';
import { CLIENT_API, COACH_API, MAX_REQUEST_BYTES } from '../src/shared/platform/api';
import {
  type Answer,
  deletionRequest,
  ENROLLMENT_KEY,
  enrollCoach,
  joinClient,
  newCode,
  planRequest,
  publication,
  startPlatform,
  type TestCoach,
  TestDevice,
  type TestPlatform,
} from './support/platform-server';

const codeOf = (answer: Answer): unknown =>
  (answer.json as { error?: { code?: unknown } } | undefined)?.error?.code;

const CLIENT_CALLS = [
  ['GET', CLIENT_API.me],
  ['GET', CLIENT_API.export],
  ['POST', CLIENT_API.consent],
  ['POST', CLIENT_API.events],
] as const;

const SOME_ID = randomUUID();
const COACH_CALLS = [
  ['GET', COACH_API.status],
  ['GET', COACH_API.events],
  ['POST', COACH_API.acknowledge],
  ['PUT', COACH_API.snapshot(SOME_ID)],
  ['PUT', COACH_API.invitation(SOME_ID)],
  ['DELETE', COACH_API.access(SOME_ID)],
] as const;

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

const optionsFor = (method: string) =>
  method === 'GET' || method === 'DELETE' ? { method } : { method, body: {} };

describe('quién puede entrar', () => {
  it.each(CLIENT_CALLS)(
    '%s %s exige sesión y no acepta el token del coach',
    async (method, path) => {
      const anonymous = new TestDevice(platform);
      expect(codeOf(await anonymous.call(path, optionsFor(method)))).toBe('session-required');
      const headers = { Authorization: `Bearer ${coach.token}` };
      const withToken = await anonymous.call(path, { ...optionsFor(method), headers });
      expect([withToken.status, codeOf(withToken)]).toEqual([401, 'session-required']);
      const asCookie = { Cookie: `coachdesk_sesion=${coach.token}` };
      expect(
        (await anonymous.call(path, { ...optionsFor(method), headers: asCookie })).status,
      ).toBe(401);
    },
  );

  it.each(COACH_CALLS)(
    '%s %s exige token y no acepta la sesión del cliente',
    async (method, path) => {
      const { device } = await joinClient(coach, 'Gabriela Ficticia');
      const sessionToken = device.cookie.split('=')[1];
      for (const headers of [{}, { Authorization: `Bearer ${sessionToken}` }]) {
        const answer = await device.call(path, { ...optionsFor(method), headers });
        expect([answer.status, codeOf(answer)]).toEqual([401, 'coach-unauthorized']);
      }
    },
  );

  it('no inscribe con otra clave', async () => {
    for (const enrollmentKey of [`${ENROLLMENT_KEY}x`, '', 'otra-clave']) {
      const answer = await platform.call(COACH_API.enroll, {
        method: 'POST',
        body: { enrollmentKey },
      });
      expect([answer.status, codeOf(answer)]).toEqual([401, 'enrollment-rejected']);
    }
  });

  it('una escritura para otro espacio, o que no dice para cuál, no guarda nada', async () => {
    const { device: first } = await joinClient(coach, 'Gabriela Ficticia');
    const { device: second } = await joinClient(coach, 'Hugo Ficticio');
    const own = second.spaceId;
    for (const declared of [first.spaceId, '', 'x', own.toUpperCase()]) {
      second.spaceId = declared;
      const answers = [
        await second.send(planRequest()),
        await second.send(deletionRequest()),
        await second.consent(),
      ];
      for (const answer of answers) {
        expect([answer.status, codeOf(answer)]).toEqual([409, 'space-mismatch']);
        expect(answer.text).not.toContain(own);
      }
    }
    second.spaceId = first.spaceId;
    expect((await second.me()).status).toBe(409);
    expect((await second.call(CLIENT_API.export)).status).toBe(409);
    expect((await coach.events()).json).toMatchObject({ events: [] });
    second.spaceId = own;
    expect((await second.send(planRequest())).status).toBe(200);
    second.spaceId = first.spaceId;
    expect((await second.post(CLIENT_API.logout)).status).toBe(200);
  });

  it('aceptar para otro espacio no registra la aceptación', async () => {
    const { device: other } = await joinClient(coach, 'Hugo Ficticio');
    const clientId = randomUUID();
    const code = newCode();
    await coach.publish(clientId, publication(1));
    await coach.invite(clientId, code);
    const device = new TestDevice(platform);
    await device.redeem(code);
    const own = device.spaceId;
    device.spaceId = other.spaceId;
    expect((await device.consent()).status).toBe(409);
    device.spaceId = own;
    expect(codeOf(await device.me())).toBe('consent-required');
  });

  it('el identificador del espacio es estable, propio de cada acceso y no muestra el del coach', async () => {
    const clientId = randomUUID();
    const { device, code } = await joinClient(coach, 'Gabriela Ficticia', clientId);
    const again = new TestDevice(platform);
    await again.redeem(code);
    expect(again.spaceId).toBe(device.spaceId);
    expect(device.spaceId).toMatch(/^[0-9a-f]{64}$/);
    expect((await device.me()).text).not.toContain(clientId);
    await platform.restart();
    expect((await device.me()).json).toMatchObject({ spaceId: device.spaceId });
    const otherCoach = await enrollCoach(platform);
    const { device: sameId } = await joinClient(otherCoach, 'Gabriela Ficticia', clientId);
    expect(sameId.spaceId).not.toBe(device.spaceId);
  });

  it('sin consentimiento no entrega ningún dato ni acepta registros', async () => {
    const clientId = randomUUID();
    const code = newCode();
    await coach.publish(clientId, publication(1, { clientName: 'Nombre Muy Ficticio' }));
    await coach.invite(clientId, code);
    const device = new TestDevice(platform);
    await device.redeem(code);
    const answers = [await device.me(), await device.send(planRequest())];
    for (const answer of answers) {
      expect(answer.status).toBe(403);
      expect(answer.json).toEqual({
        error: { code: 'consent-required', message: expect.any(String) },
        spaceId: device.spaceId,
      });
    }
    const outdated = await device.post(CLIENT_API.consent, { version: 99 });
    expect(codeOf(outdated)).toBe('consent-outdated');
    expect((await device.me()).status).toBe(403);
    expect((await coach.events()).json).toMatchObject({ events: [] });
  });
});

describe('irse sin aceptar', () => {
  const joinWithoutConsent = async () => {
    const clientId = randomUUID();
    const code = newCode();
    await coach.publish(clientId, publication(1));
    await coach.invite(clientId, code);
    const device = new TestDevice(platform);
    await device.redeem(code);
    return { clientId, device };
  };

  it('puede descargar su copia y pedir el borrado', async () => {
    const { clientId, device } = await joinWithoutConsent();
    expect((await device.call(CLIENT_API.export)).json).toMatchObject({
      consent: null,
      joinedAt: platform.now().toISOString(),
      published: publication(1),
    });
    const request = deletionRequest();
    expect((await device.send(request)).json).toEqual({ accepted: [request.id] });
    expect((await device.send(request)).json).toEqual({ accepted: [request.id] });
    expect((await coach.events()).json).toEqual({
      events: [{ sequence: 1, clientId, event: request }],
      hasMore: false,
    });
    expect((await device.me()).status).toBe(403);
  });

  it('de un lote mezclado acepta solo la solicitud de borrado', async () => {
    const { device } = await joinWithoutConsent();
    const request = deletionRequest();
    const answer = await device.send(planRequest(), request);
    expect(answer.json).toEqual({ accepted: [request.id] });
    expect((await coach.events()).json).toMatchObject({ events: [{ event: request }] });
    expect((await device.send()).status).toBe(403);
  });
});

describe('separación entre clientes', () => {
  it('la sesión de A nunca llega a los datos de B', async () => {
    const a = await joinClient(coach, 'Ana Ficticia');
    const b = await joinClient(coach, 'Beto Ficticio');
    const secret = planRequest({ planName: 'Plan privado de Beto' });
    await b.device.send(secret);

    const attempts = [
      await a.device.call(`${CLIENT_API.me}?clientId=${b.clientId}`),
      await a.device.call(`${CLIENT_API.export}?clientId=${b.clientId}&uid=${b.clientId}`),
      await a.device.call(CLIENT_API.me, {
        headers: { 'X-Client-Id': b.clientId, 'X-Forwarded-User': b.clientId },
      }),
      await a.device.call(`${CLIENT_API.me}/${b.clientId}`),
      await a.device.call(COACH_API.snapshot(b.clientId)),
      await a.device.call(COACH_API.events),
    ];
    for (const answer of attempts) {
      expect(answer.text).not.toContain('Beto');
      expect(answer.text).not.toContain(b.clientId);
    }

    const own = planRequest({ clientId: b.clientId });
    await a.device.post(CLIENT_API.events, { clientId: b.clientId, events: [own] });
    expect((await b.device.me()).json).toMatchObject({ events: [secret] });
    expect((await coach.events(1)).json).toMatchObject({ events: [{ clientId: a.clientId }] });
  });

  it('dos cookies de sesión juntas no abren ninguna', async () => {
    const a = await joinClient(coach, 'Ana Ficticia');
    const b = await joinClient(coach, 'Beto Ficticio');
    const headers = { Cookie: `${a.device.cookie}; ${b.device.cookie}` };
    expect((await platform.call(CLIENT_API.me, { headers })).status).toBe(401);
  });

  it('revocar a A no afecta a B', async () => {
    const a = await joinClient(coach, 'Ana Ficticia');
    const b = await joinClient(coach, 'Beto Ficticio');
    await coach.revoke(a.clientId);
    expect((await a.device.me()).status).toBe(401);
    expect((await b.device.me()).status).toBe(200);
  });
});

describe('separación entre coaches', () => {
  it('un coach no ve, cambia ni borra lo de otro, aunque el identificador sea el mismo', async () => {
    const other = await enrollCoach(platform);
    const { clientId, device, code } = await joinClient(coach, 'Ana Ficticia');
    await device.send(planRequest());

    expect((await other.events()).json).toEqual({ events: [], hasMore: false });
    expect((await other.acknowledge(1)).status).toBe(409);
    expect((await other.publish(clientId, publication(50, { clientName: 'Intruso' }))).status).toBe(
      200,
    );
    await other.invite(clientId, newCode());
    expect((await other.revoke(clientId)).status).toBe(200);

    expect((await device.me()).json).toMatchObject({
      published: { revision: 1, snapshot: { clientName: 'Ana Ficticia' } },
    });
    expect((await coach.events()).json).toMatchObject({ events: [{ sequence: 1, clientId }] });
    expect((await new TestDevice(platform).redeem(code)).status).toBe(200);
    expect((await coach.publish(clientId, publication(2))).status).toBe(200);
    expect((await other.publish(clientId, publication(51))).status).toBe(410);
  });

  it('dos coaches con el mismo identificador de cliente tienen espacios distintos', async () => {
    const other = await enrollCoach(platform);
    const clientId = randomUUID();
    const mine = await joinClient(coach, 'Ana Ficticia', clientId);
    const theirs = await joinClient(other, 'Beto Ficticio', clientId);
    const event = planRequest();
    await mine.device.send(event);
    expect((await theirs.device.me()).json).toMatchObject({
      published: { snapshot: { clientName: 'Beto Ficticio' } },
      events: [],
    });
    expect((await other.events()).json).toMatchObject({ events: [] });
  });
});

describe('solicitudes inválidas', () => {
  it('exige el mismo origen en las escrituras del cliente', async () => {
    const { device } = await joinClient(coach, 'Ana Ficticia');
    const foreign = [
      { Origin: 'https://otro-sitio.test' },
      { Origin: 'null' },
      { Origin: `http://localhost:${platform.port}` },
      { Origin: `https://127.0.0.1:${platform.port}` },
      { Origin: `${platform.origin}/` },
      { 'Sec-Fetch-Site': 'cross-site' },
    ];
    for (const headers of foreign) {
      for (const path of [
        CLIENT_API.redeem,
        CLIENT_API.consent,
        CLIENT_API.events,
        CLIENT_API.logout,
      ]) {
        expect(codeOf(await device.post(path, {}, headers))).toBe('origin-rejected');
      }
    }
    const withoutOrigin = await platform.call(CLIENT_API.logout, {
      method: 'POST',
      body: {},
      headers: { Cookie: device.cookie },
    });
    expect(withoutOrigin.status).toBe(403);
    expect((await device.me()).status).toBe(200);
  });

  it.each([
    'text/plain',
    'application/x-www-form-urlencoded',
    'application/jsonp',
    'application/json; charset=latin1',
  ])('rechaza el tipo %s', async (type) => {
    const answer = await coach.call(COACH_API.acknowledge, {
      method: 'POST',
      rawBody: '{"through":0}',
      headers: { 'Content-Type': type },
    });
    expect(answer.status).toBe(415);
  });

  it.each([
    ['JSON cortado', '{"through":'],
    ['cuerpo vacío', ''],
    ['UTF-8 roto', Buffer.from([0x22, 0xff, 0x22])],
    ['una lista', '[]'],
    ['null', 'null'],
    ['un número como texto', '{"through":"1"}'],
    ['anidado sin fin', '['.repeat(200_000)],
    ['valor heredado', '{"__proto__":{"through":0}}'],
  ])('responde 400 ante %s', async (_name, rawBody) => {
    const answer = await coach.call(COACH_API.acknowledge, { method: 'POST', rawBody });
    expect(answer.status).toBe(400);
    expect(codeOf(answer)).toEqual(expect.any(String));
  });

  it('rechaza por tamaño declarado sin esperar el cuerpo', async () => {
    const received = await new Promise<string>((resolve, reject) => {
      const socket = connect(platform.port, '127.0.0.1');
      let text = '';
      socket.on('data', (chunk) => {
        text += chunk.toString('utf8');
      });
      socket.on('close', () => resolve(text));
      socket.on('error', reject);
      socket.write(
        [
          `POST ${COACH_API.acknowledge} HTTP/1.1`,
          'Host: 127.0.0.1',
          `Authorization: Bearer ${coach.token}`,
          'Content-Type: application/json',
          `Content-Length: ${MAX_REQUEST_BYTES + 1}`,
          '',
          '',
        ].join('\r\n'),
      );
    });
    expect(received).toMatch(/^HTTP\/1\.1 413 /);
    expect(received.toLowerCase()).toContain('connection: close');
  });

  it('corta un cuerpo por partes apenas pasa el máximo', async () => {
    const received = await new Promise<string>((resolve, reject) => {
      const socket = connect(platform.port, '127.0.0.1');
      let text = '';
      socket.on('data', (chunk) => {
        text += chunk.toString('utf8');
      });
      socket.on('close', () => resolve(text));
      socket.on('error', (error) => (text ? resolve(text) : reject(error)));
      const part = ' '.repeat(MAX_REQUEST_BYTES + 1);
      socket.write(
        [
          `POST ${COACH_API.acknowledge} HTTP/1.1`,
          'Host: 127.0.0.1',
          `Authorization: Bearer ${coach.token}`,
          'Content-Type: application/json',
          'Transfer-Encoding: chunked',
          '',
          part.length.toString(16),
          part,
        ].join('\r\n'),
      );
    });
    expect(received).toMatch(/^HTTP\/1\.1 413 /);
    expect(received).toContain('request-too-large');
  });

  it('no lee cuerpos grandes donde no hacen falta', async () => {
    const { device } = await joinClient(coach, 'Ana Ficticia');
    const padding = 'x'.repeat(5000);
    for (const path of [CLIENT_API.logout, CLIENT_API.redeem, CLIENT_API.consent]) {
      expect((await device.post(path, { padding })).status).toBe(413);
    }
    expect((await device.me()).status).toBe(200);
  });

  it('avisa que está ocupado en vez de congelarse', async () => {
    const other = new Database(platform.databasePath);
    other.exec('BEGIN IMMEDIATE');
    const clientId = randomUUID();
    const startedAt = performance.now();
    const answer = await coach.publish(clientId, publication(1));
    expect(performance.now() - startedAt).toBeLessThan(2000);
    other.exec('ROLLBACK');
    other.close();
    expect([answer.status, codeOf(answer), answer.headers['retry-after']]).toEqual([
      503,
      'busy',
      '1',
    ]);
    expect((await coach.publish(clientId, publication(1))).status).toBe(200);
  });

  it('acepta un cuerpo válido justo en el máximo', async () => {
    const text = '{"through":0}';
    const answer = await coach.call(COACH_API.acknowledge, {
      method: 'POST',
      rawBody: text.padEnd(MAX_REQUEST_BYTES, ' '),
    });
    expect(answer.status).toBe(200);
  });

  it('un lote con un registro inválido no guarda nada', async () => {
    const { device } = await joinClient(coach, 'Ana Ficticia');
    expect((await device.send(planRequest(), planRequest({ planId: -1 }))).status).toBe(400);
    expect((await device.send(...Array.from({ length: 51 }, () => planRequest()))).status).toBe(
      400,
    );
    expect((await device.me()).json).toMatchObject({ events: [] });
  });

  it.each(['no-es-uuid', '%2e%2e', SOME_ID.toUpperCase(), `${SOME_ID}%00`, "1'%20OR%201=1"])(
    'rechaza el identificador de cliente %s',
    async (clientId) => {
      const answer = await coach.publish(clientId, publication(1));
      expect([answer.status, codeOf(answer)]).toEqual([400, 'id-invalid']);
    },
  );

  it.each(['-1', '1.5', 'x', '1%20OR%201=1', '9'.repeat(20)])('rechaza after=%s', async (after) => {
    expect((await coach.call(`${COACH_API.events}?after=${after}`)).status).toBe(400);
  });

  it('responde 404 y 405 sin detalles internos', async () => {
    expect((await platform.call('/api/coach/otra')).status).toBe(404);
    const answer = await platform.call(CLIENT_API.redeem);
    expect([answer.status, answer.headers.allow]).toEqual([405, 'POST']);
  });
});

describe('límites de intentos', () => {
  it.each(['enroll', 'redeem'] as const)('frena %s y se recupera', async (kind) => {
    const limited = await startPlatform({ limits: { [kind]: { max: 2, windowMs: 60_000 } } });
    try {
      const attempt = () =>
        kind === 'enroll'
          ? limited.call(COACH_API.enroll, { method: 'POST', body: { enrollmentKey: 'mala' } })
          : new TestDevice(limited).redeem(newCode());
      const statuses = [(await attempt()).status, (await attempt()).status];
      expect(statuses).not.toContain(429);
      const blocked = await attempt();
      expect([blocked.status, blocked.headers['retry-after']]).toEqual([429, '60']);
      expect((await limited.call('/salud')).status).toBe(200);
      limited.advance(60_000);
      expect((await attempt()).status).not.toBe(429);
    } finally {
      await limited.stop();
    }
  });

  it('aplica un límite general', async () => {
    const limited = await startPlatform({ limits: { general: { max: 3, windowMs: 60_000 } } });
    try {
      const answers = await Promise.all([1, 2, 3, 4].map(() => limited.call(CLIENT_API.me)));
      expect(answers.filter(({ status }) => status === 429)).toHaveLength(1);
    } finally {
      await limited.stop();
    }
  });

  it('limita las conexiones abiertas de una dirección', async () => {
    const limited = await startPlatform({ limits: { connectionsPerAddress: 2 } });
    const sockets: Socket[] = [];
    try {
      for (let index = 0; index < 2; index += 1) {
        const socket = connect(limited.port, '127.0.0.1');
        sockets.push(socket);
        await once(socket, 'connect');
      }
      await expect(limited.call('/salud')).rejects.toThrow();
      for (const socket of sockets) {
        socket.destroy();
        await once(socket, 'close');
      }
      await vi.waitFor(async () => expect((await limited.call('/salud')).status).toBe(200));
    } finally {
      for (const socket of sockets) socket.destroy();
      await limited.stop();
    }
  });

  it('agrupa las direcciones de una misma red IPv6', () => {
    expect(addressKey('::ffff:192.168.1.5')).toBe('192.168.1.5');
    expect(addressKey('2001:db8:1:2:3:4:5:6')).toBe(addressKey('2001:db8:1:2::9'));
    expect(addressKey('2001:db8:1:3::9')).not.toBe(addressKey('2001:db8:1:2::9'));
    expect(addressKey('::1')).toBe('0:0:0:0');
  });
});

describe('privacidad y cabeceras', () => {
  it('registra la plantilla de la ruta, sin datos personales', async () => {
    const { clientId, device, code } = await joinClient(coach, 'Ana Ficticia');
    await device.call(`${CLIENT_API.me}?nombre=Ana`);
    const text = JSON.stringify(platform.logs);
    expect(platform.logs).toContainEqual({
      method: 'PUT',
      route: '/api/coach/clients/:cliente/snapshot',
      status: 200,
      durationMs: expect.any(Number),
    });
    for (const secret of [clientId, 'Ana', code, coach.token, device.cookie]) {
      expect(text).not.toContain(secret);
    }
  });

  it('pone las cabeceras de seguridad también en los errores', async () => {
    for (const path of [CLIENT_API.me, '/salud', '/no-existe']) {
      const { headers } = await platform.call(path);
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(headers['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cache-control']).toBe('no-store');
    }
  });

  it('detrás de HTTPS usa la dirección pública configurada', async () => {
    const publicOrigin = 'https://clientes.ejemplo.test';
    const published = await startPlatform({ publicOrigin });
    try {
      const code = newCode();
      await (await enrollCoach(published)).invite(randomUUID(), code);
      const enter = (origin: string) =>
        published.call(CLIENT_API.redeem, {
          method: 'POST',
          body: { code },
          headers: { Origin: origin },
        });
      for (const origin of [published.origin, 'http://clientes.ejemplo.test']) {
        expect(codeOf(await enter(origin))).toBe('origin-rejected');
      }
      const answer = await enter(publicOrigin);
      expect(answer.status).toBe(200);
      expect(answer.headers['set-cookie']?.[0]).toMatch(/; Secure$/);
    } finally {
      await published.stop();
    }
  });

  it('marca la cookie como Secure fuera de esta computadora', async () => {
    const enter = async (target: TestPlatform, host: string) => {
      const code = newCode();
      await (await enrollCoach(target)).invite(randomUUID(), code);
      const answer = await target.call(CLIENT_API.redeem, {
        method: 'POST',
        body: { code },
        headers: { Host: host, Origin: `http://${host}` },
      });
      return answer.headers['set-cookie']?.[0];
    };
    expect(await enter(platform, '192.168.1.5:4310')).toMatch(/; Secure$/);
    expect(await enter(platform, 'localhost:4310')).not.toContain('Secure');
    const plain = await startPlatform({ allowsPlainHttp: true });
    try {
      expect(await enter(plain, '192.168.1.5:4310')).not.toContain('Secure');
    } finally {
      await plain.stop();
    }
  });
});
