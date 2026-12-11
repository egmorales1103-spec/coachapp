export type DailyBackupResult =
  | { outcome: 'no-folder' | 'folder-missing' | 'already-today' | 'disabled-fictitious' }
  | { outcome: 'backup-failed'; message: string }
  | { outcome: 'created'; pruneFailed: boolean };
