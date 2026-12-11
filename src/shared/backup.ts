import type { IsoDate } from './rules/date';

export type DailyBackupResult =
  | { outcome: 'already-today' | 'disabled-fictitious' }
  | { outcome: 'no-folder' | 'folder-missing' | 'backup-failed'; message: string }
  | { outcome: 'created'; pruneFailed: boolean };

export interface BackupStatus {
  folder: string | null;
  lastBackupOn: IsoDate | null;
  lastAttempt: DailyBackupResult | null;
  today: IsoDate;
}
