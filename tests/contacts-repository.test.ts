import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localToday } from '../src/main/clock';
import { insertContact, listContacts } from '../src/main/contacts/repository';
import { type AppDatabase, openDatabase } from '../src/main/db/open';

const details = (name: string) => ({ name, phone: null, origin: null });

let folder: string;
let opened: AppDatabase[];

const open = (): AppDatabase => {
  const db = openDatabase(join(folder, 'datos.db'));
  opened.push(db);
  return db;
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-contacts-'));
  opened = [];
});

afterEach(() => {
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('insertContact', () => {
  it('guarda el contacto como lead y lo devuelve con su id', () => {
    const contact = insertContact(open(), details('Ana Pérez'), '2027-01-15');
    expect(contact).toEqual({
      id: 1,
      name: 'Ana Pérez',
      stage: 'lead',
      created_on: '2027-01-15',
      phone: null,
      origin: null,
    });
  });

  it('trata el nombre como dato y no como SQL', () => {
    const db = open();
    const hostileName = "x'); DROP TABLE contacts; --";
    insertContact(db, details(hostileName), '2027-01-15');
    expect(listContacts(db).map((contact) => contact.name)).toEqual([hostileName]);
  });
});

describe('listContacts', () => {
  it('devuelve una lista vacía con la base vacía', () => {
    expect(listContacts(open())).toEqual([]);
  });

  it('ordena por nombre sin distinguir mayúsculas ni tildes y desempata por id', () => {
    const db = open();
    for (const name of ['zoe', 'Álvaro', 'beto', 'alvaro', 'Ana']) {
      insertContact(db, details(name), '2027-01-15');
    }
    expect(listContacts(db).map((contact) => contact.name)).toEqual([
      'Álvaro',
      'alvaro',
      'Ana',
      'beto',
      'zoe',
    ]);
  });

  it('conserva los contactos al cerrar y reabrir la base', () => {
    insertContact(open(), details('Ana Pérez'), '2027-01-15');
    opened[0]?.close();
    expect(listContacts(open()).map((contact) => contact.name)).toEqual(['Ana Pérez']);
  });
});

describe('localToday', () => {
  it('usa la fecha local y no la UTC', () => {
    expect(localToday(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05');
    expect(localToday(new Date(2027, 11, 31, 0, 5))).toBe('2027-12-31');
  });
});
