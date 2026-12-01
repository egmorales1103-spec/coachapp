import { describe, expect, it } from 'vitest';
import { CONTACT_NAME_MAX_LENGTH, CONTACT_STAGES, validateContactName } from '../src/shared/rules';

const errorCodeOf = (input: unknown) => {
  const result = validateContactName(input);
  return result.ok ? null : result.errors[0]?.code;
};

describe('validateContactName', () => {
  it('quita los espacios de los bordes y conserva el resto', () => {
    expect(validateContactName('  Ana  ')).toEqual({ ok: true, value: 'Ana' });
    expect(validateContactName('Ana  Pérez')).toEqual({ ok: true, value: 'Ana  Pérez' });
  });

  it('acepta justo el largo máximo, también con emojis', () => {
    expect(validateContactName('a'.repeat(CONTACT_NAME_MAX_LENGTH)).ok).toBe(true);
    expect(validateContactName('😀'.repeat(CONTACT_NAME_MAX_LENGTH)).ok).toBe(true);
  });

  it('no cambia el resultado al validar dos veces', () => {
    const first = validateContactName('  Ana  ');
    if (!first.ok) throw new Error('se esperaba un nombre válido');
    expect(validateContactName(first.value)).toEqual(first);
  });

  it.each([
    ['undefined', undefined, 'name-not-text'],
    ['null', null, 'name-not-text'],
    ['número', 5, 'name-not-text'],
    ['objeto', {}, 'name-not-text'],
    ['arreglo', [], 'name-not-text'],
    ['vacío', '', 'name-empty'],
    ['solo espacios', '   ', 'name-empty'],
    ['espacio de ancho cero', '​', 'name-empty'],
    ['carácter de relleno hangul', 'ㅤ', 'name-empty'],
    ['braille en blanco', '⠀', 'name-empty'],
    ['relleno hangul de ancho medio', 'ﾠ', 'name-empty'],
    ['espacio de no separación e ideográfico', ' 　', 'name-empty'],
    ['más del máximo', 'a'.repeat(CONTACT_NAME_MAX_LENGTH + 1), 'name-too-long'],
    ['más del máximo en emojis', '😀'.repeat(CONTACT_NAME_MAX_LENGTH + 1), 'name-too-long'],
    ['salto de línea interno', 'Ana\nPérez', 'name-invalid-characters'],
    ['carácter nulo interno', 'A\u0000B', 'name-invalid-characters'],
  ])('rechaza %s', (_label, input, code) => {
    expect(errorCodeOf(input)).toBe(code);
  });

  it('los mensajes están en español y nunca repiten el nombre recibido', () => {
    const inputs = [
      `Secreta\n${'x'.repeat(CONTACT_NAME_MAX_LENGTH)}`,
      'Secreta'.repeat(30),
      'Secreta\u0000X',
      '',
    ];
    for (const input of inputs) {
      const result = validateContactName(input);
      if (result.ok) throw new Error('se esperaba un error');
      for (const error of result.errors) {
        expect(error.message).not.toContain('Secreta');
        expect(error.message.length).toBeGreaterThan(0);
      }
    }
  });

  it('el mensaje de largo usa el máximo definido', () => {
    const result = validateContactName('a'.repeat(CONTACT_NAME_MAX_LENGTH + 1));
    if (result.ok) throw new Error('se esperaba un error');
    expect(result.errors[0]?.message).toContain(String(CONTACT_NAME_MAX_LENGTH));
  });
});

describe('etapas de contacto', () => {
  it('son las seis de la ficha, en orden', () => {
    expect([...CONTACT_STAGES]).toEqual([
      'lead',
      'contactado',
      'negociando',
      'cliente',
      'ex_cliente',
      'perdido',
    ]);
  });
});
