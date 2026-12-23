import { afterEach, beforeEach, expect, it } from 'vitest';
import { CopyInterruptedError, createClientStore } from '../src/server/client-store';
import { openServerDatabase } from '../src/server/database';
import {
  enrollCoach,
  joinClient,
  planRequest,
  startPlatform,
  type TestPlatform,
} from './support/platform-server';

let platform: TestPlatform;

beforeEach(async () => {
  platform = await startPlatform();
});

afterEach(() => platform.stop());

const EXPORTED_AT = '2026-12-23T12:00:00.000Z';

it('retirar el acceso corta la copia que se está descargando, sin entregarla como completa', async () => {
  const coach = await enrollCoach(platform);
  const { clientId, device } = await joinClient(coach, 'Ana Ficticia');
  await device.send(planRequest());
  const db = openServerDatabase(platform.databasePath);
  try {
    const internalId = db
      .prepare<[string], number>('SELECT id FROM clients WHERE uid = ?')
      .pluck()
      .get(clientId) as number;
    const copy = createClientStore(db).exportText(internalId, EXPORTED_AT)[Symbol.asyncIterator]();
    expect((await copy.next()).value).toContain('"events":[');
    expect((await coach.revoke(clientId)).status).toBe(200);
    await expect(copy.next()).rejects.toBeInstanceOf(CopyInterruptedError);
  } finally {
    db.close();
  }
});
