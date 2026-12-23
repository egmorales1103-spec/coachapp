import type {
  ClientEvent,
  MealCheckEvent,
  WorkoutEvent,
} from '../../shared/platform/client-events';
import type { PlanRequest, WorkoutResult } from '../../shared/platform/coach-ipc';
import type { AppDatabase } from '../db/open';

interface EventRow {
  uid: string;
  contact_id: number;
  contact_name: string;
  body: string;
}

interface PlanRequestRow {
  uid: string;
  contact_id: number;
  contact_name: string;
  plan_name: string;
  requested_at: string;
  resolved_at: string | null;
}

const UTC_DATE_LENGTH = 10;

function happenedOn(event: ClientEvent): string {
  switch (event.type) {
    case 'workout':
      return event.performedOn;
    case 'meal-check':
      return event.checkedOn;
    default:
      return event.requestedAt.slice(0, UTC_DATE_LENGTH);
  }
}

export function insertClientEvent(
  db: AppDatabase,
  contactId: number,
  event: ClientEvent,
  receivedAt: string,
): boolean {
  const { changes } = db
    .prepare<[string, number, string, string, string, string]>(
      'INSERT INTO client_events (uid, contact_id, type, happened_on, body, received_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (contact_id, uid) DO NOTHING',
    )
    .run(event.id, contactId, event.type, happenedOn(event), JSON.stringify(event), receivedAt);
  return changes === 1;
}

export function markDeletionRequested(db: AppDatabase, clientUid: string, at: string): void {
  db.prepare<[string, string]>(
    `UPDATE client_access SET deletion_requested_at = CASE
       WHEN deletion_requested_at IS NULL OR EXISTS (
         SELECT 1 FROM client_revocations r WHERE r.contact_id = client_access.contact_id
           AND r.revoked_at >= client_access.deletion_requested_at
       ) THEN ? ELSE deletion_requested_at END
     WHERE uid = ? AND revoked_at IS NULL`,
  ).run(at, clientUid);
}

function toWorkoutResult({ contact_id, contact_name, body }: EventRow): WorkoutResult {
  const workout = JSON.parse(body) as WorkoutEvent;
  return {
    uid: workout.id,
    contactId: contact_id,
    contactName: contact_name,
    routineName: workout.routineName,
    dayName: workout.dayName,
    performedOn: workout.performedOn,
    startedAt: workout.startedAt,
    finishedAt: workout.finishedAt,
    plannedSets: workout.plannedSets,
    sets: workout.sets,
  };
}

export function listWorkouts(
  db: AppDatabase,
  limit: number,
  contactId: number | null = null,
): WorkoutResult[] {
  return db
    .prepare<[number | null, number | null, number], EventRow>(
      `SELECT e.uid, e.contact_id, c.name AS contact_name, e.body
       FROM client_events e JOIN contacts c ON c.id = e.contact_id
       WHERE e.type = 'workout' AND (? IS NULL OR e.contact_id = ?)
       ORDER BY json_extract(e.body, '$.finishedAt') DESC, e.id DESC LIMIT ?`,
    )
    .all(contactId, contactId, limit)
    .map(toWorkoutResult);
}

export function listPlanRequests(
  db: AppDatabase,
  limit: number,
  contactId: number | null = null,
): PlanRequest[] {
  return db
    .prepare<[number | null, number | null, number], PlanRequestRow>(
      `SELECT e.uid, e.contact_id, c.name AS contact_name, e.resolved_at,
         json_extract(e.body, '$.planName') AS plan_name,
         json_extract(e.body, '$.requestedAt') AS requested_at
       FROM client_events e JOIN contacts c ON c.id = e.contact_id
       WHERE e.type = 'plan-request' AND (? IS NULL OR e.contact_id = ?)
       ORDER BY e.resolved_at IS NOT NULL, requested_at DESC, e.id DESC LIMIT ?`,
    )
    .all(contactId, contactId, limit)
    .map((row) => ({
      uid: row.uid,
      contactId: row.contact_id,
      contactName: row.contact_name,
      planName: row.plan_name,
      requestedAt: row.requested_at,
      resolvedAt: row.resolved_at,
    }));
}

export function listMealChecks(
  db: AppDatabase,
  contactId: number,
  from: string,
  through: string,
): MealCheckEvent[] {
  return db
    .prepare<[number, string, string], string>(
      `SELECT body FROM client_events
       WHERE contact_id = ? AND type = 'meal-check' AND happened_on BETWEEN ? AND ?
       ORDER BY json_extract(body, '$.changedAt'), id`,
    )
    .pluck()
    .all(contactId, from, through)
    .map((body) => JSON.parse(body) as MealCheckEvent);
}

export function listPlanRequestOwners(db: AppDatabase, uid: string): number[] {
  return db
    .prepare<[string], number>(
      "SELECT contact_id FROM client_events WHERE uid = ? AND type = 'plan-request'",
    )
    .pluck()
    .all(uid);
}

export function resolvePlanRequest(
  db: AppDatabase,
  { uid, contactId, at }: { uid: string; contactId: number; at: string },
): void {
  db.prepare<[string, number, string]>(
    "UPDATE client_events SET resolved_at = COALESCE(resolved_at, ?) WHERE contact_id = ? AND uid = ? AND type = 'plan-request'",
  ).run(at, contactId, uid);
}
