import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseDatabaseKey } from '../src/main/db/database-key';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { configureErrorLog } from '../src/main/error-log/error-log';
import { createPlatform, type Platform } from '../src/main/platform/service';
import {
  type ClientSpaceStatus,
  type Invitation,
  PLATFORM_IPC,
  type PlatformStatus,
} from '../src/shared/platform/coach-ipc';
import type { Result } from '../src/shared/result';
import {
  addClients,
  type Clients,
  clientUid,
  ENABLED,
  enabledContext,
  giveRoutine,
  ManualTimers,
  NOW,
  unwrap,
} from './support/platform-fixtures';
import {
  deletionRequest,
  ENROLLMENT_KEY,
  planRequest,
  startPlatform,
  TestDevice,
  type TestPlatform,
} from './support/platform-server';
import { UnreliableNetwork } from './support/unreliable-network';

const KEY = parseDatabaseKey(new Uint8Array(32).fill(7));

let folder: string;
let db: AppDatabase;
let clients: Clients;
let platform: Platform;
let first: TestPlatform;
let second: TestPlatform;
let network: UnreliableNetwork;

const open = (name: string): void => {
  db = openDatabase(join(folder, name), undefined, { isDevelopment: true, key: KEY });
};

function connectTo(server: TestPlatform): void {
  platform?.stop();
  const env = {
    ...ENABLED.env,
    COACHDESK_SERVIDOR_URL: server.origin,
    COACHDESK_CLAVE_INSCRIPCION: ENROLLMENT_KEY,
  };
  platform = createPlatform({
    db,
    signal: { ...ENABLED, env },
    fetch: network.fetch,
    timers: new ManualTimers(),
    now: () => new Date(NOW),
  });
}

async function call<T>(
  channel: (typeof PLATFORM_IPC)[keyof typeof PLATFORM_IPC],
  input?: unknown,
): Promise<T> {
  const answer = platform.channels.get(channel);
  if (!answer) throw new Error(`falta ${channel}`);
  return unwrap((await answer(input)) as Result<T>);
}

const sync = () => call<PlatformStatus>(PLATFORM_IPC.platformSync);
const confirmChange = () =>
  call<PlatformStatus>(PLATFORM_IPC.platformChangeServer, { abandonsPendingRemovals: true });
const spaceOf = (contactId: number) =>
  call<ClientSpaceStatus>(PLATFORM_IPC.platformClient, { contactId });
const revoke = (contactId: number) =>
  call<ClientSpaceStatus>(PLATFORM_IPC.platformRevoke, { contactId });

async function joinOn(server: TestPlatform, contactId: number): Promise<TestDevice> {
  giveRoutine(enabledContext(db), contactId);
  const { code } = await call<Invitation>(PLATFORM_IPC.platformInvite, { contactId });
  await call(PLATFORM_IPC.platformPublish, { contactId });
  const device = new TestDevice(server);
  expect((await device.redeem(code)).status).toBe(200);
  await device.consent();
  await sync();
  return device;
}

const removalsOn = (server: TestPlatform) =>
  server.logs.filter(({ method, status }) => method === 'DELETE' && status === 200).length;

const backUp = (): void => {
  db.pragma('wal_checkpoint(TRUNCATE)');
  copyFileSync(join(folder, 'datos.db'), join(folder, 'respaldo.db'));
};

function restore(server: TestPlatform): void {
  platform.stop();
  db.close();
  open('respaldo.db');
  connectTo(server);
}

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-cambio-'));
  network = new UnreliableNetwork();
  configureErrorLog({ folder, version: '0.0.0' });
  open('datos.db');
  clients = addClients(db);
  [first, second] = await Promise.all([startPlatform(), startPlatform()]);
  for (const server of [first, second]) server.advance(6 * 3_600_000);
  connectTo(first);
});

afterEach(async () => {
  platform.stop();
  db.close();
  await Promise.all([first.stop(), second.stop()]);
  rmSync(folder, { recursive: true, force: true });
});

describe('cambio de servidor con un retiro sin enviar', () => {
  let device: TestDevice;

  beforeEach(async () => {
    device = await joinOn(first, clients.ana);
    expect((await device.send(deletionRequest())).status).toBe(200);
    await sync();
    await revoke(clients.ana);
    connectTo(second);
    expect((await sync()).blockedServerChange).toMatchObject({ pendingRemovals: 1 });
  });

  const expectUnconfirmed = async () => {
    const status = await call<PlatformStatus>(PLATFORM_IPC.platformStatus);
    expect(status).toMatchObject({
      pendingUploads: 0,
      unconfirmedRemovals: [
        {
          contactId: clients.ana,
          contactName: 'Ana Ficticia',
          revokedAt: NOW,
          serverUrl: first.origin,
        },
      ],
      deletionRequests: [
        { contactId: clients.ana, isBeingRemoved: false, unconfirmedRemovalAt: NOW },
      ],
    });
    expect(await spaceOf(clients.ana)).toMatchObject({
      access: 'revoked',
      hasPendingRevocation: false,
      unconfirmedRemovalAt: NOW,
      asksDeletion: true,
    });
    expect(removalsOn(second)).toBe(0);
    expect((await device.me()).status).toBe(200);
  };

  const expectConfirmed = async () => {
    const status = await sync();
    expect(status).toMatchObject({
      outcome: 'synced',
      unconfirmedRemovals: [],
      deletionRequests: [],
    });
    expect(await spaceOf(clients.ana)).toMatchObject({
      access: 'revoked',
      unconfirmedRemovalAt: null,
      asksDeletion: false,
    });
    expect(removalsOn(first)).toBe(1);
    expect((await device.me()).status).toBe(401);
  };

  it('no se manda al nuevo ni se da por hecho, y sale al volver al anterior', async () => {
    expect((await confirmChange()).outcome).toBe('synced');
    await expectUnconfirmed();
    await sync();
    await expectUnconfirmed();
    expect((await device.send(planRequest())).status).toBe(200);
    connectTo(first);
    await expectConfirmed();
    expect((await spaceOf(clients.ana)).planRequests).toHaveLength(1);
    await sync();
    expect(removalsOn(first)).toBe(1);
  });

  it('un respaldo hecho después del cambio conserva el retiro y la conexión anterior', async () => {
    await confirmChange();
    backUp();
    restore(second);
    await sync();
    await expectUnconfirmed();
    restore(first);
    await expectConfirmed();
  });

  it('un respaldo hecho antes del cambio vuelve a preguntar y no pierde el retiro', async () => {
    backUp();
    await confirmChange();
    restore(second);
    expect((await sync()).blockedServerChange).toMatchObject({
      previousUrl: first.origin,
      pendingRemovals: 1,
    });
    await confirmChange();
    await expectUnconfirmed();
    connectTo(first);
    await expectConfirmed();
  });

  it('invitar de nuevo en el nuevo no borra el retiro pendiente del anterior', async () => {
    await confirmChange();
    const current = await joinOn(second, clients.ana);
    expect(await spaceOf(clients.ana)).toMatchObject({
      access: 'active',
      unconfirmedRemovalAt: NOW,
      asksDeletion: true,
    });
    connectTo(first);
    expect((await sync()).blockedServerChange).toMatchObject({ currentAccesses: 1 });
    expect((await confirmChange()).unconfirmedRemovals).toEqual([]);
    expect((await device.me()).status).toBe(401);
    expect((await current.me()).status).toBe(200);
  });
});

describe('acceso vigente que quedó en el servidor anterior', () => {
  it('al revocarlo en el nuevo, el anterior queda sin confirmar hasta volver', async () => {
    const device = await joinOn(first, clients.ana);
    const uid = clientUid(db, clients.ana);
    connectTo(second);
    await sync();
    await confirmChange();
    await revoke(clients.ana);
    const status = await sync();
    expect(removalsOn(second)).toBe(1);
    expect(status.unconfirmedRemovals).toMatchObject([{ uid, serverUrl: first.origin }]);
    expect((await device.me()).status).toBe(200);
    connectTo(first);
    expect((await sync()).unconfirmedRemovals).toEqual([]);
    expect((await device.me()).status).toBe(401);
  });

  it('volver sin revocar no le corta el acceso a nadie', async () => {
    const device = await joinOn(first, clients.ana);
    connectTo(second);
    await sync();
    await confirmChange();
    connectTo(first);
    await sync();
    await confirmChange();
    expect(await spaceOf(clients.ana)).toMatchObject({ access: 'active' });
    expect((await device.me()).status).toBe(200);
  });
});

describe('servidores que no responden', () => {
  const expectStillOpenOn = async (device: TestDevice, server: TestPlatform) => {
    const space = await spaceOf(clients.ana);
    expect(space).toMatchObject({ access: 'revoked', unconfirmedRemovalAt: NOW });
    expect((await sync()).unconfirmedRemovals).toMatchObject([
      { contactId: clients.ana, serverUrl: server.origin },
    ]);
    expect((await device.me()).status).toBe(200);
  };

  it('volver a uno caído y regresar no olvida quién quedó adentro', async () => {
    const device = await joinOn(first, clients.ana);
    connectTo(second);
    await sync();
    await confirmChange();
    network.down.add(first.origin);
    connectTo(first);
    await sync();
    expect((await confirmChange()).outcome).toBe('offline');
    connectTo(second);
    await sync();
    await revoke(clients.ana);
    await sync();
    await expectStillOpenOn(device, first);
    network.down.clear();
    connectTo(first);
    expect((await sync()).unconfirmedRemovals).toEqual([]);
    expect((await device.me()).status).toBe(401);
  });

  it('de uno caído a un tercero, sin haber podido volver, tampoco', async () => {
    const third = await startPlatform();
    try {
      third.advance(6 * 3_600_000);
      const device = await joinOn(first, clients.ana);
      connectTo(second);
      await sync();
      await confirmChange();
      network.down.add(first.origin);
      connectTo(first);
      await sync();
      await confirmChange();
      connectTo(third);
      await sync();
      expect((await confirmChange()).outcome).toBe('synced');
      await revoke(clients.ana);
      await sync();
      const { unconfirmedRemovals } = await sync();
      expect(unconfirmedRemovals.map(({ serverUrl }) => serverUrl).sort()).toEqual(
        [first.origin, second.origin].sort(),
      );
      expect((await device.me()).status).toBe(200);
      network.down.clear();
      for (const server of [first, second]) {
        connectTo(server);
        await sync();
      }
      expect((await sync()).unconfirmedRemovals).toEqual([]);
      expect((await device.me()).status).toBe(401);
    } finally {
      platform.stop();
      await third.stop();
    }
  });

  it.each([
    ['publicar', /^PUT .*snapshot$/],
    ['invitar', /^PUT .*invitation$/],
  ])('si se pierde la respuesta al %s, cuenta como posible acceso', async (_name, lost) => {
    giveRoutine(enabledContext(db), clients.ana);
    const isInviting = lost.source.includes('invitation');
    if (!isInviting) await call(PLATFORM_IPC.platformInvite, { contactId: clients.ana });
    network.loseNextAnswer(lost);
    let code = '';
    if (isInviting) {
      const invitation = await call<Invitation>(PLATFORM_IPC.platformInvite, {
        contactId: clients.ana,
      });
      expect(invitation.isUploaded).toBe(false);
      code = invitation.code;
    } else {
      await call(PLATFORM_IPC.platformPublish, { contactId: clients.ana });
      expect((await sync()).outcome).toBe('offline');
    }
    connectTo(second);
    expect((await sync()).blockedServerChange).toMatchObject({ currentAccesses: 1 });
    await confirmChange();
    await revoke(clients.ana);
    expect((await sync()).unconfirmedRemovals).toMatchObject([{ serverUrl: first.origin }]);
    if (isInviting) expect((await new TestDevice(first).redeem(code)).status).toBe(200);
  });
});

describe('credencial que el servidor dejó de reconocer', () => {
  const forgetCredentials = (server: TestPlatform) => {
    const database = new Database(server.databasePath);
    database.prepare('UPDATE workspaces SET token_hash = lower(hex(randomblob(32)))').run();
    database.close();
  };

  it('inscribirse otra vez no da por retirado lo de la anterior', async () => {
    const device = await joinOn(first, clients.ana);
    await revoke(clients.ana);
    forgetCredentials(first);
    const { unconfirmedRemovals, outcome } = await sync();
    expect(outcome).toBe('synced');
    expect(unconfirmedRemovals).toMatchObject([{ serverUrl: first.origin, canBeSent: false }]);
    expect(await spaceOf(clients.ana)).toMatchObject({ unconfirmedRemovalAt: NOW });
    expect((await device.me()).status).toBe(200);
  });

  it('tampoco al volver a una conexión anterior', async () => {
    const device = await joinOn(first, clients.ana);
    connectTo(second);
    await sync();
    await confirmChange();
    await revoke(clients.ana);
    await sync();
    forgetCredentials(first);
    connectTo(first);
    expect((await sync()).unconfirmedRemovals).toMatchObject([
      { serverUrl: first.origin, canBeSent: false },
    ]);
    expect((await device.me()).status).toBe(200);
  });
});

describe('dejar de avisar', () => {
  it('saca los avisos, guarda la fecha y no da el retiro por hecho', async () => {
    const device = await joinOn(first, clients.ana);
    const uid = clientUid(db, clients.ana);
    const early = { ...deletionRequest(), requestedAt: '2026-12-23T17:00:00.000Z' };
    expect((await device.send(early)).status).toBe(200);
    await sync();
    await revoke(clients.ana);
    connectTo(second);
    await sync();
    const before = await confirmChange();
    expect(before.unconfirmedRemovals).toHaveLength(1);
    expect(before.deletionRequests).toHaveLength(1);
    const after = await call<PlatformStatus>(PLATFORM_IPC.platformDismissRemoval, { uid });
    expect(after).toMatchObject({ unconfirmedRemovals: [], deletionRequests: [] });
    expect(await spaceOf(clients.ana)).toMatchObject({
      access: 'revoked',
      unconfirmedRemovalAt: NOW,
      unconfirmedRemovalDismissedAt: NOW,
      asksDeletion: true,
    });
    await expect(call(PLATFORM_IPC.platformDismissRemoval, { uid })).rejects.toThrow(
      'removal-not-found',
    );
    expect((await device.me()).status).toBe(200);

    const renewed = await joinOn(second, clients.ana);
    const again = { ...deletionRequest(), requestedAt: '2026-12-23T18:30:00.000Z' };
    expect((await renewed.send(again)).status).toBe(200);
    expect((await sync()).deletionRequests).toMatchObject([{ requestedAt: again.requestedAt }]);

    connectTo(first);
    await sync();
    await confirmChange();
    expect((await device.me()).status).toBe(401);
    expect(await spaceOf(clients.ana)).toMatchObject({
      unconfirmedRemovalAt: null,
      deletionRequestedAt: again.requestedAt,
    });
  });
});
