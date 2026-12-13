import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Migration, MigrationError } from '../src/main/db/migrate';
import { MIGRATIONS } from '../src/main/db/migrations';
import { createContacts } from '../src/main/db/migrations/001-contacts';
import {
  addContactDetails,
  CONTACT_ORIGINS,
  FOLLOW_UP_NOTE_MAX_LENGTH,
} from '../src/main/db/migrations/002-contact-details';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { describeStartupError } from '../src/main/db/startup-error';
import { CONTACT_STAGES } from '../src/shared/rules';
import { openTestDatabase } from './support/test-database';

const VALID_DATE = '2027-01-15';
const UP_TO_TWO = [createContacts, addContactDetails];

let folder: string;
let opened: AppDatabase[];

const path = (name = 'datos.db') => join(folder, name);

function openOnDisk(migrations: readonly Migration[] = MIGRATIONS, name = 'datos.db'): AppDatabase {
  const db = openDatabase(path(name), migrations);
  opened.push(db);
  return db;
}

function open(migrations: readonly Migration[] = MIGRATIONS): AppDatabase {
  const db = openTestDatabase(migrations);
  opened.push(db);
  return db;
}

function inspect(file: string): AppDatabase {
  const db = new Database(file, { readonly: true });
  opened.push(db);
  return db;
}

function seedVersionOne(): void {
  const db = openOnDisk([createContacts]);
  const insert = db.prepare('INSERT INTO contacts (name, stage, created_on) VALUES (?, ?, ?)');
  insert.run('Ana', 'lead', '2026-11-01');
  insert.run('Luis', 'cliente', '2026-11-20');
  db.close();
}

const version = (db: Database.Database) => db.pragma('user_version', { simple: true });
const copies = () => readdirSync(folder).filter((file) => file.endsWith('.bak'));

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

const insertContact = (db: Database.Database, name = 'Ana') =>
  Number(
    db.prepare('INSERT INTO contacts (name, created_on) VALUES (?, ?)').run(name, VALID_DATE)
      .lastInsertRowid,
  );

const insertStageChange = (
  db: Database.Database,
  contactId: unknown,
  from: unknown,
  to: unknown,
  changedOn: unknown = VALID_DATE,
) =>
  db
    .prepare(
      'INSERT INTO contact_stage_changes (contact_id, from_stage, to_stage, changed_on) VALUES (?, ?, ?, ?)',
    )
    .run(contactId, from, to, changedOn);

const insertFollowUp = (
  db: Database.Database,
  contactId: unknown,
  note: unknown = 'Llamar',
  dueOn: unknown = null,
  doneOn: unknown = null,
) =>
  db
    .prepare('INSERT INTO follow_ups (contact_id, due_on, note, done_on) VALUES (?, ?, ?, ?)')
    .run(contactId, dueOn, note, doneOn);

const insertContactWith = (db: Database.Database, column: 'origin' | 'phone', value: unknown) =>
  db
    .prepare(`INSERT INTO contacts (name, created_on, ${column}) VALUES (?, ?, ?)`)
    .run('Ana', VALID_DATE, value);

const count = (db: Database.Database, table: string) =>
  db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
  opened = [];
});

afterEach(() => {
  for (const db of opened) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('migración 2: caso normal', () => {
  it('es la segunda de la lista oficial', () => {
    expect(MIGRATIONS[1]).toBe(addContactDetails);
    expect(addContactDetails.version).toBe(2);
  });

  it('lleva una base en versión 1 con contactos a la versión 2 sin perder nada', () => {
    seedVersionOne();
    const db = openOnDisk(UP_TO_TWO);
    expect(version(db)).toBe(2);
    expect(db.prepare('SELECT name, stage, created_on, phone, origin FROM contacts').all()).toEqual(
      [
        { name: 'Ana', stage: 'lead', created_on: '2026-11-01', phone: null, origin: null },
        { name: 'Luis', stage: 'cliente', created_on: '2026-11-20', phone: null, origin: null },
      ],
    );
  });

  it('genera la copia previa con la versión 1 y los mismos contactos', () => {
    seedVersionOne();
    openOnDisk().close();
    expect(copies()).toHaveLength(1);
    const backup = inspect(join(folder, copies()[0] ?? ''));
    expect(version(backup)).toBe(1);
    expect(backup.prepare('SELECT name FROM contacts ORDER BY id').pluck().all()).toEqual([
      'Ana',
      'Luis',
    ]);
  });

  it('no crea historial ni seguimientos para los contactos existentes', () => {
    seedVersionOne();
    const db = openOnDisk();
    expect(count(db, 'contact_stage_changes')).toBe(0);
    expect(count(db, 'follow_ups')).toBe(0);
  });

  it('una base nueva llega a la versión 2 sin copia previa', () => {
    const db = openOnDisk(UP_TO_TWO);
    expect(version(db)).toBe(2);
    expect(copies()).toEqual([]);
  });

  it('acepta todos los orígenes de la lista', () => {
    const db = open();
    for (const origin of CONTACT_ORIGINS) insertContactWith(db, 'origin', origin);
    expect(db.prepare('SELECT origin FROM contacts ORDER BY id').pluck().all()).toEqual([
      ...CONTACT_ORIGINS,
    ]);
  });

  it('guarda un teléfono', () => {
    const db = open();
    insertContactWith(db, 'phone', '50688887777');
    expect(db.prepare('SELECT phone FROM contacts').pluck().get()).toBe('50688887777');
  });

  it('guarda un cambio de etapa y un seguimiento pendiente', () => {
    const db = open();
    const id = insertContact(db);
    insertStageChange(db, id, 'lead', 'contactado');
    insertFollowUp(db, id, 'Llamar', '2027-02-01');
    expect(count(db, 'contact_stage_changes')).toBe(1);
    expect(count(db, 'follow_ups')).toBe(1);
  });

  it('acepta las seis etapas en el historial', () => {
    const db = open();
    const id = insertContact(db);
    for (const stage of CONTACT_STAGES) insertStageChange(db, id, stage, stage);
    expect(count(db, 'contact_stage_changes')).toBe(CONTACT_STAGES.length);
  });

  it('permite un seguimiento nuevo cuando los anteriores ya se hicieron', () => {
    const db = open();
    const id = insertContact(db);
    insertFollowUp(db, id, 'Primero', null, '2027-01-20');
    insertFollowUp(db, id, 'Segundo');
    insertFollowUp(db, id, 'Tercero', null, '2027-01-21');
    expect(count(db, 'follow_ups')).toBe(3);
  });

  it('permite un seguimiento pendiente por cada contacto distinto', () => {
    const db = open();
    insertFollowUp(db, insertContact(db, 'Ana'));
    insertFollowUp(db, insertContact(db, 'Luis'));
    expect(count(db, 'follow_ups')).toBe(2);
  });

  it('acepta una nota de exactamente el máximo', () => {
    const db = open();
    insertFollowUp(db, insertContact(db), 'a'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH));
    expect(count(db, 'follow_ups')).toBe(1);
  });
});

describe('migración 2: la base rechaza datos inválidos', () => {
  it('rechaza un segundo seguimiento pendiente del mismo contacto', () => {
    const db = open();
    const id = insertContact(db);
    insertFollowUp(db, id, 'Primero');
    expectConstraint(() => insertFollowUp(db, id, 'Segundo', '2027-03-01'));
    expect(count(db, 'follow_ups')).toBe(1);
  });

  it('rechaza reabrir un seguimiento hecho si ya hay otro pendiente', () => {
    const db = open();
    const id = insertContact(db);
    insertFollowUp(db, id, 'Hecho', null, '2027-01-20');
    insertFollowUp(db, id, 'Pendiente');
    expectConstraint(() =>
      db.prepare('UPDATE follow_ups SET done_on = NULL WHERE note = ?').run('Hecho'),
    );
  });

  it.each([
    ['con mayúscula', 'Instagram'],
    ['fuera de la lista', 'twitter'],
    ['vacío', ''],
  ])('rechaza el origen %s', (_label, origin) => {
    const db = open();
    expectConstraint(() => insertContactWith(db, 'origin', origin));
    expect(count(db, 'contacts')).toBe(0);
  });

  it.each([
    ['vacío', ''],
    ['de 21 caracteres', '1'.repeat(21)],
    ['binario', Buffer.from('5068')],
  ])('rechaza el teléfono %s', (_label, phone) => {
    const db = open();
    expectConstraint(() => insertContactWith(db, 'phone', phone));
    expect(count(db, 'contacts')).toBe(0);
  });

  it.each([
    ['anterior inválida', 'otra', 'lead'],
    ['nueva inválida', 'lead', 'otra'],
    ['anterior vacía', null, 'lead'],
    ['nueva vacía', 'lead', null],
    ['con mayúscula', 'Lead', 'cliente'],
  ])('rechaza en el historial la etapa %s', (_label, from, to) => {
    const db = open();
    const id = insertContact(db);
    expectConstraint(() => insertStageChange(db, id, from, to));
    expect(count(db, 'contact_stage_changes')).toBe(0);
  });

  it.each([
    ['vacía', null],
    ['texto', 'hoy'],
    ['día inexistente', '2027-02-30'],
    ['sin ceros', '2027-1-1'],
  ])('rechaza la fecha de cambio %s', (_label, date) => {
    const db = open();
    const id = insertContact(db);
    expectConstraint(() => insertStageChange(db, id, 'lead', 'contactado', date));
    expect(count(db, 'contact_stage_changes')).toBe(0);
  });

  it.each([
    ['fecha límite inválida', 'Llamar', '2027-02-30', null],
    ['fecha de hecho inválida', 'Llamar', null, 'ayer'],
    ['nota nula', null, null, null],
    ['nota vacía', '', null, null],
    ['nota binaria', Buffer.from('x'), null, null],
  ])('rechaza el seguimiento con %s', (_label, note, dueOn, doneOn) => {
    const db = open();
    expectConstraint(() => insertFollowUp(db, insertContact(db), note, dueOn, doneOn));
    expect(count(db, 'follow_ups')).toBe(0);
  });

  it('rechaza una nota más larga que el máximo', () => {
    const db = open();
    expectConstraint(() =>
      insertFollowUp(db, insertContact(db), 'a'.repeat(FOLLOW_UP_NOTE_MAX_LENGTH + 1)),
    );
    expect(count(db, 'follow_ups')).toBe(0);
  });

  it('rechaza un cambio de etapa de un contacto que no existe', () => {
    const db = open();
    expectConstraint(() => insertStageChange(db, 999, 'lead', 'contactado'));
  });

  it('rechaza un seguimiento de un contacto que no existe', () => {
    const db = open();
    expectConstraint(() => insertFollowUp(db, 999));
  });

  it('no deja borrar un contacto con historial ni con seguimientos', () => {
    const db = open();
    const withHistory = insertContact(db, 'Ana');
    const withFollowUp = insertContact(db, 'Luis');
    insertStageChange(db, withHistory, 'lead', 'contactado');
    insertFollowUp(db, withFollowUp);
    expectConstraint(() => db.prepare('DELETE FROM contacts WHERE id = ?').run(withHistory));
    expectConstraint(() => db.prepare('DELETE FROM contacts WHERE id = ?').run(withFollowUp));
    expect(count(db, 'contacts')).toBe(2);
  });
});

describe('migración 2: fallas al migrar', () => {
  it('si falla a la mitad, la base queda en versión 1 con sus contactos y la copia abre igual', () => {
    seedVersionOne();
    const brokenHalfway: Migration = {
      version: 2,
      description: 'migración 2 y luego un error',
      up: (db) => {
        addContactDetails.up(db);
        db.exec('ESTO NO ES SQL');
      },
    };
    const error = catchError(() => openOnDisk([createContacts, brokenHalfway]));
    expect(error).toBeInstanceOf(MigrationError);
    expect(describeStartupError(error)).toMatch(/copia de seguridad/);

    const after = inspect(path());
    expect(version(after)).toBe(1);
    expect(after.prepare('SELECT name FROM contacts ORDER BY id').pluck().all()).toEqual([
      'Ana',
      'Luis',
    ]);
    expect(after.prepare('SELECT name FROM pragma_table_info(?)').pluck().all('contacts')).toEqual([
      'id',
      'name',
      'stage',
      'created_on',
    ]);
    const newTables = after
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('follow_ups', 'contact_stage_changes')",
      )
      .all();
    expect(newTables).toEqual([]);

    expect(copies()).toHaveLength(1);
    const backup = inspect(join(folder, copies()[0] ?? ''));
    expect(version(backup)).toBe(1);
    expect(backup.prepare('SELECT name FROM contacts ORDER BY id').pluck().all()).toEqual([
      'Ana',
      'Luis',
    ]);
  });

  it('con el archivo bloqueado, no migra y la base sigue en versión 1', () => {
    seedVersionOne();
    const locker = new Database(path());
    opened.push(locker);
    locker.exec('BEGIN EXCLUSIVE');
    const error = catchError(() => openOnDisk());
    expect(describeStartupError(error)).toMatch(/otro programa/);
    locker.exec('ROLLBACK');
    expect(version(locker)).toBe(1);
    expect(locker.prepare('SELECT name FROM contacts ORDER BY id').pluck().all()).toEqual([
      'Ana',
      'Luis',
    ]);
  });

  it('sin WAL, con la copia ya guardada y otro escritor activo, no migra y el mensaje no lleva la ruta', () => {
    seedVersionOne();
    const toRollbackJournal = new Database(path());
    toRollbackJournal.pragma('journal_mode = DELETE');
    toRollbackJournal.close();
    const locker = new Database(path());
    opened.push(locker);
    locker.exec('BEGIN IMMEDIATE');

    const message = describeStartupError(catchError(() => openOnDisk()));
    expect(message).toMatch(/otro programa/);
    expect(message).not.toContain(folder);

    locker.exec('ROLLBACK');
    expect(version(locker)).toBe(1);
    expect(locker.prepare('SELECT name FROM contacts ORDER BY id').pluck().all()).toEqual([
      'Ana',
      'Luis',
    ]);
    expect(
      locker
        .prepare(
          "SELECT name FROM sqlite_master WHERE name IN ('contact_stage_changes', 'follow_ups')",
        )
        .all(),
    ).toEqual([]);
    expect(readdirSync(folder).filter((file) => file.endsWith('.parcial'))).toEqual([]);
    expect(copies()).toHaveLength(1);
  });

  it('una base en versión 2 abierta solo con la migración 1 se frena sin tocarla', () => {
    openOnDisk(UP_TO_TWO).close();
    const error = catchError(() => openOnDisk([createContacts]));
    expect((error as MigrationError).kind).toBe('newer-database');
    expect(version(inspect(path()))).toBe(2);
  });
});
