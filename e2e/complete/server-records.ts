import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATABASE_NAME = 'plataforma.db';
const COACH_WORKSPACE = '(SELECT MIN(id) FROM workspaces)';

export class ServerRecords {
  constructor(private readonly folder: string) {}

  #count(sql: string, ...values: string[]): number {
    return Number(this.#read(sql, ...values)?.total);
  }

  #read(sql: string, ...values: string[]): Record<string, unknown> | undefined {
    return this.#all(sql, ...values)[0];
  }

  #all(sql: string, ...values: string[]): Record<string, unknown>[] {
    const database = new DatabaseSync(join(this.folder, DATABASE_NAME), { readOnly: true });
    try {
      return database.prepare(sql).all(...values);
    } finally {
      database.close();
    }
  }

  uidOf(name: string): string {
    const row = this.#read(
      `SELECT uid FROM clients WHERE published_name = ? AND workspace_id = ${COACH_WORKSPACE}`,
      name,
    );
    if (!row) throw new Error('Falta la persona en el servidor');
    return String(row.uid);
  }

  timesSaved(eventId: string): number {
    return this.#count('SELECT COUNT(*) AS total FROM events WHERE uid = ?', eventId);
  }

  countsOf(clientUid: string): Record<'clients' | 'sessions' | 'invitations' | 'events', number> {
    const ofClient = (table: string) =>
      `SELECT COUNT(*) AS total FROM ${table} WHERE client_id IN (SELECT id FROM clients WHERE uid = ? AND workspace_id = ${COACH_WORKSPACE})`;
    return {
      clients: this.#count(
        `SELECT COUNT(*) AS total FROM clients WHERE uid = ? AND workspace_id = ${COACH_WORKSPACE}`,
        clientUid,
      ),
      sessions: this.#count(ofClient('sessions'), clientUid),
      invitations: this.#count(ofClient('invitations'), clientUid),
      events: this.#count(ofClient('events'), clientUid),
    };
  }

  everythingOf(clientUid: string): object {
    const client = `(SELECT id FROM clients WHERE uid = ? AND workspace_id = ${COACH_WORKSPACE})`;
    return {
      client: this.#all(`SELECT * FROM clients WHERE id = ${client}`, clientUid),
      sessions: this.#all(
        `SELECT id, token_hash FROM sessions WHERE client_id = ${client} ORDER BY id`,
        clientUid,
      ),
      invitations: this.#all(
        `SELECT * FROM invitations WHERE client_id = ${client} ORDER BY id`,
        clientUid,
      ),
      events: this.#all(
        `SELECT * FROM events WHERE client_id = ${client} ORDER BY sequence`,
        clientUid,
      ),
      isRevoked: this.isRevoked(clientUid),
    };
  }

  totalEvents(): number {
    return this.#count('SELECT COUNT(*) AS total FROM events');
  }

  isRevoked(clientUid: string): boolean {
    return (
      this.#count(
        `SELECT COUNT(*) AS total FROM revoked_clients WHERE uid = ? AND workspace_id = ${COACH_WORKSPACE}`,
        clientUid,
      ) === 1
    );
  }

  filesContaining(text: string): string[] {
    return readdirSync(this.folder).filter(
      (name) =>
        name.startsWith(DATABASE_NAME) && readFileSync(join(this.folder, name)).includes(text),
    );
  }
}
