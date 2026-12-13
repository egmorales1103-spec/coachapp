import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it } from 'vitest';
import { createContactHandler } from '../src/main/contacts/handlers';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import {
  completeFollowUpHandler,
  listFollowUpsForContactHandler,
  listPendingFollowUpsHandler,
  setNextFollowUpHandler,
} from '../src/main/follow-ups/handlers';
import type { AppApi } from '../src/shared/ipc';
import { CONTACT_STAGES, type ContactStage } from '../src/shared/rules';

const TODAY = '2027-03-10';
const YESTERDAY = '2027-03-09';
const TOMORROW = '2027-03-11';
const today = () => TODAY;

let folder: string;
let databasePath: string;
let opened: Database.Database[];

const open = (): AppDatabase => {
  const db = openDatabase(databasePath);
  opened.push(db);
  return db;
};

const createContact = (db: AppDatabase, name: string): number => {
  const result = createContactHandler(db, { name }, today);
  if (!result.ok) throw new Error('no se pudo crear el contacto de prueba');
  return result.value.id;
};

const moveToStage = (db: AppDatabase, contactId: number, stage: ContactStage) =>
  db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, contactId);

const setNext = (db: AppDatabase, contactId: number, dueOn: string | null, note = 'Llamar') => {
  const result = setNextFollowUpHandler(db, { contactId, dueOn, note }, today);
  if (!result.ok) throw new Error('no se pudo fijar el seguimiento de prueba');
};

const pendingOf = (db: AppDatabase) => {
  const result = listPendingFollowUpsHandler(db, today);
  if (!result.ok) throw new Error('no se pudieron leer los pendientes de prueba');
  return result.value;
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-follow-ups-pending-'));
  databasePath = join(folder, 'datos.db');
  opened = [];
});

afterEach(() => {
  for (const db of opened) if (db.open) db.close();
  rmSync(folder, { recursive: true, force: true });
});

describe('followUps:listPending', () => {
  it('devuelve un elemento por cada contacto con un seguimiento pendiente', () => {
    const db = open();
    const withPending = createContact(db, 'Ana Pérez');
    createContact(db, 'Bruno Sin Seguimiento');
    const completedWithNext = createContact(db, 'Carla Mora');
    const completedWithoutNext = createContact(db, 'Diego Solano');
    setNext(db, withPending, TOMORROW);
    setNext(db, completedWithNext, YESTERDAY, 'Primera llamada');
    completeFollowUpHandler(
      db,
      { contactId: completedWithNext, next: { dueOn: TOMORROW, note: 'Segunda llamada' } },
      today,
    );
    setNext(db, completedWithoutNext, YESTERDAY);
    completeFollowUpHandler(db, { contactId: completedWithoutNext }, today);

    const { items } = pendingOf(db);

    expect(items.map((item) => item.contact_id)).toEqual([withPending, completedWithNext]);
    expect(items.find((item) => item.contact_id === completedWithNext)).toMatchObject({
      due_on: TOMORROW,
      note: 'Segunda llamada',
      done_on: null,
    });
  });

  it('da el mismo overdue que followUps:listForContact para cada contacto', () => {
    const db = open();
    const dueDates = [YESTERDAY, TODAY, TOMORROW, null];
    const contactIds = CONTACT_STAGES.flatMap((stage) =>
      dueDates.map((dueOn, index) => {
        const contactId = createContact(db, `Persona ${stage} ${index}`);
        moveToStage(db, contactId, stage);
        setNext(db, contactId, dueOn);
        return contactId;
      }),
    );

    const { items } = pendingOf(db);

    expect(items).toHaveLength(contactIds.length);
    for (const contactId of contactIds) {
      const forContact = listFollowUpsForContactHandler(db, { contactId }, today);
      const item = items.find((pending) => pending.contact_id === contactId);
      expect(forContact.ok && forContact.value.pending).toEqual(item);
    }
    expect(items.some((item) => item.overdue)).toBe(true);
  });

  it('un perdido nunca está atrasado, aunque la fecha haya pasado', () => {
    const db = open();
    const lost = createContact(db, 'Elena Perdida');
    moveToStage(db, lost, 'perdido');
    setNext(db, lost, '2027-01-01');
    const negotiating = createContact(db, 'Fabián Negociando');
    moveToStage(db, negotiating, 'negociando');
    setNext(db, negotiating, '2027-01-01');

    const { items } = pendingOf(db);

    expect(items.find((item) => item.contact_id === lost)?.overdue).toBe(false);
    expect(items.find((item) => item.contact_id === negotiating)?.overdue).toBe(true);
  });

  it('today es la fecha local que da el reloj', () => {
    const db = open();
    expect(listPendingFollowUpsHandler(db, () => '2027-12-31')).toEqual({
      ok: true,
      value: { today: '2027-12-31', items: [] },
    });
  });

  it('marca atrasado según el today que devuelve, no según otra fecha', () => {
    const db = open();
    const contactId = createContact(db, 'Gabriela Lead');
    setNext(db, contactId, TODAY);
    const sameDay = listPendingFollowUpsHandler(db, () => TODAY);
    const nextDay = listPendingFollowUpsHandler(db, () => TOMORROW);
    expect(sameDay.ok && sameDay.value.items[0]?.overdue).toBe(false);
    expect(nextDay.ok && nextDay.value.items[0]?.overdue).toBe(true);
  });

  it('no recibe entrada del renderer: el canal no tiene parámetros', () => {
    expectTypeOf<Parameters<AppApi['listPendingFollowUps']>>().toEqualTypeOf<[]>();
    expectTypeOf<Parameters<typeof listPendingFollowUpsHandler>>().toEqualTypeOf<
      [db: AppDatabase, today?: () => string]
    >();
    expect(listPendingFollowUpsHandler.length).toBe(1);
  });

  it('con la fecha de la computadora inválida responde clock-invalid', () => {
    const db = open();
    const result = listPendingFollowUpsHandler(db, () => '1970-01-01');
    expect(result.ok ? null : result.errors[0]?.code).toBe('clock-invalid');
  });

  it('con la base cerrada responde ok: false con un mensaje claro', () => {
    const db = open();
    db.close();
    expect(listPendingFollowUpsHandler(db, today)).toEqual({
      ok: false,
      errors: [
        {
          code: 'follow-up-load-failed',
          message: 'No se pudieron cargar los seguimientos. Intentá de nuevo.',
        },
      ],
    });
  });

  it('con la base de solo lectura se lee igual', () => {
    const db = open();
    const contactId = createContact(db, 'Hugo Lectura');
    setNext(db, contactId, YESTERDAY);
    db.close();
    const readOnly = new Database(databasePath, { readonly: true });
    opened.push(readOnly);
    const result = listPendingFollowUpsHandler(readOnly, today);
    expect(result.ok && result.value.items).toEqual([
      expect.objectContaining({ contact_id: contactId, overdue: true }),
    ]);
  });

  it('con 5000 contactos ficticios responde en menos de 100 ms (mediana de varias corridas)', () => {
    const db = open();
    const insertContact = db.prepare(
      'INSERT INTO contacts (name, stage, created_on) VALUES (?, ?, ?)',
    );
    const insertFollowUp = db.prepare(
      'INSERT INTO follow_ups (contact_id, due_on, note) VALUES (?, ?, ?)',
    );
    db.transaction(() => {
      for (let index = 0; index < 5000; index += 1) {
        const stage = CONTACT_STAGES[index % CONTACT_STAGES.length] ?? 'lead';
        const contactId = Number(
          insertContact.run(`Persona Ficticia ${index}`, stage, TODAY).lastInsertRowid,
        );
        const day = String((index % 28) + 1).padStart(2, '0');
        insertFollowUp.run(contactId, index % 5 === 0 ? null : `2027-03-${day}`, 'Llamar');
      }
    })();
    expect(pendingOf(db).items).toHaveLength(5000);
    const durations = Array.from({ length: 11 }, () => {
      const start = performance.now();
      listPendingFollowUpsHandler(db, today);
      return performance.now() - start;
    }).sort((first, second) => first - second);
    const median = durations[Math.floor(durations.length / 2)] ?? Number.POSITIVE_INFINITY;
    expect(median).toBeLessThan(100);
  });
});
