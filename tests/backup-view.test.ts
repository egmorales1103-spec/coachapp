import { describe, expect, it } from 'vitest';
import {
  actionMessageFromErrors,
  attemptIsFailure,
  BACKUP_UNREACHABLE_MESSAGE,
  backupAttemptText,
  backupNoticeView,
  dismissBackupNotice,
  FOLDER_UNREADABLE,
  forgetPruneDismissal,
  isFictitiousBackup,
  lastBackupText,
  loadFromResult,
  NO_BACKUP_YET,
  visibleBackupNotice,
} from '../src/renderer/src/backup/backup-view';
import type { BackupStatus, DailyBackupResult } from '../src/shared/backup';
import { fail, ok } from '../src/shared/result';
import type { IsoDate } from '../src/shared/rules/date';

const TODAY = '2026-12-11' as IsoDate;

function statusWith(overrides: Partial<BackupStatus>): BackupStatus {
  return {
    folder: 'E:\\copias',
    lastBackupOn: TODAY,
    lastAttempt: { outcome: 'already-today' },
    today: TODAY,
    ...overrides,
  };
}

const failedAttempt: DailyBackupResult = { outcome: 'backup-failed', message: 'Disco lleno.' };
const missingAttempt: DailyBackupResult = { outcome: 'folder-missing', message: 'Conectá la USB.' };
const noFolderAttempt: DailyBackupResult = { outcome: 'no-folder', message: 'Sin carpeta.' };

describe('backupAttemptText', () => {
  it('uses the fixed text of each outcome', () => {
    expect(backupAttemptText({ outcome: 'created', pruneFailed: false })).toBe('Copia guardada');
    expect(backupAttemptText({ outcome: 'already-today' })).toBe('Ya hay una copia de hoy');
    expect(backupAttemptText({ outcome: 'disabled-fictitious' })).toBe(
      'Con datos ficticios no se respalda',
    );
    expect(backupAttemptText({ outcome: 'created', pruneFailed: true })).toBe(
      'Se guardó la copia, pero no se pudieron quitar copias viejas',
    );
  });

  it('uses the channel message for the failures', () => {
    expect(backupAttemptText(failedAttempt)).toBe('Disco lleno.');
    expect(backupAttemptText(missingAttempt)).toBe('Conectá la USB.');
    expect(backupAttemptText(noFolderAttempt)).toBe('Sin carpeta.');
  });

  it('has no text before the first attempt', () => {
    expect(backupAttemptText(null)).toBeNull();
  });
});

describe('lastBackupText', () => {
  it('says today, a formatted date or that there are no copies', () => {
    expect(lastBackupText(statusWith({}))).toBe('Último respaldo: Hoy');
    expect(lastBackupText(statusWith({ lastBackupOn: '2026-12-09' as IsoDate }))).toMatch(
      /^Último respaldo: 9 dic\.? 2026$/,
    );
    expect(lastBackupText(statusWith({ lastBackupOn: null }))).toBe(NO_BACKUP_YET);
  });

  it('says the folder cannot be read when it is missing', () => {
    expect(lastBackupText(statusWith({ lastBackupOn: null, lastAttempt: missingAttempt }))).toBe(
      FOLDER_UNREADABLE,
    );
  });
});

describe('backupNoticeView', () => {
  it('shows nothing when everything is fine', () => {
    expect(backupNoticeView(statusWith({}))).toBeNull();
    expect(
      backupNoticeView(statusWith({ lastAttempt: { outcome: 'created', pruneFailed: false } })),
    ).toBeNull();
    expect(backupNoticeView(statusWith({ lastAttempt: null }))).toBeNull();
  });

  it('shows a closable reminder without a folder', () => {
    const view = backupNoticeView(
      statusWith({ folder: null, lastBackupOn: null, lastAttempt: noFolderAttempt }),
    );
    expect(view).toMatchObject({
      kind: 'no-folder',
      tone: 'warning',
      action: 'choose-folder',
      isDismissible: true,
    });
  });

  it('shows the reminder when there is no folder and no attempt yet', () => {
    const view = backupNoticeView(statusWith({ folder: null, lastAttempt: null }));
    expect(view?.kind).toBe('no-folder');
  });

  it('shows a notice that cannot be closed when the folder is missing', () => {
    const view = backupNoticeView(statusWith({ lastAttempt: missingAttempt }));
    expect(view).toMatchObject({
      kind: 'folder-missing',
      tone: 'error',
      title: 'Conectá la USB.',
      detail: null,
      action: 'retry',
      isDismissible: false,
    });
  });

  it('shows an error that cannot be closed when the backup failed', () => {
    const view = backupNoticeView(statusWith({ lastAttempt: failedAttempt }));
    expect(view).toMatchObject({
      kind: 'backup-failed',
      tone: 'error',
      title: 'Disco lleno.',
      detail: null,
      action: 'retry',
      isDismissible: false,
    });
  });

  it('shows a closable warning when only the pruning failed', () => {
    const view = backupNoticeView(
      statusWith({ lastAttempt: { outcome: 'created', pruneFailed: true } }),
    );
    expect(view).toMatchObject({ kind: 'prune-failed', tone: 'warning', isDismissible: true });
  });

  it('shows nothing with the fictitious data set', () => {
    const status = statusWith({
      folder: null,
      lastBackupOn: null,
      lastAttempt: { outcome: 'disabled-fictitious' },
    });
    expect(isFictitiousBackup(status)).toBe(true);
    expect(backupNoticeView(status)).toBeNull();
  });
});

describe('attemptIsFailure', () => {
  it('flags only the attempts that the global notice already shows', () => {
    expect(attemptIsFailure(missingAttempt)).toBe(true);
    expect(attemptIsFailure(failedAttempt)).toBe(true);
    expect(attemptIsFailure({ outcome: 'already-today' })).toBe(false);
    expect(attemptIsFailure(null)).toBe(false);
  });

  it('shows each failure message only once in the notice', () => {
    for (const attempt of [missingAttempt, failedAttempt]) {
      const view = backupNoticeView(statusWith({ lastAttempt: attempt }));
      expect(view?.title).toBe(attempt.message);
      expect(view?.detail).toBeNull();
    }
  });
});

describe('visibleBackupNotice', () => {
  it('hides a dismissed reminder but never a failure', () => {
    const reminder = statusWith({ folder: null, lastAttempt: noFolderAttempt });
    const dismissed = dismissBackupNotice([], 'no-folder');
    expect(visibleBackupNotice(reminder, dismissed)).toBeNull();
    expect(visibleBackupNotice(reminder, [])?.kind).toBe('no-folder');

    const failure = statusWith({ lastAttempt: failedAttempt });
    expect(visibleBackupNotice(failure, ['backup-failed', 'folder-missing'])?.kind).toBe(
      'backup-failed',
    );
  });

  it('keeps each dismissal once and forgets only the pruning one', () => {
    const once = dismissBackupNotice(dismissBackupNotice([], 'no-folder'), 'no-folder');
    expect(once).toEqual(['no-folder']);
    expect(forgetPruneDismissal(['no-folder', 'prune-failed'])).toEqual(['no-folder']);
  });
});

describe('loadFromResult and actionMessageFromErrors', () => {
  it('turns a result into a load state', () => {
    const status = statusWith({});
    expect(loadFromResult(ok(status))).toEqual({ status: 'loaded', backup: status });
    expect(loadFromResult(fail('status-failed', 'No se pudo.'))).toEqual({
      status: 'failed',
      message: 'No se pudo.',
    });
  });

  it('falls back to its own message when the channel gives none', () => {
    expect(loadFromResult({ ok: false, errors: [] })).toEqual({
      status: 'failed',
      message: BACKUP_UNREACHABLE_MESSAGE,
    });
    expect(actionMessageFromErrors([])).toEqual({
      tone: 'error',
      text: BACKUP_UNREACHABLE_MESSAGE,
    });
  });

  it('treats a cancelled dialog as a neutral warning and the rest as errors', () => {
    expect(
      actionMessageFromErrors([{ code: 'folder-not-chosen', message: 'No se eligió.' }]),
    ).toEqual({ tone: 'warning', text: 'No se eligió.' });
    expect(actionMessageFromErrors([{ code: 'folder-is-network', message: 'Red no.' }])).toEqual({
      tone: 'error',
      text: 'Red no.',
    });
  });
});
