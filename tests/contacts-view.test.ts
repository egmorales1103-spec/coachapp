import { describe, expect, it } from 'vitest';
import { failureMessage, stageLabel } from '../src/renderer/src/contacts/contacts-view';
import { fail, ok } from '../src/shared/result';
import { CONTACT_STAGES } from '../src/shared/rules/contact';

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
