import { describe, expect, it } from 'vitest';
import { CONTACT_ORIGINS as MIGRATION_002_ORIGINS } from '../src/main/db/migrations/002-contact-details';
import {
  CONTACT_NAME_INPUT_MAX_LENGTH,
  CONTACT_NAME_MAX_LENGTH,
  CONTACT_ORIGINS,
  CONTACT_STAGES,
  normalizePhone,
  PHONE_INPUT_MAX_LENGTH,
  validateContactInput,
  validateContactName,
  validateOrigin,
  validatePlanName,
} from '../src/shared/rules';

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
    ['solo un unidor de grafemas', '͏', 'name-empty'],
    ['solo un selector de variante', '️', 'name-empty'],
    ['varios selectores de variante seguidos', '︀️︎', 'name-empty'],
    ['unidor de grafemas mezclado con espacios', ' ͏ ️ ', 'name-empty'],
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

  it.each([
    ['con tilde', 'José'],
    ['con eñe', 'Ñoño'],
    ['con marcas combinantes reales del devanagari', 'अमित'],
    ['con emoji', '😀 Ana'],
  ])('acepta un nombre %s sin cambiar sus caracteres', (_label, name) => {
    expect(validateContactName(name)).toEqual({ ok: true, value: name });
  });

  it('acepta un emoji con selector de variante detrás, porque la letra lo hace visible', () => {
    const name = 'Ana ❤️';
    expect(validateContactName(name)).toEqual({ ok: true, value: name });
  });

  it('guarda tal cual una marca invisible en medio de letras (decisión 5)', () => {
    const name = 'José͏ Pérez';
    expect(validateContactName(name)).toEqual({ ok: true, value: name });
  });

  it('normaliza en NFC, como ya hace el nombre del plan', () => {
    const descomposto = 'José';
    expect(validateContactName(descomposto)).toEqual({ ok: true, value: 'José' });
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

const NBSP = ' ';
const THIN_SPACE = ' ';

describe('normalizePhone', () => {
  it.each([
    ['con espacio', '8888 8888', '+50688888888'],
    ['con guion', '8888-8888', '+50688888888'],
    ['con paréntesis', '(8888) 8888', '+50688888888'],
    ['solo dígitos', '88888888', '+50688888888'],
    ['con puntos', '8888.8888', '+50688888888'],
    ['con espacio de no separación', `8888${NBSP}8888`, '+50688888888'],
    ['con espacio fino', `8888${THIN_SPACE}8888`, '+50688888888'],
    ['con marcas invisibles de dirección', '‪8888 8888‬', '+50688888888'],
    ['con guion de no separación', '8888‑8888', '+50688888888'],
    ['de Estados Unidos', '+1 555 123 4567', '+15551234567'],
    ['con prefijo 00', '00506 8888 8888', '+50688888888'],
    ['local de 8 dígitos que empieza con 506', '5068 1234', '+50650681234'],
    ['con + y el mínimo de 8 dígitos', '+12345678', '+12345678'],
    ['con + y el máximo de 15 dígitos', '+123456789012345', '+123456789012345'],
    ['con 00 y el máximo de 15 dígitos', '00123456789012345', '+123456789012345'],
    ['con blancos en los bordes', '  8888 8888\n', '+50688888888'],
  ])('acepta un teléfono %s', (_label, input, expected) => {
    expect(normalizePhone(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['vacío', ''],
    ['solo espacios', '   '],
    ['espacio de no separación', NBSP],
    ['espacio de ancho cero', '​'],
    ['relleno hangul', 'ㅤ'],
  ])('sin teléfono: %s da null', (_label, input) => {
    expect(normalizePhone(input)).toEqual({ ok: true, value: null });
  });

  it.each([
    ['con letras', '8888-ABCD', 'phone-invalid-characters'],
    ['con 7 dígitos sin +', '8888888', 'phone-invalid-length'],
    ['con 9 dígitos sin +', '888888888', 'phone-invalid-length'],
    ['con 15 dígitos sin + ni 00', '506888888881234', 'phone-invalid-length'],
    ['con + y 7 dígitos', '+1234567', 'phone-invalid-length'],
    ['con + y 16 dígitos', '+1234567890123456', 'phone-invalid-length'],
    ['con 00 y 16 dígitos', '001234567890123456', 'phone-invalid-length'],
    ['con 00 y 7 dígitos', '001234567', 'phone-invalid-length'],
    ['con dos +', '++50688888888', 'phone-invalid-characters'],
    ['con + en medio', '506+88888888', 'phone-invalid-characters'],
    ['con + al final', '88888888+', 'phone-invalid-characters'],
    ['con dígitos arábigos', '٨٨٨٨٨٨٨٨', 'phone-invalid-characters'],
    ['con dígitos de ancho completo', '８８８８８８８８', 'phone-invalid-characters'],
    ['con barra entre dos números', '8888 8888 / 7777 7777', 'phone-invalid-characters'],
    ['de 50 dígitos', '8'.repeat(50), 'phone-invalid-length'],
    ['de 51 caracteres con +', `+${'8'.repeat(50)}`, 'phone-too-long'],
    ['de Costa Rica con + y 7 dígitos locales', '+506 8888 888', 'phone-invalid-local-length'],
    ['de Costa Rica con 00 y 7 dígitos locales', '00506 8888 888', 'phone-invalid-local-length'],
    ['de Costa Rica con + y 9 dígitos locales', '+506 8888 88888', 'phone-invalid-local-length'],
    ['de Costa Rica con + y solo el código', '+506', 'phone-invalid-local-length'],
    ['de Costa Rica con 506 pero sin +', '50688888888', 'phone-invalid-length'],
    ['solo +', '+', 'phone-invalid-length'],
    ['solo separadores', '( - )', 'phone-invalid-length'],
    ['con código de país que empieza con 0', '+0506 8888 8888', 'phone-invalid-country-code'],
    ['con 000', '000506 8888 8888', 'phone-invalid-country-code'],
    ['número en vez de texto', 12345678, 'phone-not-text'],
    ['objeto', {}, 'phone-not-text'],
  ])('rechaza un teléfono %s', (_label, input, code) => {
    const result = normalizePhone(input);
    expect(result.ok ? null : result.errors[0]?.code).toBe(code);
  });

  it('nunca guarda más de 16 caracteres', () => {
    const inputs = ['+123456789012345', '00123456789012345', '8888 8888', `+${'9'.repeat(16)}`];
    for (const input of inputs) {
      const result = normalizePhone(input);
      if (result.ok && result.value !== null) {
        expect(result.value.length).toBeLessThanOrEqual(16);
      }
    }
  });

  it('no cambia el resultado al normalizar dos veces', () => {
    const first = normalizePhone('00506 8888-8888');
    if (!first.ok) throw new Error('se esperaba un teléfono válido');
    expect(normalizePhone(first.value)).toEqual(first);
  });

  it('los mensajes de error nunca repiten los dígitos recibidos', () => {
    const inputs = [
      '9876543',
      '987654321',
      '+9876543',
      'A9876543',
      '+98765432109876543',
      '+0987654321',
      '+5069876543',
      `+${'9876'.repeat(20)}`,
    ];
    for (const input of inputs) {
      const result = normalizePhone(input);
      if (result.ok) throw new Error('se esperaba un error');
      for (const error of result.errors) {
        expect(error.message).not.toMatch(/9876/);
        expect(error.message.length).toBeGreaterThan(0);
      }
    }
  });
});

const elapsedMilliseconds = (action: () => void) => {
  const start = performance.now();
  action();
  return performance.now() - start;
};

describe('protección contra entradas enormes', () => {
  const hugeBlankRun = `8${' '.repeat(80_000)}8`;

  it('normalizePhone rechaza 80 000 blancos en menos de 50 ms', () => {
    let code: string | undefined;
    const elapsed = elapsedMilliseconds(() => {
      const result = normalizePhone(hugeBlankRun);
      code = result.ok ? undefined : result.errors[0]?.code;
    });
    expect(code).toBe('phone-too-long');
    expect(elapsed).toBeLessThan(50);
  });

  it('validateContactName rechaza 80 000 blancos en menos de 50 ms', () => {
    let code: string | undefined;
    const elapsed = elapsedMilliseconds(() => {
      const result = validateContactName(hugeBlankRun);
      code = result.ok ? undefined : result.errors[0]?.code;
    });
    expect(code).toBe('name-input-too-long');
    expect(elapsed).toBeLessThan(50);
  });

  it('acepta un teléfono justo en el largo máximo de entrada', () => {
    const input = `8888${' '.repeat(PHONE_INPUT_MAX_LENGTH - 8)}8888`;
    expect(input).toHaveLength(PHONE_INPUT_MAX_LENGTH);
    expect(normalizePhone(input)).toEqual({ ok: true, value: '+50688888888' });
  });

  it('rechaza un teléfono un carácter más largo que el máximo de entrada', () => {
    const input = `8888${' '.repeat(PHONE_INPUT_MAX_LENGTH - 7)}8888`;
    const result = normalizePhone(input);
    expect(result.ok ? null : result.errors[0]?.code).toBe('phone-too-long');
  });

  it('acepta un nombre con blancos justo en el largo máximo de entrada', () => {
    const input = `Ana${' '.repeat(CONTACT_NAME_INPUT_MAX_LENGTH - 3)}`;
    expect(input).toHaveLength(CONTACT_NAME_INPUT_MAX_LENGTH);
    expect(validateContactName(input)).toEqual({ ok: true, value: 'Ana' });
  });

  it('rechaza un nombre un carácter más largo que el máximo de entrada sin repetirlo', () => {
    const result = validateContactName(`Secreta${' '.repeat(CONTACT_NAME_INPUT_MAX_LENGTH - 6)}`);
    if (result.ok) throw new Error('se esperaba un error');
    expect(result.errors[0]?.code).toBe('name-input-too-long');
    expect(result.errors[0]?.message).not.toContain('Secreta');
  });
});

describe('orígenes de contacto', () => {
  it('coinciden en valores y orden con la migración 002', () => {
    expect([...CONTACT_ORIGINS]).toEqual([...MIGRATION_002_ORIGINS]);
  });

  it.each(CONTACT_ORIGINS.map((origin) => [origin]))('acepta %s', (origin) => {
    expect(validateOrigin(origin)).toEqual({ ok: true, value: origin });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['vacío', ''],
  ])('sin origen: %s da null', (_label, input) => {
    expect(validateOrigin(input)).toEqual({ ok: true, value: null });
  });

  it.each([
    ['con mayúscula', 'Instagram', 'origin-invalid'],
    ['fuera de la lista', 'otro texto', 'origin-invalid'],
    ['con blancos en los bordes', ' instagram ', 'origin-invalid'],
    ['solo espacios', '   ', 'origin-invalid'],
    ['número', 3, 'origin-not-text'],
    ['arreglo', ['instagram'], 'origin-not-text'],
  ])('rechaza un origen %s', (_label, input, code) => {
    const result = validateOrigin(input);
    expect(result.ok ? null : result.errors[0]?.code).toBe(code);
  });
});

describe('validateContactInput', () => {
  it('normaliza un contacto completo', () => {
    expect(
      validateContactInput({ name: '  Ana  ', phone: '8888-8888', origin: 'instagram' }),
    ).toEqual({ ok: true, value: { name: 'Ana', phone: '+50688888888', origin: 'instagram' } });
  });

  it('acepta solo el nombre', () => {
    expect(validateContactInput({ name: 'Ana' })).toEqual({
      ok: true,
      value: { name: 'Ana', phone: null, origin: null },
    });
  });

  it('ignora campos que no son suyos', () => {
    const result = validateContactInput({ name: 'Ana', stage: 'cliente', id: 7 });
    expect(result).toEqual({ ok: true, value: { name: 'Ana', phone: null, origin: null } });
  });

  it.each([
    ['nombre faltante', { phone: '88888888' }, 'name-not-text'],
    ['nombre vacío', { name: '  ', phone: '88888888' }, 'name-empty'],
    ['teléfono inválido', { name: 'Ana', phone: '8888888' }, 'phone-invalid-length'],
    ['origen inválido', { name: 'Ana', origin: 'Instagram' }, 'origin-invalid'],
    ['nombre y teléfono inválidos: gana el nombre', { name: '', phone: 'x' }, 'name-empty'],
    [
      'teléfono y origen inválidos: gana el teléfono',
      { name: 'Ana', phone: 'x', origin: 'y' },
      'phone-invalid-characters',
    ],
    ['null', null, 'contact-not-object'],
    ['undefined', undefined, 'contact-not-object'],
    ['texto', 'Ana', 'contact-not-object'],
    ['arreglo', ['Ana'], 'contact-not-object'],
  ])('rechaza %s', (_label, input, code) => {
    const result = validateContactInput(input);
    if (result.ok) throw new Error('se esperaba un error');
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.code).toBe(code);
  });
});

describe('el nombre del contacto y el del plan dan el mismo veredicto de vacío', () => {
  it.each([
    ['vacío', ''],
    ['solo espacios', '   '],
    ['solo un unidor de grafemas', '͏'],
    ['solo un selector de variante', '️'],
    ['unidor de grafemas mezclado con espacios', ' ͏ ️ '],
    ['con letras y una marca invisible', 'José͏'],
    ['con tilde', 'José'],
  ])('%s', (_label, input) => {
    const nameResult = validateContactName(input);
    const planResult = validatePlanName(input);
    expect(nameResult.ok).toBe(planResult.ok);
  });
});
