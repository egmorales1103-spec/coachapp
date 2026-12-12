import { lstatSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import type {
  RestoreCandidateView,
  RestoreCopyKind,
  RestoreCopyProblem,
} from '../../shared/restore';
import { listFileNames } from '../backup/folder';
import { parseCopyName } from '../backup/rules';
import { MIGRATIONS } from '../db/migrations';

export const REQUIRED_TABLES = ['contacts', 'memberships', 'charges'] as const;

export type CopyProblem = 'missing' | 'invalid' | 'unreadable' | 'too-large' | 'newer-version';

export type CopyInspection =
  | { ok: true; schemaVersion: number; contactCount: number; chargeCount: number }
  | { ok: false; problem: CopyProblem };

const UNREADABLE_SQLITE_CODE = /^SQLITE_(BUSY|LOCKED|CANTOPEN|PERM|READONLY|IOERR|AUTH)/;

export const MAX_INSPECTABLE_COPY_BYTES = 200 * 1024 * 1024;

export const CURRENT_SCHEMA_VERSION = MIGRATIONS.length;

function classifyFailure(error: unknown): CopyProblem {
  const code = (error as { code?: unknown }).code;
  if (code === 'ENOENT') return 'missing';
  if (
    typeof code === 'string' &&
    (UNREADABLE_SQLITE_CODE.test(code) || /^E(BUSY|PERM|ACCES)/.test(code))
  ) {
    return 'unreadable';
  }
  return 'invalid';
}

const JOURNAL_MODE_BYTES = [18, 19] as const;

function asRollbackJournalImage(image: Buffer): Buffer {
  for (const offset of JOURNAL_MODE_BYTES) if (image[offset] === 2) image[offset] = 1;
  return image;
}

function countRows(db: Database.Database, table: string): number {
  return db.prepare<[], number>(`SELECT COUNT(*) FROM ${table}`).pluck().get() ?? 0;
}

function hasRequiredTables(db: Database.Database): boolean {
  const names = new Set(
    db.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all(),
  );
  return REQUIRED_TABLES.every((table) => names.has(table));
}

export function inspectCopy(
  copyPath: string,
  appSchemaVersion: number = CURRENT_SCHEMA_VERSION,
  maxBytes: number = MAX_INSPECTABLE_COPY_BYTES,
): CopyInspection {
  let copy: Database.Database | undefined;
  try {
    const stats = lstatSync(copyPath);
    if (!stats.isFile()) return { ok: false, problem: 'invalid' };
    if (stats.size > maxBytes) return { ok: false, problem: 'too-large' };
    copy = new Database(asRollbackJournalImage(readFileSync(copyPath)));
    const schemaVersion = copy.pragma('user_version', { simple: true }) as number;
    if (schemaVersion > appSchemaVersion) return { ok: false, problem: 'newer-version' };
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok') {
      return { ok: false, problem: 'invalid' };
    }
    if (schemaVersion < 1 || !hasRequiredTables(copy)) return { ok: false, problem: 'invalid' };
    return {
      ok: true,
      schemaVersion,
      contactCount: countRows(copy, 'contacts'),
      chargeCount: countRows(copy, 'charges'),
    };
  } catch (error) {
    return { ok: false, problem: classifyFailure(error) };
  } finally {
    copy?.close();
  }
}

export interface RestoreCandidate extends RestoreCandidateView {
  path: string;
  name: string;
}

export interface ListCandidatesOptions {
  dataFolder: string;
  backupFolder: string | null;
  appSchemaVersion?: number;
  maxInspectableBytes?: number;
}

function namesIn(folder: string): string[] {
  try {
    return statSync(folder).isDirectory() ? listFileNames(folder) : [];
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return [];
    throw error;
  }
}

function viewProblemOf(problem: CopyProblem): RestoreCopyProblem {
  if (problem === 'newer-version' || problem === 'too-large') return problem;
  return 'unreadable';
}

function inspectionFields(inspection: CopyInspection) {
  if (inspection.ok) {
    const { schemaVersion, contactCount, chargeCount } = inspection;
    return { schemaVersion, contactCount, chargeCount, problem: null };
  }
  return {
    schemaVersion: null,
    contactCount: null,
    chargeCount: null,
    problem: viewProblemOf(inspection.problem),
  };
}

function describeCandidate(
  folder: string,
  name: string,
  source: 'backup' | 'data',
  kind: Exclude<RestoreCopyKind, 'external'>,
  date: string,
  appSchemaVersion: number | undefined,
  maxInspectableBytes: number | undefined,
): RestoreCandidate {
  const path = join(folder, name);
  const inspection = inspectCopy(path, appSchemaVersion, maxInspectableBytes);
  return {
    id: `${source}:${name}`,
    kind,
    date,
    path,
    name,
    ...inspectionFields(inspection),
  };
}

export function describeExternalCandidate(
  path: string,
  appSchemaVersion?: number,
  maxInspectableBytes?: number,
): RestoreCandidate {
  return {
    id: 'external',
    kind: 'external',
    date: null,
    path,
    name: basename(path),
    ...inspectionFields(inspectCopy(path, appSchemaVersion, maxInspectableBytes)),
  };
}

export function listRestoreCandidates({
  dataFolder,
  backupFolder,
  appSchemaVersion,
  maxInspectableBytes,
}: ListCandidatesOptions): RestoreCandidate[] {
  const sources = [
    ...(backupFolder === null ? [] : [{ folder: backupFolder, source: 'backup' as const }]),
    { folder: dataFolder, source: 'data' as const },
  ];
  const candidates = sources.flatMap(({ folder, source }) =>
    namesIn(folder).flatMap((name) => {
      const parsed = parseCopyName(name);
      const expectedDaily = source === 'backup';
      if (parsed === null || (parsed.kind === 'daily') !== expectedDaily) return [];
      return [
        {
          candidate: describeCandidate(
            folder,
            name,
            source,
            parsed.kind,
            parsed.date,
            appSchemaVersion,
            maxInspectableBytes,
          ),
          sequence: parsed.sequence,
        },
      ];
    }),
  );
  return candidates
    .sort(
      (first, second) =>
        (second.candidate.date ?? '').localeCompare(first.candidate.date ?? '') ||
        second.sequence - first.sequence,
    )
    .map(({ candidate }) => candidate);
}
