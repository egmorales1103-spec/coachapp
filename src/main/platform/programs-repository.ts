import type { Program } from '../../shared/platform/coach-ipc';
import type {
  DietBody,
  ProgramDraft,
  ProgramKind,
  RoutineBody,
} from '../../shared/platform/programs';
import type { AppDatabase } from '../db/open';

const PROGRAM_COLUMNS = 'id, uid, kind, name, body, contact_id, created_at, updated_at';
const nameCollator = new Intl.Collator('es', { sensitivity: 'base' });

export interface ProgramRow {
  id: number;
  uid: string;
  kind: ProgramKind;
  name: string;
  body: string;
  contact_id: number | null;
  created_at: string;
  updated_at: string;
}

export function toProgram(row: ProgramRow): Program {
  const details = {
    id: row.id,
    uid: row.uid,
    name: row.name,
    contactId: row.contact_id,
    updatedAt: row.updated_at,
  };
  return row.kind === 'routine'
    ? { ...details, kind: 'routine', body: JSON.parse(row.body) as RoutineBody }
    : { ...details, kind: 'diet', body: JSON.parse(row.body) as DietBody };
}

export interface NewProgram {
  uid: string;
  draft: ProgramDraft;
  contactId: number | null;
  at: string;
}

export function insertProgram(db: AppDatabase, { uid, draft, contactId, at }: NewProgram): Program {
  const row = db
    .prepare<[string, string, string, string, number | null, string, string], ProgramRow>(
      `INSERT INTO programs (uid, kind, name, body, contact_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${PROGRAM_COLUMNS}`,
    )
    .get(uid, draft.kind, draft.name, JSON.stringify(draft.body), contactId, at, at) as ProgramRow;
  return toProgram(row);
}

export function updateProgramContent(
  db: AppDatabase,
  id: number,
  draft: ProgramDraft,
  at: string,
): Program {
  const row = db
    .prepare<[string, string, string, number], ProgramRow>(
      `UPDATE programs SET name = ?, body = ?, updated_at = ? WHERE id = ? RETURNING ${PROGRAM_COLUMNS}`,
    )
    .get(draft.name, JSON.stringify(draft.body), at, id) as ProgramRow;
  return toProgram(row);
}

export function archiveProgram(db: AppDatabase, id: number, at: string): void {
  db.prepare<[string, number]>(
    'UPDATE programs SET archived_at = ? WHERE id = ? AND archived_at IS NULL',
  ).run(at, id);
}

export function archiveDietOf(db: AppDatabase, contactId: number, at: string): void {
  db.prepare<[string, number]>(
    "UPDATE programs SET archived_at = ? WHERE contact_id = ? AND kind = 'diet' AND archived_at IS NULL",
  ).run(at, contactId);
}

export function findProgram(
  db: AppDatabase,
  id: number,
): (ProgramRow & { archived_at: string | null }) | undefined {
  return db
    .prepare<[number], ProgramRow & { archived_at: string | null }>(
      `SELECT ${PROGRAM_COLUMNS}, archived_at FROM programs WHERE id = ?`,
    )
    .get(id);
}

export function listTemplates(db: AppDatabase, kind: ProgramKind): Program[] {
  return db
    .prepare<[string], ProgramRow>(
      `SELECT ${PROGRAM_COLUMNS} FROM programs WHERE kind = ? AND contact_id IS NULL AND archived_at IS NULL ORDER BY id`,
    )
    .all(kind)
    .map(toProgram)
    .sort(
      (first, second) => nameCollator.compare(first.name, second.name) || first.id - second.id,
    );
}

export function listAssignedPrograms(db: AppDatabase, contactId: number): Program[] {
  return db
    .prepare<[number], ProgramRow>(
      `SELECT ${PROGRAM_COLUMNS} FROM programs WHERE contact_id = ? AND archived_at IS NULL ORDER BY id`,
    )
    .all(contactId)
    .map(toProgram);
}

export function listDietsOf(db: AppDatabase, contactId: number): ProgramRow[] {
  return db
    .prepare<[number], ProgramRow>(
      `SELECT ${PROGRAM_COLUMNS} FROM programs WHERE contact_id = ? AND kind = 'diet' ORDER BY id`,
    )
    .all(contactId);
}
