export type RestoreCopyKind = 'daily' | 'pre-migration' | 'pre-restore' | 'external';

export type RestoreCopyProblem = 'newer-version' | 'unreadable' | 'too-large';

export type RestoreCopyProtection =
  | 'unencrypted'
  | 'this-installation'
  | 'needs-secret'
  | 'missing-key-file';

export interface RestoreCandidateView {
  id: string;
  kind: RestoreCopyKind;
  date: string | null;
  schemaVersion: number | null;
  contactCount: number | null;
  chargeCount: number | null;
  problem: RestoreCopyProblem | null;
  protection: RestoreCopyProtection;
}

export type RestoreErrorCode =
  | 'restore-copy-not-found'
  | 'restore-copy-invalid'
  | 'restore-copy-newer-version'
  | 'restore-copy-unreadable'
  | 'restore-copy-too-large'
  | 'restore-not-enough-space'
  | 'restore-pre-copy-failed'
  | 'restore-replace-failed'
  | 'restore-in-progress'
  | 'restore-disabled-fictitious'
  | 'restore-copy-needs-secret'
  | 'restore-copy-missing-key-file'
  | 'restore-wrong-secret'
  | 'restore-too-many-attempts'
  | 'restore-failed';

export type RestoreResult =
  | { ok: true; restoredFrom: string; preRestoreCopy: string; databaseClosed: true }
  | { ok: false; code: RestoreErrorCode; message: string; databaseClosed: boolean };

export type RestoreChannelErrorCode =
  | 'restore-id-invalid'
  | 'restore-file-not-chosen'
  | 'restore-secret-invalid'
  | 'restore-unlock-unavailable';

export interface RestoreStarted {
  restarting: true;
}
