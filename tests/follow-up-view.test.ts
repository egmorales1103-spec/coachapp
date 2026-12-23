import { describe, expect, it } from 'vitest';
import {
  EMPTY_FOLLOW_UP_FORM,
  FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE,
  FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE,
  followUpDraftFrom,
  followUpFeedbackFromErrors,
  followUpFieldOfErrorCode,
  followUpFormValuesFrom,
  followUpLoadFailureMessage,
  formatFollowUpDate,
  HEALTH_DATA_NOTICE,
  INCOMPLETE_DUE_ON_MESSAGE,
  incompleteDueOnError,
  NO_DUE_DATE_LABEL,
  NOTE_MAX_LENGTH,
} from '../src/renderer/src/contacts/follow-up-view';
import type { PendingFollowUp } from '../src/shared/follow-up';
import type { IsoDate } from '../src/shared/rules/date';

const pendingCall: PendingFollowUp = {
  id: 7,
  contact_id: 3,
  due_on: '2026-12-05' as IsoDate,
  note: 'Llamar para hablar del plan',
  done_on: null,
  overdue: false,
};

describe('formatFollowUpDate', () => {
  it('usa el formato de la guía o «Sin fecha»', () => {
    expect(formatFollowUpDate('2026-12-05')).toBe('5 dic 2026');
    expect(formatFollowUpDate(null)).toBe(NO_DUE_DATE_LABEL);
  });

  it('muestra el mismo día en cualquier zona horaria', () => {
    const before = process.env.TZ;
    try {
      for (const zone of ['America/Costa_Rica', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = zone;
        expect(formatFollowUpDate('2026-12-05')).toBe('5 dic 2026');
        expect(formatFollowUpDate('2027-01-01')).toBe('1 ene 2027');
      }
    } finally {
      process.env.TZ = before;
    }
  });
});

describe('formulario de seguimiento', () => {
  it('precarga el pendiente al cambiar', () => {
    expect(followUpFormValuesFrom(pendingCall)).toEqual({
      dueOn: '2026-12-05',
      note: 'Llamar para hablar del plan',
    });
    expect(followUpFormValuesFrom({ ...pendingCall, due_on: null }).dueOn).toBe('');
  });

  it('envía null sin fecha y la nota tal como se escribió', () => {
    expect(followUpDraftFrom(EMPTY_FOLLOW_UP_FORM)).toEqual({ dueOn: null, note: '' });
    expect(followUpDraftFrom({ dueOn: '2026-12-05', note: ' Enviar rutina\n' })).toEqual({
      dueOn: '2026-12-05',
      note: ' Enviar rutina\n',
    });
  });

  it('limita la nota a la regla del canal y avisa sobre datos de salud', () => {
    expect(NOTE_MAX_LENGTH).toBe(200);
    expect(HEALTH_DATA_NOTICE).toBe('Ojo: los datos de salud tienen protección especial por ley.');
  });
});

describe('incompleteDueOnError', () => {
  it('pide completar una fecha escrita a medias', () => {
    expect(incompleteDueOnError({ value: '', isIncomplete: true })).toBe(
      'Completá la fecha o dejala vacía.',
    );
    expect(INCOMPLETE_DUE_ON_MESSAGE).toBe('Completá la fecha o dejala vacía.');
  });

  it('deja pasar una fecha vacía o completa', () => {
    expect(incompleteDueOnError({ value: '', isIncomplete: false })).toBeNull();
    expect(incompleteDueOnError({ value: '2026-12-05', isIncomplete: false })).toBeNull();
  });
});

describe('followUpFieldOfErrorCode', () => {
  it.each([
    ['follow-up-date-invalid', 'dueOn'],
    ['follow-up-date-out-of-range', 'dueOn'],
    ['follow-up-note-empty', 'note'],
    ['follow-up-note-not-text', 'note'],
    ['follow-up-note-too-long', 'note'],
    ['follow-up-note-invalid-characters', 'note'],
    ['follow-up-no-pending', null],
    ['follow-up-save-failed', null],
    ['follow-up-not-object', null],
    ['contact-not-found', null],
    ['contact-id-invalid', null],
    ['clock-invalid', null],
  ])('%s va a %s', (code, field) => {
    expect(followUpFieldOfErrorCode(code)).toBe(field);
  });
});

describe('followUpFeedbackFromErrors', () => {
  it('pone el error de nota debajo de la nota y no muestra aviso general', () => {
    expect(
      followUpFeedbackFromErrors([{ code: 'follow-up-note-empty', message: 'Escribí una nota.' }]),
    ).toEqual({
      fieldErrors: { note: 'Escribí una nota.' },
      formError: null,
      pendingChanged: false,
    });
  });

  it('pone el error de fecha debajo de la fecha', () => {
    expect(
      followUpFeedbackFromErrors([{ code: 'follow-up-date-invalid', message: 'Fecha mala.' }])
        .fieldErrors,
    ).toEqual({ dueOn: 'Fecha mala.' });
  });

  it('muestra arriba del formulario los errores que no son de un campo', () => {
    expect(
      followUpFeedbackFromErrors([{ code: 'follow-up-save-failed', message: 'Sin disco.' }]),
    ).toEqual({ fieldErrors: {}, formError: 'Sin disco.', pendingChanged: false });
  });

  it('pide recargar si el pendiente ya no existe', () => {
    const feedback = followUpFeedbackFromErrors([
      { code: 'follow-up-no-pending', message: 'Ya no hay pendiente.' },
    ]);
    expect(feedback.pendingChanged).toBe(true);
    expect(feedback.formError).toBe('Ya no hay pendiente.');
  });

  it('sin errores usa el mensaje genérico', () => {
    expect(followUpFeedbackFromErrors([]).formError).toBe(FOLLOW_UP_SAVE_UNEXPECTED_MESSAGE);
  });
});

describe('followUpLoadFailureMessage', () => {
  it('usa el mensaje del canal o el genérico', () => {
    expect(followUpLoadFailureMessage([{ code: 'follow-up-load-failed', message: 'Falló.' }])).toBe(
      'Falló.',
    );
    expect(followUpLoadFailureMessage([])).toBe(FOLLOW_UP_LOAD_UNEXPECTED_MESSAGE);
  });
});
