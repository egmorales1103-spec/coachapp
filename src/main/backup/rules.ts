import { DATA_FOLDER } from '../../shared/app-config';
import { type IsoDate, parseIsoDate } from '../../shared/rules/date';

export type CopyKind = 'daily' | 'pre-migration' | 'pre-restore';

export type ParsedCopy = {
  kind: CopyKind;
  date: IsoDate;
  sequence: number;
  fromVersion: number | null;
};

export const DAILY_BACKUPS_KEPT = 10;
export const FOLDER_COPIES_KEPT = 3;

const DATE = String.raw`(?<date>\d{4}-\d{2}-\d{2})`;
const SEQUENCE = String.raw`(?:-(?<sequence>[2-9]|[1-9]\d+))?`;

const COPY_NAME_PATTERNS: readonly (readonly [CopyKind, RegExp])[] = [
  ['daily', new RegExp(String.raw`^${DATA_FOLDER}-respaldo-${DATE}\.db$`)],
  [
    'pre-migration',
    new RegExp(String.raw`^datos\.db\.desde-v(?<fromVersion>[1-9]\d*)-${DATE}${SEQUENCE}\.bak$`),
  ],
  ['pre-restore', new RegExp(String.raw`^datos\.db\.antes-de-restaurar-${DATE}${SEQUENCE}\.bak$`)],
];

export function dailyBackupName(date: IsoDate): string {
  return `${DATA_FOLDER}-respaldo-${date}.db`;
}

export function preRestoreCopyName(date: IsoDate, sequence: number): string {
  assertPositiveInteger(sequence, 'El número de repetición');
  const suffix = sequence === 1 ? '' : `-${sequence}`;
  return `datos.db.antes-de-restaurar-${date}${suffix}.bak`;
}

export function parseCopyName(name: string): ParsedCopy | null {
  for (const [kind, pattern] of COPY_NAME_PATTERNS) {
    const groups = pattern.exec(name)?.groups;
    if (!groups) continue;
    const date = parseIsoDate(groups.date);
    if (!date.ok) return null;
    return {
      kind,
      date: date.value,
      sequence: Number(groups.sequence ?? 1),
      fromVersion: groups.fromVersion ? Number(groups.fromVersion) : null,
    };
  }
  return null;
}

export function needsDailyBackup(names: readonly string[], today: IsoDate): boolean {
  return !names.includes(dailyBackupName(today));
}

export function copiesToRemove(
  names: readonly string[],
  kind: CopyKind,
  { keep, keepName, isDevelopment }: { keep: number; keepName: string; isDevelopment: boolean },
): string[] {
  assertPositiveInteger(keep, 'La cantidad de copias a conservar');
  const newCopy = parseCopyName(keepName);
  if (isDevelopment || newCopy?.kind !== kind) return [];

  const oldestFirst = [...new Set(names)]
    .flatMap((name) => {
      const copy = parseCopyName(name);
      return copy?.kind === kind ? [{ name, ...copy }] : [];
    })
    .sort(compareByAge);
  if (oldestFirst.some((copy) => copy.date > newCopy.date)) return [];
  if (kind === 'pre-migration') return surplusPremigrationCopies(oldestFirst, keep, keepName);
  const surplus = Math.max(0, oldestFirst.length - keep);

  return oldestFirst
    .map((copy) => copy.name)
    .filter((name) => name !== keepName)
    .slice(0, surplus);
}

function surplusPremigrationCopies(
  oldestFirst: readonly (ParsedCopy & { name: string })[],
  versionsKept: number,
  keepName: string,
): string[] {
  const newestOfVersion = new Map<number, string>();
  for (const copy of oldestFirst) newestOfVersion.set(copy.fromVersion ?? 0, copy.name);
  const keptNames = new Set(
    [...newestOfVersion]
      .sort(([first], [second]) => second - first)
      .slice(0, versionsKept)
      .map(([, name]) => name),
  ).add(keepName);
  return oldestFirst.map((copy) => copy.name).filter((name) => !keptNames.has(name));
}

function compareByAge(first: ParsedCopy, second: ParsedCopy): number {
  return (
    first.date.localeCompare(second.date) ||
    (first.fromVersion ?? 0) - (second.fromVersion ?? 0) ||
    first.sequence - second.sequence
  );
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${label} debe ser un entero mayor que cero.`);
  }
}

export function nextPreRestoreSequence(names: readonly string[], date: IsoDate): number {
  const highest = names.reduce((current, name) => {
    const copy = parseCopyName(name.replace(/\.parcial$/, ''));
    return copy?.kind === 'pre-restore' && copy.date === date
      ? Math.max(current, copy.sequence)
      : current;
  }, 0);
  return highest + 1;
}
