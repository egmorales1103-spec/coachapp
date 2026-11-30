import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContactHandler, listContactsHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';

const TODAY = '2027-03-10';
const today = () => TODAY;

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const open = (): AppDatabase => {
  const db = openDatabase(databasePath);
  opened.push(db);
  return db;
};

const countContacts = (db: Database.Database) =>
  db.prepare('SELECT COUNT(*) FROM contacts').pluck().get();

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : result.errors?.[0]?.code;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-handlers-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('contacts:create', () => {
  it('crea a Ana Pérez como lead con la fecha de hoy', () => {
    const result = createContactHandler(open(), { name: 'Ana Pérez' }, today);
    expect(result).toEqual({
      ok: true,
      value: { id: 1, name: 'Ana Pérez', stage: 'lead', created_on: TODAY },
    });
  });

  it('quita los espacios de los bordes del nombre', () => {
    const result = createContactHandler(open(), { name: '  Ana  ' }, today);
    expect(result.ok && result.value.name).toBe('Ana');
  });

  it.each([
    ['vacío', { name: '' }],
    ['solo espacios', { name: '   ' }],
    ['null', { name: null }],
    ['número', { name: 5 }],
    ['objeto sin name', {}],
    ['entrada null', null],
    ['entrada número', 7],
    ['entrada texto', 'Ana'],
    ['entrada indefinida', undefined],
  ])('rechaza %s y no inserta nada', (_label, input) => {
    const db = open();
    const result = createContactHandler(db, input, today);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toMatch(/^name-/);
    expect(countContacts(db)).toBe(0);
  });

  it('ignora los campos extra: nace como lead con id nuevo', () => {
    const db = open();
    const result = createContactHandler(
      db,
      { name: 'Ana', stage: 'cliente', id: 99, created_on: '1999-01-01' },
      today,
    );
    expect(result).toEqual({
      ok: true,
      value: { id: 1, name: 'Ana', stage: 'lead', created_on: TODAY },
    });
    expect(countContacts(db)).toBe(1);
  });

  it('con la base de solo lectura devuelve un error sin ruta ni nombre y la tabla no cambia', () => {
    open().close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = createContactHandler(readOnly, { name: 'Secreta Gómez' }, today);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    const text = JSON.stringify(result);
    expect(text).toContain('No se pudo guardar el contacto');
    expect(text).not.toContain('Secreta');
    expect(text).not.toContain(folder);
    expect(countContacts(readOnly)).toBe(0);
  });

  it('si el reloj falla devuelve el error genérico y no inserta', () => {
    const db = open();
    const result = createContactHandler(db, { name: 'Ana' }, () => {
      throw new Error(`fallo en ${folder}`);
    });
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    expect(JSON.stringify(result)).not.toContain(folder);
    expect(countContacts(db)).toBe(0);
  });

  it('si leer el nombre lanza devuelve el error genérico sin filtrar el mensaje', () => {
    const consoleSpy = vi.spyOn(console, 'error');
    const db = open();
    const hostileInput = {
      get name(): string {
        throw new Error('boom Ana');
      },
    };
    const result = createContactHandler(db, hostileInput, today);
    expect(errorCodeOf(result)).toBe('contact-save-failed');
    const text = JSON.stringify(result);
    expect(text).not.toContain('boom');
    expect(text).not.toContain('Ana');
    expect(consoleSpy).not.toHaveBeenCalled();
    expect(countContacts(db)).toBe(0);
  });

  it('no escribe nada en la consola', () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    const db = open();
    createContactHandler(db, { name: 'Ana' }, today);
    createContactHandler(db, { name: '' }, today);
    db.close();
    createContactHandler(db, { name: 'Ana' }, today);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('contacts:list', () => {
  it('con la base vacía devuelve ok y lista vacía', () => {
    expect(listContactsHandler(open())).toEqual({ ok: true, value: [] });
  });

  it('devuelve el contacto creado y sigue ahí al reabrir la base', () => {
    const db = open();
    createContactHandler(db, { name: 'Ana Pérez' }, today);
    db.close();
    expect(listContactsHandler(open())).toEqual({
      ok: true,
      value: [{ id: 1, name: 'Ana Pérez', stage: 'lead', created_on: TODAY }],
    });
  });

  it('devuelve los contactos ordenados por nombre', () => {
    const db = open();
    for (const name of ['Zoe', 'ana', 'Beto']) createContactHandler(db, { name }, today);
    const result = listContactsHandler(db);
    expect(result.ok && result.value.map((contact) => contact.name)).toEqual([
      'ana',
      'Beto',
      'Zoe',
    ]);
  });

  it('ante un error inesperado devuelve un Result genérico y no lanza', () => {
    const db = open();
    createContactHandler(db, { name: 'Secreta Gómez' }, today);
    db.close();
    const result = listContactsHandler(db);
    expect(result.ok).toBe(false);
    expect(errorCodeOf(result)).toBe('contact-list-failed');
    const text = JSON.stringify(result);
    expect(text).not.toContain('Secreta');
    expect(text).not.toContain(folder);
  });
});
