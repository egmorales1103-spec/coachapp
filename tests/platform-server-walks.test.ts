import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { addClients, ENABLED, ManualTimers, NOW, unwrap } from './support/platform-fixtures';
import {
  ENROLLMENT_KEY,
  startPlatform,
  TestDevice,
  type TestPlatform,
} from './support/platform-server';
import { UnreliableNetwork } from './support/unreliable-network';

const SEEDS = Array.from({ length: 24 }, (_, index) => index + 1);
const STEPS_PER_WALK = 30;
const LOSABLE = [/^PUT .*snapshot$/, /^PUT .*invitation$/, /^DELETE /, /^POST .*enroll$/];

type Channel = (typeof PLATFORM_IPC)[keyof typeof PLATFORM_IPC];

interface OpenPlace {
  key: string;
  uid: string;
}

const seen = { claims: 0, unconfirmed: 0, joined: 0, restored: 0, unrecognized: 0 };

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

class Walk {
  readonly history: string[] = [];
  readonly #random: () => number;
  readonly #network = new UnreliableNetwork();
  readonly #folder = mkdtempSync(join(tmpdir(), 'coachdesk-camino-'));
  readonly #contacts: readonly number[];
  readonly #owners = new Map<string, number>();
  #db: AppDatabase;
  #platform: Platform | null = null;
  #target: TestPlatform;
  #known = new Set<string>();
  #present = new Set<string>();
  #backup: ReadonlySet<string> | null = null;

  constructor(
    seed: number,
    private readonly servers: readonly TestPlatform[],
  ) {
    this.#random = randomFrom(seed);
    configureErrorLog({ folder: this.#folder, version: '0.0.0' });
    this.#db = openDatabase(join(this.#folder, 'datos.db'));
    const { ana, beto } = addClients(this.#db);
    this.#contacts = [ana, beto];
    this.#target = this.#pick(servers);
  }

  #pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.#random() * items.length)] as T;
  }

  async #call<T>(channel: Channel, input?: unknown): Promise<Result<T>> {
    const answer = this.#platform?.channels.get(channel);
    if (!answer) throw new Error(`falta ${channel}`);
    return (await answer(input)) as Result<T>;
  }

  async connect(server: TestPlatform): Promise<void> {
    this.#platform?.stop();
    this.#target = server;
    const env = {
      ...ENABLED.env,
      COACHDESK_SERVIDOR_URL: server.origin,
      COACHDESK_CLAVE_INSCRIPCION: ENROLLMENT_KEY,
    };
    this.#platform = createPlatform({
      db: this.#db,
      signal: { ...ENABLED, env },
      fetch: this.#network.fetch,
      timers: new ManualTimers(),
      now: () => new Date(NOW),
    });
    const status = unwrap(await this.#call<PlatformStatus>(PLATFORM_IPC.platformSync));
    if (status.blockedServerChange) {
      await this.#call(PLATFORM_IPC.platformChangeServer, { abandonsPendingRemovals: true });
    }
  }

  async #inviteAndJoin(contactId: number): Promise<void> {
    await this.#call(PLATFORM_IPC.platformPublish, { contactId });
    const invited = await this.#call<Invitation>(PLATFORM_IPC.platformInvite, { contactId });
    if (!invited.ok) return;
    const device = new TestDevice(this.#target);
    if ((await device.redeem(invited.value.code)).status !== 200) return;
    await device.consent();
    seen.joined += 1;
  }

  #forgetCredentials(server: TestPlatform): void {
    const hashes = this.#db
      .prepare<[], string>('SELECT server_token FROM server_connections')
      .pluck()
      .all()
      .map((token) => createHash('sha256').update(token).digest('hex'));
    const database = new Database(server.databasePath);
    const forget = database.prepare(
      'UPDATE workspaces SET token_hash = lower(hex(randomblob(32))) WHERE token_hash = ?',
    );
    for (const hash of hashes) forget.run(hash);
    database.close();
  }

  async #restore(known: ReadonlySet<string>): Promise<void> {
    this.#platform?.stop();
    this.#db.close();
    const name = `restaurada-${this.history.length}.db`;
    copyFileSync(join(this.#folder, 'respaldo.db'), join(this.#folder, name));
    this.#db = openDatabase(join(this.#folder, name));
    this.#known = new Set(known);
    seen.restored += 1;
    await this.connect(this.#target);
  }

  #saveBackup(): void {
    const path = join(this.#folder, 'respaldo.db');
    rmSync(path, { force: true });
    this.#db.prepare('VACUUM INTO ?').run(path);
    this.#backup = new Set(this.#known);
  }

  async step(): Promise<void> {
    const server = this.#pick(this.servers);
    const contactId = this.#pick(this.#contacts);
    const backup = this.#backup;
    const steps: [string, () => unknown][] = [
      ['conectar', () => this.connect(server)],
      ['conectar', () => this.connect(server)],
      ['caer', () => this.#network.down.add(server.origin)],
      ['volver', () => this.#network.down.delete(server.origin)],
      ['volver', () => this.#network.down.delete(server.origin)],
      ['revocar', () => this.#call(PLATFORM_IPC.platformRevoke, { contactId })],
      ['revocar', () => this.#call(PLATFORM_IPC.platformRevoke, { contactId })],
      ['invitar', () => this.#inviteAndJoin(contactId)],
      ['invitar', () => this.#inviteAndJoin(contactId)],
      ['invitar', () => this.#inviteAndJoin(contactId)],
      ['publicar', () => this.#call(PLATFORM_IPC.platformPublish, { contactId })],
      ['sincronizar', () => this.#call(PLATFORM_IPC.platformSync)],
      ['sincronizar', () => this.#call(PLATFORM_IPC.platformSync)],
      ['perder respuesta', () => this.#network.loseNextAnswer(this.#pick(LOSABLE))],
      ['respaldar', () => this.#saveBackup()],
      ['restaurar', () => backup && this.#restore(backup)],
      ['olvidar credencial', () => this.#forgetCredentials(server)],
      ['dejar de avisar', () => this.#dismiss(contactId)],
    ];
    const [name, run] = this.#pick(steps);
    this.history.push(`${name} (servidor ${this.servers.indexOf(server)}, contacto ${contactId})`);
    await run();
  }

  async #dismiss(contactId: number): Promise<void> {
    const status = unwrap(await this.#call<PlatformStatus>(PLATFORM_IPC.platformStatus));
    const removal = status.unconfirmedRemovals.find((item) => item.contactId === contactId);
    if (removal) await this.#call(PLATFORM_IPC.platformDismissRemoval, { uid: removal.uid });
  }

  #scanServers(): OpenPlace[] {
    return this.servers.flatMap((server, index) => {
      const database = new Database(server.databasePath, { readonly: true });
      const rows = database
        .prepare<[], { workspace: number; uid: string }>(
          `SELECT workspace_id AS workspace, uid FROM clients c WHERE removed_at IS NULL AND (
             snapshot IS NOT NULL
             OR EXISTS (SELECT 1 FROM sessions s WHERE s.client_id = c.id)
             OR EXISTS (SELECT 1 FROM invitations i WHERE i.client_id = c.id
               AND i.cancelled_at IS NULL))`,
        )
        .all();
      database.close();
      return rows.map(({ workspace, uid }) => ({ key: `${index}/${workspace}/${uid}`, uid }));
    });
  }

  async check(): Promise<void> {
    for (const contactId of this.#contacts) {
      const uid = this.#db
        .prepare<[number], string>('SELECT uid FROM client_access WHERE contact_id = ?')
        .pluck()
        .get(contactId);
      if (uid) this.#owners.set(uid, contactId);
    }
    const places = this.#scanServers();
    for (const { key } of places) if (!this.#present.has(key)) this.#known.add(key);
    this.#present = new Set(places.map(({ key }) => key));

    const status = unwrap(await this.#call<PlatformStatus>(PLATFORM_IPC.platformStatus));
    seen.unconfirmed += status.unconfirmedRemovals.length;
    seen.unrecognized += status.unconfirmedRemovals.filter((item) => !item.canBeSent).length;
    for (const contactId of this.#contacts) {
      const space = unwrap(
        await this.#call<ClientSpaceStatus>(PLATFORM_IPC.platformClient, { contactId }),
      );
      const saysOut =
        space.access === 'revoked' &&
        !space.hasPendingRevocation &&
        space.unconfirmedRemovalAt === null;
      if (!saysOut) continue;
      seen.claims += 1;
      const stillOpen = places.filter(
        ({ key, uid }) => this.#known.has(key) && this.#owners.get(uid) === contactId,
      );
      expect(stillOpen, this.history.join('\n')).toEqual([]);
    }
  }

  async visitEveryServer(): Promise<PlatformStatus> {
    this.#network.down.clear();
    this.#network.restoreAnswers();
    for (const server of this.servers) await this.connect(server);
    return unwrap(await this.#call<PlatformStatus>(PLATFORM_IPC.platformStatus));
  }

  close(): void {
    this.#platform?.stop();
    this.#db.close();
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

describe('caminos al azar entre servidores reales', () => {
  let servers: TestPlatform[];

  beforeAll(async () => {
    servers = await Promise.all([startPlatform(), startPlatform(), startPlatform()]);
    for (const server of servers) server.advance(6 * 3_600_000);
  });

  afterAll(async () => {
    await Promise.all(servers.map((server) => server.stop()));
  });

  it.each(SEEDS)(
    'semilla %i: nunca dice «ya no puede entrar» si un servidor conocido lo acepta',
    async (seed) => {
      const walk = new Walk(seed, servers);
      try {
        await walk.connect(servers[0] as TestPlatform);
        for (let step = 0; step < STEPS_PER_WALK; step += 1) {
          await walk.step();
          await walk.check();
        }
        const { unconfirmedRemovals } = await walk.visitEveryServer();
        await walk.check();
        expect(
          unconfirmedRemovals.filter(({ canBeSent }) => canBeSent),
          walk.history.join('\n'),
        ).toEqual([]);
      } finally {
        walk.close();
      }
    },
    60_000,
  );

  it('los caminos pasaron por los casos que importan', () => {
    for (const [name, times] of Object.entries(seen)) expect(times, name).toBeGreaterThan(10);
  });
});
