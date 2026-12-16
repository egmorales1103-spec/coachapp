import { describe, expect, it } from 'vitest';
import { BACKUP_UNREACHABLE_MESSAGE } from '../src/renderer/src/backup/backup-view';
import {
  confirmationView,
  copyDateText,
  countText,
  isOlderVersion,
  isRestoreRefusal,
  isSelectable,
  kindLabel,
  latestKnownSchemaVersion,
  listFromResult,
  problemText,
  RESTORE_FICTITIOUS_NOTE,
  RESTORE_STALL_TIMEOUT_MS,
  RESTORE_STALLED_MESSAGE,
  relativeDaysText,
  restoreMessageFromErrors,
  rowActionLabel,
  shouldForgetExternalCopy,
  UNKNOWN_DATE_TEXT,
  UNKNOWN_VALUE_TEXT,
  versionText,
  withExternalCopy,
} from '../src/renderer/src/backup/restore-view';
import type { RestoreCandidateView } from '../src/shared/restore';
import { fail, ok } from '../src/shared/result';

const TODAY = '2026-12-11';

function copyWith(overrides: Partial<RestoreCandidateView>): RestoreCandidateView {
  return {
    id: 'token-1',
    kind: 'daily',
    date: '2026-12-08',
    schemaVersion: 7,
    contactCount: 12,
    chargeCount: 30,
    problem: null,
    protection: 'this-installation',
    ...overrides,
  };
}

describe('kindLabel and problemText', () => {
  it('names every kind in Spanish', () => {
    expect(kindLabel('daily')).toBe('Diaria');
    expect(kindLabel('pre-migration')).toBe('Antes de actualizar');
    expect(kindLabel('pre-restore')).toBe('Antes de restaurar');
    expect(kindLabel('external')).toBe('Otra copia');
  });

  it('explains every problem', () => {
    expect(problemText('newer-version')).toBe('Es de una versión más nueva de la app');
    expect(problemText('unreadable')).toBe('No se puede leer');
    expect(problemText('too-large')).toBe('Es demasiado grande para abrirla');
  });
});

describe('isSelectable', () => {
  it('allows only copies without a problem', () => {
    expect(isSelectable(copyWith({}))).toBe(true);
    expect(isSelectable(copyWith({ problem: 'unreadable' }))).toBe(false);
    expect(isSelectable(copyWith({ problem: 'newer-version' }))).toBe(false);
    expect(isSelectable(copyWith({ problem: 'too-large' }))).toBe(false);
  });
});

describe('relativeDaysText', () => {
  it('counts calendar days', () => {
    expect(relativeDaysText('2026-12-11', TODAY)).toBe('hoy');
    expect(relativeDaysText('2026-12-10', TODAY)).toBe('ayer');
    expect(relativeDaysText('2026-12-08', TODAY)).toBe('hace 3 días');
    expect(relativeDaysText('2026-11-30', TODAY)).toBe('hace 11 días');
  });

  it('counts across a year change', () => {
    expect(relativeDaysText('2025-12-31', '2026-01-02')).toBe('hace 2 días');
  });

  it('returns null for a future or invalid date', () => {
    expect(relativeDaysText('2026-12-12', TODAY)).toBeNull();
    expect(relativeDaysText('no-es-fecha', TODAY)).toBeNull();
    expect(relativeDaysText('2026-02-31', TODAY)).toBeNull();
  });
});

describe('copyDateText', () => {
  it('shows the date with how long ago it was', () => {
    expect(copyDateText('2026-12-08', TODAY)).toMatch(/2026.*\(hace 3 días\)$/);
  });

  it('shows only the date when the relative time is unknown', () => {
    expect(copyDateText('2026-12-20', TODAY)).not.toContain('(');
  });

  it('says the date is unknown for an external copy', () => {
    expect(copyDateText(null, TODAY)).toBe(UNKNOWN_DATE_TEXT);
  });
});

describe('countText and versionText', () => {
  it('shows numbers, including zero, and a dash when unknown', () => {
    expect(countText(0)).toBe('0');
    expect(countText(12)).toBe('12');
    expect(countText(null)).toBe(UNKNOWN_VALUE_TEXT);
    expect(versionText(7)).toBe('7');
    expect(versionText(null)).toBe(UNKNOWN_VALUE_TEXT);
  });
});

describe('rowActionLabel', () => {
  it('names the copy so a screen reader can tell the rows apart', () => {
    expect(rowActionLabel(copyWith({}))).toMatch(/^Restaurar la copia diaria del .*2026/);
    expect(rowActionLabel(copyWith({ kind: 'external', date: null }))).toBe(
      'Restaurar la copia otra copia de fecha desconocida',
    );
  });
});

describe('latestKnownSchemaVersion and isOlderVersion', () => {
  it('uses the highest version in the list', () => {
    const copies = [
      copyWith({ id: 'a', schemaVersion: 5 }),
      copyWith({ id: 'b', schemaVersion: 7 }),
      copyWith({ id: 'c', schemaVersion: null, problem: 'unreadable' }),
    ];
    expect(latestKnownSchemaVersion(copies)).toBe(7);
    expect(isOlderVersion(copies[0] as RestoreCandidateView, 7)).toBe(true);
    expect(isOlderVersion(copies[1] as RestoreCandidateView, 7)).toBe(false);
  });

  it('knows nothing when no copy reports a version', () => {
    expect(latestKnownSchemaVersion([])).toBeNull();
    expect(latestKnownSchemaVersion([copyWith({ schemaVersion: null })])).toBeNull();
    expect(isOlderVersion(copyWith({ schemaVersion: 3 }), null)).toBe(false);
    expect(isOlderVersion(copyWith({ schemaVersion: null }), 7)).toBe(false);
  });
});

describe('withExternalCopy', () => {
  it('appends the chosen external copy without changing the listed ones', () => {
    const listed = [copyWith({ id: 'a' })];
    const external = copyWith({ id: 'b', kind: 'external', date: null });
    expect(withExternalCopy(listed, external).map((copy) => copy.id)).toEqual(['a', 'b']);
    expect(withExternalCopy(listed, null)).toEqual(listed);
    expect(listed).toHaveLength(1);
  });
});

describe('confirmationView', () => {
  it('says what is lost, what is saved first and that the app restarts', () => {
    const view = confirmationView(copyWith({}), TODAY, 7);
    expect(view.title).toMatch(/^Vas a volver tus datos a .*2026.*hace 3 días/);
    expect(view.lines).toEqual([
      'Todo lo que anotaste después de esa fecha se va a perder.',
      'Antes se guarda una copia de tus datos de hoy; la vas a ver en esta lista como «Antes de restaurar».',
      'La app se va a reiniciar.',
    ]);
  });

  it('adds the update notice only for an older version', () => {
    const older = confirmationView(copyWith({ schemaVersion: 5 }), TODAY, 7);
    expect(older.lines).toHaveLength(4);
    expect(older.lines[3]).toContain('versión anterior');
    expect(confirmationView(copyWith({ schemaVersion: 7 }), TODAY, 7).lines).toHaveLength(3);
  });

  it('does not invent a date for an external copy', () => {
    const view = confirmationView(copyWith({ kind: 'external', date: null }), TODAY, 7);
    expect(view.title).toBe('Vas a volver tus datos a esta copia, de fecha desconocida');
    expect(view.lines[0]).toContain('después de que se hizo esa copia');
  });
});

describe('restoreMessageFromErrors', () => {
  it('shows a cancelled file dialog as neutral', () => {
    expect(
      restoreMessageFromErrors([{ code: 'restore-file-not-chosen', message: 'No se eligió.' }]),
    ).toEqual({ tone: 'neutral', text: 'No se eligió.' });
  });

  it('shows other refusals as errors with the channel message', () => {
    expect(
      restoreMessageFromErrors([{ code: 'restore-copy-invalid', message: 'Copia inválida.' }]),
    ).toEqual({ tone: 'error', text: 'Copia inválida.' });
  });

  it('falls back to the unreachable message with no errors', () => {
    expect(restoreMessageFromErrors([])).toEqual({
      tone: 'error',
      text: BACKUP_UNREACHABLE_MESSAGE,
    });
  });
});

describe('isRestoreRefusal and shouldForgetExternalCopy', () => {
  it('recognizes only restore codes as a refusal', () => {
    expect(isRestoreRefusal([{ code: 'restore-failed', message: 'x' }])).toBe(true);
    expect(isRestoreRefusal([{ code: 'restore-id-invalid', message: 'x' }])).toBe(true);
    expect(isRestoreRefusal([{ code: 'backup-failed', message: 'x' }])).toBe(false);
    expect(isRestoreRefusal([])).toBe(false);
  });

  it('forgets the external copy only when its token is gone', () => {
    expect(shouldForgetExternalCopy([{ code: 'restore-id-invalid', message: 'x' }])).toBe(true);
    expect(shouldForgetExternalCopy([{ code: 'restore-copy-not-found', message: 'x' }])).toBe(true);
    expect(shouldForgetExternalCopy([{ code: 'restore-copy-invalid', message: 'x' }])).toBe(false);
  });
});

describe('stall and fictitious texts', () => {
  it('waits 8 seconds before giving up on a lost response', () => {
    expect(RESTORE_STALL_TIMEOUT_MS).toBe(8000);
  });

  it('does not promise a pre-restore copy when no answer arrived', () => {
    expect(RESTORE_STALLED_MESSAGE).not.toMatch(/Antes de restaurar|copia/i);
  });

  it('says restoring is not possible with fictitious data', () => {
    expect(RESTORE_FICTITIOUS_NOTE).toBe('Con datos ficticios no se restaura.');
  });
});

describe('listFromResult', () => {
  it('loads the copies or reports the channel message', () => {
    const copies = [copyWith({})];
    expect(listFromResult(ok(copies))).toEqual({ status: 'loaded', copies });
    expect(listFromResult(fail('restore-failed', 'No se pudo leer.'))).toEqual({
      status: 'failed',
      message: 'No se pudo leer.',
    });
  });
});
