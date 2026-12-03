import { describe, expect, it } from 'vitest';
import {
  type ContactFormFeedback,
  contactCountLabel,
  contactDraftFrom,
  contactFormValuesFrom,
  DETAIL_UNEXPECTED_MESSAGE,
  detailLoadFailure,
  EMPTY_CONTACT_FORM,
  failureMessage,
  feedbackFromErrors,
  fieldOfErrorCode,
  fieldToFocusAfterSave,
  formatCreatedOn,
  formatPhone,
  initialOf,
  NAME_HINT,
  NO_FEEDBACK,
  NO_ORIGIN_LABEL,
  ORIGIN_OPTIONS,
  originFromOptionValue,
  originLabel,
  stageLabel,
  stageTone,
} from '../src/renderer/src/contacts/contacts-view';
import { type Contact, DUPLICATE_PHONE_CODE, duplicatePhone } from '../src/shared/contact';
import { fail, ok, type Result } from '../src/shared/result';
import {
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_ORIGINS,
  CONTACT_STAGES,
  normalizePhone,
  validateContactInput,
} from '../src/shared/rules/contact';

const errorsOf = (result: Result<unknown>) => (result.ok ? [] : result.errors);

describe('contactCountLabel', () => {
  it('dice «Sin contactos» cuando no hay ninguno', () => {
    expect(contactCountLabel(0)).toBe('Sin contactos');
  });

  it('usa singular y plural', () => {
    expect(contactCountLabel(1)).toBe('1 contacto');
    expect(contactCountLabel(7)).toBe('7 contactos');
  });

  it('separa los miles como en Costa Rica', () => {
    expect(contactCountLabel(1250)).toMatch(/^1\s250 contactos$/);
  });
});

describe('initialOf', () => {
  it('toma la primera letra en mayúscula, con tilde', () => {
    expect(initialOf('ángela Mora')).toBe('Á');
  });

  it('ignora los espacios del borde', () => {
    expect(initialOf('  diego')).toBe('D');
  });

  it('no parte un emoji ni falla con texto vacío', () => {
    expect(initialOf('😀 Ana')).toBe('😀');
    expect(initialOf('')).toBe('');
  });
});

describe('stageTone', () => {
  it('destaca solo a los clientes, sin agregar color', () => {
    expect(stageTone('cliente')).toBe('emphasis');
    for (const stage of CONTACT_STAGES.filter((stage) => stage !== 'cliente')) {
      expect(stageTone(stage)).toBe('neutral');
    }
  });
});

describe('NAME_HINT', () => {
  it('usa el mismo máximo que la regla del nombre', () => {
    expect(NAME_HINT).toContain(`${CONTACT_NAME_MAX_LENGTH} caracteres`);
  });
});

describe('stageLabel', () => {
  it('muestra el lead como «Lead»', () => {
    expect(stageLabel('lead')).toBe('Lead');
  });

  it('tiene un texto legible para cada etapa, sin guiones bajos', () => {
    for (const stage of CONTACT_STAGES) {
      expect(stageLabel(stage)).not.toMatch(/_/);
      expect(stageLabel(stage).length).toBeGreaterThan(0);
    }
  });
});

describe('failureMessage', () => {
  it('no devuelve mensaje cuando el canal tuvo éxito', () => {
    expect(failureMessage(ok(1), 'respaldo')).toBeNull();
  });

  it('devuelve el mensaje que trae el canal', () => {
    expect(failureMessage(fail('name-empty', 'Escribí el nombre del contacto.'), 'respaldo')).toBe(
      'Escribí el nombre del contacto.',
    );
  });

  it('usa el respaldo si el canal falló sin errores', () => {
    expect(failureMessage({ ok: false, errors: [] }, 'respaldo')).toBe('respaldo');
  });
});

describe('originLabel y ORIGIN_OPTIONS', () => {
  it('tiene una etiqueta en español para cada origen', () => {
    expect(CONTACT_ORIGINS.map(originLabel)).toEqual([
      'Instagram',
      'Facebook',
      'TikTok',
      'WhatsApp',
      'Referido',
      'Gimnasio',
      'Otro',
    ]);
  });

  it('empieza con «Sin origen» y sigue con cada origen, sin opciones vacías', () => {
    expect(ORIGIN_OPTIONS[0]).toEqual({ value: '', label: NO_ORIGIN_LABEL });
    expect(ORIGIN_OPTIONS.slice(1).map((option) => option.value)).toEqual([...CONTACT_ORIGINS]);
    for (const option of ORIGIN_OPTIONS) expect(option.label.length).toBeGreaterThan(0);
  });
});

describe('originFromOptionValue', () => {
  it('acepta los orígenes de la lista', () => {
    expect(originFromOptionValue('instagram')).toBe('instagram');
  });

  it('trata la opción vacía y cualquier valor fuera de la lista como sin origen', () => {
    expect(originFromOptionValue('')).toBe('');
    expect(originFromOptionValue('Instagram')).toBe('');
    expect(originFromOptionValue('linkedin')).toBe('');
  });
});

describe('formatPhone', () => {
  it('agrupa los números de Costa Rica en dos bloques de cuatro, sin el código', () => {
    expect(formatPhone('+50688341201')).toBe('8834 1201');
  });

  it('muestra los internacionales tal como se guardaron', () => {
    expect(formatPhone('+13055550142')).toBe('+13055550142');
    expect(formatPhone('+5068834120')).toBe('+5068834120');
  });

  it('no muestra nada sin teléfono', () => {
    expect(formatPhone(null)).toBe('');
  });

  it('muestra en la lista lo que el canal guarda a partir de lo escrito', () => {
    const stored = (typed: string) => {
      const result = normalizePhone(typed);
      return result.ok ? result.value : null;
    };
    expect(formatPhone(stored('8834-1201'))).toBe('8834 1201');
    expect(formatPhone(stored('+1 305 555 0142'))).toBe('+13055550142');
  });
});

describe('contactDraftFrom', () => {
  it('manda siempre los tres campos, con el origen vacío como null', () => {
    expect(contactDraftFrom({ name: 'Ana Pérez', phone: '', origin: '' }, false)).toEqual({
      name: 'Ana Pérez',
      phone: '',
      origin: null,
    });
  });

  it('manda lo escrito sin cambiarlo, para que el canal lo valide', () => {
    expect(
      contactDraftFrom({ name: ' Ana Pérez ', phone: '8834-1201', origin: 'instagram' }, false),
    ).toEqual({ name: ' Ana Pérez ', phone: '8834-1201', origin: 'instagram' });
  });

  it('confirma el duplicado solo cuando se pide', () => {
    expect(contactDraftFrom(EMPTY_CONTACT_FORM, false)).not.toHaveProperty('confirmDuplicate');
    expect(contactDraftFrom(EMPTY_CONTACT_FORM, true)).toHaveProperty('confirmDuplicate', true);
  });

  it('arma una entrada que el canal acepta', () => {
    const draft = contactDraftFrom(
      { name: 'Ana Pérez', phone: '8834-1201', origin: 'tiktok' },
      false,
    );
    expect(validateContactInput(draft)).toEqual(
      ok({ name: 'Ana Pérez', phone: '+50688341201', origin: 'tiktok' }),
    );
  });
});

describe('fieldOfErrorCode', () => {
  it.each([
    ['name-empty', 'name'],
    ['name-too-long', 'name'],
    ['phone-invalid-characters', 'phone'],
    ['phone-invalid-length', 'phone'],
    ['origin-invalid', 'origin'],
  ])('muestra %s en el campo %s', (code, field) => {
    expect(fieldOfErrorCode(code)).toBe(field);
  });

  it.each(['contact-save-failed', 'contact-not-object', DUPLICATE_PHONE_CODE, 'phonebook', ''])(
    'deja %s fuera de los campos',
    (code) => {
      expect(fieldOfErrorCode(code)).toBeNull();
    },
  );
});

describe('feedbackFromErrors', () => {
  it('pone el error del nombre debajo del nombre', () => {
    const errors = errorsOf(validateContactInput({ name: '   ', phone: '8834-1201' }));
    expect(feedbackFromErrors(errors, 'respaldo')).toEqual({
      fieldErrors: { name: 'Escribí el nombre del contacto.' },
      formError: null,
      duplicateWarning: null,
    });
  });

  it('pone el error del teléfono debajo del teléfono, con el mensaje del canal', () => {
    for (const phone of ['88AB1201', '8834120']) {
      const errors = errorsOf(validateContactInput({ name: 'Ana', phone }));
      const feedback = feedbackFromErrors(errors, 'respaldo');
      expect(feedback.fieldErrors.phone).toBe(errors[0]?.message);
      expect(feedback.formError).toBeNull();
    }
  });

  it('muestra el aviso de duplicado sin marcar el campo como error', () => {
    const feedback = feedbackFromErrors(errorsOf(duplicatePhone(4)), 'respaldo');
    expect(feedback.duplicateWarning).toMatch(/guardarlo igual/);
    expect(feedback.fieldErrors).toEqual({});
    expect(feedback.formError).toBeNull();
  });

  it('no trata como duplicado un error con el código pero sin contacto existente', () => {
    const feedback = feedbackFromErrors(
      [{ code: DUPLICATE_PHONE_CODE, message: 'Repetido' }],
      'respaldo',
    );
    expect(feedback.duplicateWarning).toBeNull();
    expect(feedback.formError).toBe('Repetido');
  });

  it('pone arriba del formulario el error de guardado del canal', () => {
    const feedback = feedbackFromErrors(
      [{ code: 'contact-save-failed', message: 'No se pudo guardar el contacto.' }],
      'respaldo',
    );
    expect(feedback).toEqual({
      fieldErrors: {},
      formError: 'No se pudo guardar el contacto.',
      duplicateWarning: null,
    });
  });

  it('usa el respaldo si el canal falló sin errores', () => {
    expect(feedbackFromErrors([], 'respaldo').formError).toBe('respaldo');
  });
});

describe('fieldToFocusAfterSave', () => {
  it('vuelve al nombre si se guardó bien', () => {
    expect(fieldToFocusAfterSave(NO_FEEDBACK)).toBe('name');
  });

  it('vuelve al nombre con un error general o con el aviso de duplicado', () => {
    expect(fieldToFocusAfterSave({ ...NO_FEEDBACK, formError: 'Falló' })).toBe('name');
    expect(fieldToFocusAfterSave(feedbackFromErrors(errorsOf(duplicatePhone(4)), 'r'))).toBe(
      'name',
    );
  });

  it('va al primer campo con error, en el orden nombre, teléfono, origen', () => {
    const withErrors = (fieldErrors: ContactFormFeedback['fieldErrors']) => ({
      ...NO_FEEDBACK,
      fieldErrors,
    });
    expect(fieldToFocusAfterSave(withErrors({ phone: 'x' }))).toBe('phone');
    expect(fieldToFocusAfterSave(withErrors({ origin: 'x' }))).toBe('origin');
    expect(fieldToFocusAfterSave(withErrors({ origin: 'x', phone: 'x' }))).toBe('phone');
    expect(fieldToFocusAfterSave(withErrors({ origin: 'x', name: 'x' }))).toBe('name');
  });
});

const storedContact = (overrides: Partial<Contact>): Contact => ({
  id: 7,
  name: 'Ana Pérez',
  stage: 'negociando',
  created_on: '2026-12-01',
  phone: '+50688341201',
  origin: 'instagram',
  ...overrides,
});

describe('contactFormValuesFrom', () => {
  it('precarga el teléfono local con el formato de la lista', () => {
    expect(contactFormValuesFrom(storedContact({}))).toEqual({
      name: 'Ana Pérez',
      phone: '8834 1201',
      origin: 'instagram',
    });
  });

  it('precarga el internacional tal como se guardó', () => {
    expect(contactFormValuesFrom(storedContact({ phone: '+13055550142' })).phone).toBe(
      '+13055550142',
    );
  });

  it('deja vacíos el teléfono y el origen que no hay', () => {
    expect(contactFormValuesFrom(storedContact({ phone: null, origin: null }))).toEqual({
      name: 'Ana Pérez',
      phone: '',
      origin: '',
    });
  });

  it('al guardar sin cambios manda los tres campos y el canal recibe el mismo teléfono', () => {
    for (const phone of ['+50688341201', '+13055550142', null]) {
      const contact = storedContact({ phone, origin: phone === null ? null : 'referido' });
      const draft = contactDraftFrom(contactFormValuesFrom(contact), false);
      expect(Object.keys(draft).sort()).toEqual(['name', 'origin', 'phone']);
      const validated = validateContactInput(draft);
      expect(validated.ok && validated.value).toEqual({
        name: contact.name,
        phone: contact.phone,
        origin: contact.origin,
      });
    }
  });
});

describe('formatCreatedOn', () => {
  it('usa el formato de la guía', () => {
    expect(formatCreatedOn('2026-12-01')).toBe('1 dic 2026');
    expect(formatCreatedOn('2028-02-29')).toBe('29 feb 2028');
  });

  it('muestra el mismo día en cualquier zona horaria', () => {
    const before = process.env.TZ;
    try {
      for (const zone of ['America/Costa_Rica', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        process.env.TZ = zone;
        expect(formatCreatedOn('2026-12-01')).toBe('1 dic 2026');
        expect(formatCreatedOn('2027-01-01')).toBe('1 ene 2027');
      }
    } finally {
      process.env.TZ = before;
    }
  });

  it('devuelve tal cual una fecha que no se puede leer', () => {
    expect(formatCreatedOn('2026-13-01')).toBe('2026-13-01');
    expect(formatCreatedOn('')).toBe('');
  });
});

describe('detailLoadFailure', () => {
  it('no ofrece reintentar si el contacto no existe o el identificador no sirve', () => {
    expect(
      detailLoadFailure([{ code: 'contact-not-found', message: 'No se encontró el contacto.' }]),
    ).toEqual({
      message: 'No se encontró el contacto.',
      canRetry: false,
    });
    expect(detailLoadFailure([{ code: 'contact-id-invalid', message: 'Inválido' }]).canRetry).toBe(
      false,
    );
  });

  it('ofrece reintentar si la base falló al leer', () => {
    expect(
      detailLoadFailure([{ code: 'contact-load-failed', message: 'No se pudo cargar' }]),
    ).toEqual({
      message: 'No se pudo cargar',
      canRetry: true,
    });
  });

  it('usa el mensaje genérico si el canal falló sin errores', () => {
    expect(detailLoadFailure([])).toEqual({ message: DETAIL_UNEXPECTED_MESSAGE, canRetry: true });
  });
});
