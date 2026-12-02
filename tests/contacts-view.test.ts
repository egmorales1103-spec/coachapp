import { describe, expect, it } from 'vitest';
import {
  contactCountLabel,
  failureMessage,
  initialOf,
  NAME_HINT,
  stageLabel,
  stageTone,
} from '../src/renderer/src/contacts/contacts-view';
import { fail, ok } from '../src/shared/result';
import { CONTACT_NAME_MAX_LENGTH, CONTACT_STAGES } from '../src/shared/rules/contact';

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
