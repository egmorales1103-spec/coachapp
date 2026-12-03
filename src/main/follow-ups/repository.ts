import type { FollowUp } from '../../shared/follow-up';
import type { ContactStage } from '../../shared/rules/contact';
import type { IsoDate } from '../../shared/rules/date';
import type { FollowUpInput } from '../../shared/rules/follow-up';
import type { AppDatabase } from '../db/open';

const FOLLOW_UP_COLUMNS = 'id, contact_id, due_on, note, done_on';

export function findContactStage(db: AppDatabase, contactId: number): ContactStage | undefined {
  return db
    .prepare<[number], ContactStage>('SELECT stage FROM contacts WHERE id = ?')
    .pluck()
    .get(contactId);
}

export function findPendingFollowUp(db: AppDatabase, contactId: number): FollowUp | undefined {
  return db
    .prepare<[number], FollowUp>(
      `SELECT ${FOLLOW_UP_COLUMNS} FROM follow_ups WHERE contact_id = ? AND done_on IS NULL`,
    )
    .get(contactId);
}

export function listDoneFollowUps(db: AppDatabase, contactId: number): FollowUp[] {
  return db
    .prepare<[number], FollowUp>(
      `SELECT ${FOLLOW_UP_COLUMNS} FROM follow_ups WHERE contact_id = ? AND done_on IS NOT NULL ORDER BY done_on DESC, id DESC`,
    )
    .all(contactId);
}

export interface PendingFollowUpWithStage extends FollowUp {
  stage: ContactStage;
}

export function listPendingFollowUpsWithStage(db: AppDatabase): PendingFollowUpWithStage[] {
  return db
    .prepare<[], PendingFollowUpWithStage>(
      `SELECT follow_ups.id, follow_ups.contact_id, follow_ups.due_on, follow_ups.note,
              follow_ups.done_on, contacts.stage
       FROM follow_ups
       JOIN contacts ON contacts.id = follow_ups.contact_id
       WHERE follow_ups.done_on IS NULL
       ORDER BY follow_ups.contact_id`,
    )
    .all();
}

export function upsertPendingFollowUp(
  db: AppDatabase,
  contactId: number,
  input: FollowUpInput,
): FollowUp {
  return db
    .prepare<[number, IsoDate | null, string], FollowUp>(
      `INSERT INTO follow_ups (contact_id, due_on, note) VALUES (?, ?, ?)
       ON CONFLICT (contact_id) WHERE done_on IS NULL
       DO UPDATE SET due_on = excluded.due_on, note = excluded.note
       RETURNING ${FOLLOW_UP_COLUMNS}`,
    )
    .get(contactId, input.dueOn, input.note) as FollowUp;
}

export function markFollowUpDone(db: AppDatabase, followUpId: number, doneOn: IsoDate): void {
  db.prepare<[IsoDate, number]>(
    'UPDATE follow_ups SET done_on = ? WHERE id = ? AND done_on IS NULL',
  ).run(doneOn, followUpId);
}
