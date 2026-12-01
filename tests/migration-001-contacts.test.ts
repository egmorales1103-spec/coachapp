import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Migration, MigrationError } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { createContacts } from '../src/main/db/migrations/001-contacts';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { describeStartupError } from '../src/main/db/startup-error';
import { CONTACT_NAME_MAX_LENGTH, CONTACT_STAGES } from '../src/shared/rules';

const VALID_DATE = '2027-01-15';

let folder: string;
let opened: AppDatabase[];

function open(migrations: readonly Migration[] = [createContacts], name = 'datos.db'): AppDatabase {
  const db = openDatabase(join(folder, name), migrations);
  opened.push(db);
  return db;
}

const version = (db: Database.Database) => db.pragma('user_version', { simple: true });
const contactTables = (db: Database.Database) =>
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'contacts'").all();
const countContacts = (db: Database.Database) =>
  db.prepare('SELECT COUNT(*) FROM contacts').pluck().get();

const insertContact = (db: Database.Database, name: unknown, createdOn: unknown = VALID_DATE) =>
  db.prepare('INSERT INTO contacts (name, created_on) VALUES (?, ?)').run(name, createdOn);
const insertContactWithStage = (db: Database.Database, stage: unknown) =>
  db
    .prepare('INSERT INTO contacts (name, stage, created_on) VALUES (?, ?, ?)')
    .run('Ana', stage, VALID_DATE);

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no ocurrió');
}

const expectConstraint = (fn: () => unknown) => {
  const error = catchError(fn) as { code?: string };
  expect(error.code).toMatch(/^SQLITE_CONSTRAINT/);
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
});

afterEach(() => {
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 1: contactos', () => {
  it('es la primera y única migración de la lista oficial', () => {
    expect(MIGRATIONS).toEqual([createContacts]);
    expect(createContacts.version).toBe(1);
  });

  it('lleva una base nueva a la versión 1 con las columnas esperadas', () => {
    const db = open();
    expect(version(db)).toBe(1);
    expect(db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all('contacts')).toEqual([
      'id',
      'name',
      'stage',
      'created_on',
    ]);
  });

  it('no genera copia previa en una base nueva', () => {
    open().close();
    const copies = readdirSync(folder).filter((file) => file.includes('.bak'));
    expect(copies).toEqual([]);
  });

  it('abrir dos veces no repite la migración ni cambia los datos', () => {
    const first = open();
    insertContact(first, 'Ana');
    first.close();
    const second = open();
    expect(version(second)).toBe(1);
    expect(second.prepare('SELECT name FROM contacts').pluck().all()).toEqual(['Ana']);
  });

  it('guarda la etapa lead cuando no se indica ninguna', () => {
    const db = open();
    insertContact(db, 'Ana');
    expect(db.prepare('SELECT stage FROM contacts').pluck().get()).toBe('lead');
  });

  it('acepta las seis etapas', () => {
    const db = open();
    for (const stage of CONTACT_STAGES) insertContactWithStage(db, stage);
    expect(db.prepare('SELECT stage FROM contacts ORDER BY id').pluck().all()).toEqual([
      ...CONTACT_STAGES,
    ]);
  });

  it('acepta fechas reales, incluido el 29 de febrero de un año bisiesto', () => {
    const db = open();
    insertContact(db, 'Ana', '2028-02-29');
    insertContact(db, 'Luis', '2027-12-31');
    expect(countContacts(db)).toBe(2);
  });

  it('permite nombres repetidos', () => {
    const db = open();
    insertContact(db, 'Ana');
    insertContact(db, 'Ana');
    expect(countContacts(db)).toBe(2);
  });

  it('acepta un nombre de exactamente 100 caracteres', () => {
    const db = open();
    insertContact(db, 'a'.repeat(CONTACT_NAME_MAX_LENGTH));
    expect(countContacts(db)).toBe(1);
  });
});

describe('migración 1: la base rechaza datos inválidos', () => {
  it.each([
    ['NULL', null],
    ['vacío', ''],
    ['solo espacios', '   '],
    ['tabulador y salto de línea', '\t\n'],
    ['espacio de no separación', ' '],
    ['espacio de ancho cero', '​'],
    ['marca de orden de bytes', '﻿'],
    ['espacio ideográfico', '　'],
    ['braille en blanco', '⠀'],
    ['101 caracteres', 'a'.repeat(CONTACT_NAME_MAX_LENGTH + 1)],
    ['101 emojis', '😀'.repeat(CONTACT_NAME_MAX_LENGTH + 1)],
    ['binario', Buffer.from('Ana')],
    ['con nulo embebido y largo excesivo', `A\u0000${'b'.repeat(500)}`],
    ['con nulo embebido', 'Ana\u0000Pérez'],
  ])('rechaza el nombre %s', (_label, name) => {
    const db = open();
    expectConstraint(() => insertContact(db, name));
    expect(countContacts(db)).toBe(0);
  });

  it('con un número como nombre, SQLite lo convierte a texto y lo guarda', () => {
    const db = open();
    insertContact(db, 5);
    expect(db.prepare('SELECT typeof(name) FROM contacts').pluck().get()).toBe('text');
    expect(db.prepare('SELECT name FROM contacts').pluck().get()).toBe('5.0');
  });

  it.each([
    ['Lead', 'Lead'],
    ['LEAD', 'LEAD'],
    ['otra', 'otra'],
    ['vacía', ''],
    ['NULL', null],
  ])('rechaza la etapa %s', (_label, stage) => {
    const db = open();
    expectConstraint(() => insertContactWithStage(db, stage));
    expect(countContacts(db)).toBe(0);
  });

  it.each([
    ['NULL', null],
    ['vacía', ''],
    ['texto', 'hoy'],
    ['sin ceros', '2027-1-1'],
    ['mes imposible', '2027-13-45'],
    ['día inexistente', '2027-02-30'],
    ['año bisiesto falso', '2027-02-29'],
    ['con espacio al final', '2027-01-15 '],
  ])('rechaza la fecha de creación %s', (_label, createdOn) => {
    const db = open();
    expectConstraint(() => insertContact(db, 'Ana', createdOn));
    expect(countContacts(db)).toBe(0);
  });
});

describe('migración 1: fallas al abrir', () => {
  it('si falla a la mitad, deshace todo y la base queda en versión 0 sin tabla', () => {
    const broken: Migration = {
      version: 1,
      description: 'contactos y luego un error',
      up: (db) => {
        createContacts.up(db);
        db.exec('ESTO NO ES SQL');
      },
    };
    const error = catchError(() => open([broken]));
    expect(error).toBeInstanceOf(MigrationError);
    expect((error as MigrationError).kind).toBe('failed');
    const message = describeStartupError(error);
    expect(message).toMatch(/se deshizo/);
    expect(message).not.toContain(folder);

    const db = open([]);
    expect(version(db)).toBe(0);
    expect(contactTables(db)).toEqual([]);
  });

  it('una base en versión 1 abierta sin esta migración se frena sin tocarla', () => {
    open().close();
    const error = catchError(() => open([]));
    expect((error as MigrationError).kind).toBe('newer-database');

    const check = new Database(join(folder, 'datos.db'));
    opened.push(check);
    expect(version(check)).toBe(1);
    expect(contactTables(check)).toHaveLength(1);
  });

  it('con el archivo bloqueado, falla claro y la base queda en versión 0', () => {
    const path = join(folder, 'bloqueada.db');
    const locker = new Database(path);
    opened.push(locker);
    locker.exec('BEGIN EXCLUSIVE');

    const error = catchError(() => open([createContacts], 'bloqueada.db'));
    expect(describeStartupError(error)).toMatch(/otro programa/);

    locker.exec('ROLLBACK');
    expect(version(locker)).toBe(0);
    expect(contactTables(locker)).toEqual([]);
  }, 15_000);
});
