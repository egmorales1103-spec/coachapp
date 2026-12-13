import { describe, expect, it } from 'vitest';
import {
  checkNewPassword,
  formatRecoveryCode,
  normalizeRecoveryCode,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '../src/shared/rules/password';

const errorCodeOf = (result: { ok: boolean; errors?: { code: string }[] }) =>
  result.ok ? null : (result.errors?.[0]?.code ?? null);

describe('checkNewPassword', () => {
  it('acepta una contraseña de 10 caracteres con su repetición', () => {
    expect(checkNewPassword('abcdefghij', 'abcdefghij')).toEqual({ ok: true, value: 'abcdefghij' });
  });

  it('acepta exactamente el máximo de caracteres', () => {
    const password = 'a'.repeat(PASSWORD_MAX_LENGTH);
    expect(checkNewPassword(password, password).ok).toBe(true);
  });

  it('no recorta los espacios del borde', () => {
    expect(checkNewPassword(' abcdefghi ', ' abcdefghi ')).toEqual({
      ok: true,
      value: ' abcdefghi ',
    });
  });

  it('cuenta puntos de código: 10 emojis alcanzan el mínimo', () => {
    const password = '😀'.repeat(PASSWORD_MIN_LENGTH);
    expect(checkNewPassword(password, password).ok).toBe(true);
  });

  it('cuenta puntos de código: 129 emojis superan el máximo', () => {
    const password = '😀'.repeat(PASSWORD_MAX_LENGTH + 1);
    expect(errorCodeOf(checkNewPassword(password, password))).toBe('password-too-long');
  });

  it.each([
    ['9 caracteres', 'abcdefghi', 'password-too-short'],
    ['vacía', '', 'password-blank'],
    ['solo espacios', ' '.repeat(12), 'password-blank'],
    ['más del máximo', 'a'.repeat(PASSWORD_MAX_LENGTH + 1), 'password-too-long'],
    ['muy larga', 'a'.repeat(100_000), 'password-too-long'],
    ['con carácter nulo', `abcdefghij${String.fromCharCode(0)}`, 'password-invisible-character'],
    ['con sustituto suelto', `abcdefghij${String.fromCharCode(0xd83d)}`, 'password-invalid'],
  ])('rechaza una contraseña %s', (_label, password, code) => {
    expect(errorCodeOf(checkNewPassword(password, password))).toBe(code);
  });

  const withCodePoint = (codePoint: number) => `abcde${String.fromCodePoint(codePoint)}fghij`;

  it.each([
    ['BEL', 0x07],
    ['tabulador', 0x09],
    ['nueva línea', 0x0a],
    ['retorno de carro', 0x0d],
    ['escape', 0x1b],
    ['US', 0x1f],
    ['DEL', 0x7f],
    ['C1 inicial', 0x80],
    ['C1 final', 0x9f],
  ])('rechaza el carácter de control %s', (_label, codePoint) => {
    const password = withCodePoint(codePoint);
    expect(errorCodeOf(checkNewPassword(password, password))).toBe('password-invisible-character');
  });

  it.each([
    ['espacio de ancho cero U+200B', 0x200b],
    ['no unión U+200C', 0x200c],
    ['unión U+200D', 0x200d],
    ['marca izquierda a derecha U+200E', 0x200e],
    ['marca derecha a izquierda U+200F', 0x200f],
    ['separador de palabras U+2060', 0x2060],
    ['BOM U+FEFF', 0xfeff],
    ['guion blando U+00AD', 0x00ad],
    ['incrustación U+202A', 0x202a],
    ['anulación U+202E', 0x202e],
    ['aislamiento U+2066', 0x2066],
    ['aislamiento U+2069', 0x2069],
  ])('rechaza el carácter invisible %s', (_label, codePoint) => {
    const password = withCodePoint(codePoint);
    expect(errorCodeOf(checkNewPassword(password, password))).toBe('password-invisible-character');
  });

  it('el mensaje de un carácter invisible no incluye la contraseña', () => {
    const password = `secreto-largo${String.fromCodePoint(0x200b)}`;
    const result = checkNewPassword(password, password);
    expect(errorCodeOf(result)).toBe('password-invisible-character');
    expect(JSON.stringify(result)).not.toContain('secreto-largo');
  });

  it('sigue aceptando letras con tilde en NFC y en NFD', () => {
    const composed = 'canción-ñandú';
    expect(checkNewPassword(composed, composed)).toEqual({ ok: true, value: composed });
    const decomposed = composed.normalize('NFD');
    expect(checkNewPassword(decomposed, decomposed)).toEqual({ ok: true, value: composed });
  });

  it('sigue aceptando emoji, incluidos los de secuencia con unión y selector de variación', () => {
    const family = '👨‍👩‍👧';
    const heart = '❤️';
    const password = `${family}${heart}${'a'.repeat(PASSWORD_MIN_LENGTH)}`;
    expect(checkNewPassword(password, password).ok).toBe(true);
  });

  it('rechaza una unión que no está entre dos emoji', () => {
    const password = `a${String.fromCodePoint(0x200d)}${'b'.repeat(PASSWORD_MIN_LENGTH)}`;
    expect(errorCodeOf(checkNewPassword(password, password))).toBe('password-invisible-character');
  });

  it('sigue aceptando espacios normales en el medio', () => {
    const password = 'una frase larga de paso';
    expect(checkNewPassword(password, password)).toEqual({ ok: true, value: password });
  });

  it('rechaza una repetición distinta', () => {
    expect(errorCodeOf(checkNewPassword('abcdefghij', 'abcdefghik'))).toBe('password-mismatch');
  });

  it.each([
    ['número', 1234567890123, 'abcdefghij'],
    ['nulo', null, 'abcdefghij'],
    ['repetición faltante', 'abcdefghij', undefined],
    ['objeto', { toString: () => 'abcdefghij' }, 'abcdefghij'],
  ])('rechaza una entrada que no es texto: %s', (_label, password, repeat) => {
    expect(errorCodeOf(checkNewPassword(password, repeat))).toBe('password-invalid');
  });

  it('normaliza a NFC: forma compuesta y descompuesta son la misma contraseña', () => {
    const composed = 'canción-ñandú';
    const decomposed = composed.normalize('NFD');
    expect(decomposed).not.toBe(composed);
    expect(checkNewPassword(decomposed, composed)).toEqual({ ok: true, value: composed });
  });

  it('los mensajes no incluyen la contraseña', () => {
    const result = checkNewPassword('secreto-corto', 'otro-distinto');
    expect(JSON.stringify(result)).not.toContain('secreto-corto');
  });
});

describe('normalizeRecoveryCode', () => {
  const CANONICAL = 'K7QD9MXR2HTBZV4N0W5P';

  it('acepta el código con guiones', () => {
    expect(normalizeRecoveryCode('K7QD-9MXR-2HTB-ZV4N-0W5P')).toBe(CANONICAL);
  });

  it('acepta minúsculas, espacios y sin guiones', () => {
    expect(normalizeRecoveryCode(' k7qd 9mxr  2htb\tzv4n 0w5p ')).toBe(CANONICAL);
    expect(normalizeRecoveryCode('k7qd9mxr2htbzv4n0w5p')).toBe(CANONICAL);
  });

  it('acepta O por 0 y I o L por 1', () => {
    expect(normalizeRecoveryCode('K7QD-9MXR-2HTB-ZV4N-OW5P')).toBe(CANONICAL);
    expect(normalizeRecoveryCode('1111-1111-1111-1111-1111')).toBe('1'.repeat(20));
    expect(normalizeRecoveryCode('IlIl-iLiL-1111-1111-1111')).toBe('1'.repeat(20));
  });

  it.each([
    ['con una U', 'K7QD-9MXR-2HTB-ZV4N-UW5P'],
    ['con un símbolo', 'K7QD-9MXR-2HTB-ZV4N-0W5!'],
    ['muy corto', 'K7QD-9MXR-2HTB-ZV4N-0W5'],
    ['muy largo', 'K7QD-9MXR-2HTB-ZV4N-0W5PQ'],
    ['vacío', ''],
    ['enorme', 'A'.repeat(100_000)],
  ])('rechaza un código %s', (_label, text) => {
    expect(normalizeRecoveryCode(text)).toBeNull();
  });

  it.each([[undefined], [null], [12345], [{}]])('rechaza lo que no es texto: %j', (value) => {
    expect(normalizeRecoveryCode(value)).toBeNull();
  });
});

describe('formatRecoveryCode', () => {
  it('separa en 5 grupos de 4', () => {
    expect(formatRecoveryCode('K7QD9MXR2HTBZV4N0W5P')).toBe('K7QD-9MXR-2HTB-ZV4N-0W5P');
  });
});
