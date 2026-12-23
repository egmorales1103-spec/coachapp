import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deletionRequest,
  enrollCoach,
  joinClient,
  planRequest,
  publication,
  startPlatform,
  type TestCoach,
  type TestPlatform,
} from './support/platform-server';

let platform: TestPlatform;
let coach: TestCoach;

beforeEach(async () => {
  platform = await startPlatform();
  coach = await enrollCoach(platform);
});

afterEach(() => platform.stop());

const isOnDisk = (text: string): boolean =>
  ['', '-wal'].some((suffix) => readFileSync(`${platform.databasePath}${suffix}`).includes(text));

describe('borrado físico', () => {
  it('no deja rastro en la base ni en el WAL', async () => {
    const { clientId, device } = await joinClient(coach, 'MARCA-NOMBRE');
    await device.send(planRequest({ planName: 'MARCA-REGISTRO' }));
    expect(isOnDisk('MARCA-NOMBRE')).toBe(true);
    await coach.revoke(clientId);
    expect(['MARCA-NOMBRE', 'MARCA-REGISTRO'].map(isOnDisk)).toEqual([false, false]);
  });

  it('repetir el retiro limpia lo que un lector dejó pendiente', async () => {
    const { clientId } = await joinClient(coach, 'MARCA-NOMBRE');
    const reader = new Database(platform.databasePath, { readonly: true });
    reader.exec('BEGIN');
    reader.prepare('SELECT COUNT(*) FROM clients').get();
    await coach.revoke(clientId);
    reader.exec('COMMIT');
    reader.close();
    expect((await coach.revoke(clientId)).status).toBe(200);
    expect(isOnDisk('MARCA-NOMBRE')).toBe(false);
  }, 20_000);
});

describe('limpieza pendiente', () => {
  const holdReader = () => {
    const reader = new Database(platform.databasePath, { readonly: true });
    reader.exec('BEGIN');
    reader.prepare('SELECT COUNT(*) FROM clients').get();
    return () => {
      reader.exec('COMMIT');
      reader.close();
    };
  };

  it('no frena la respuesta y se reintenta sola', async () => {
    const { clientId } = await joinClient(coach, 'MARCA-NOMBRE');
    const release = holdReader();
    const startedAt = performance.now();
    expect((await coach.revoke(clientId)).status).toBe(200);
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(isOnDisk('MARCA-NOMBRE')).toBe(true);
    release();
    await vi.waitFor(() => expect(isOnDisk('MARCA-NOMBRE')).toBe(false), 4000);
  });

  it('se retoma al arrancar', async () => {
    const { clientId } = await joinClient(coach, 'MARCA-NOMBRE');
    const release = holdReader();
    await coach.revoke(clientId);
    await platform.restart();
    expect(isOnDisk('MARCA-NOMBRE')).toBe(true);
    release();
    await vi.waitFor(() => expect(isOnDisk('MARCA-NOMBRE')).toBe(false), 4000);
  });
});

describe('solicitud de borrado', () => {
  it('se acepta aunque el espacio del cliente esté lleno', async () => {
    const { device } = await joinClient(coach, 'Ana Ficticia');
    const db = new Database(platform.databasePath);
    db.exec(`
      UPDATE workspaces SET last_sequence = 1;
      INSERT INTO events (workspace_id, sequence, client_id, uid, body, received_at)
      SELECT workspace_id, 1, id, '${randomUUID()}',
        json_object('relleno', printf('%.*c', 20000000, 'x')), created_at
      FROM clients;
    `);
    db.close();
    expect((await device.send(planRequest())).status).toBe(507);
    const request = {
      type: 'deletion-request',
      id: randomUUID(),
      requestedAt: '2026-12-23T12:00:00.000Z',
    };
    expect((await device.send(request)).status).toBe(200);

    const other = deletionRequest();
    const mixed = await device.send(planRequest(), other);
    expect(mixed.json).toEqual({ accepted: [other.id] });
    expect((await device.send(request)).json).toEqual({ accepted: [request.id] });

    const many = Array.from({ length: 30 }, deletionRequest);
    const bounded = (await device.send(...many)).json as { accepted: string[] };
    expect(bounded.accepted).toHaveLength(18);
    expect((await device.send(deletionRequest())).status).toBe(507);
  });
});

describe('publicación reemplazada', () => {
  it('dejar de compartir quita del disco lo compartido antes', async () => {
    const { clientId } = await joinClient(coach, 'Ana Ficticia');
    await coach.publish(clientId, publication(2, { coachName: 'MARCA-COMPARTIDA' }));
    await coach.publish(clientId, publication(3));
    expect(isOnDisk('MARCA-COMPARTIDA')).toBe(false);
  });
});
