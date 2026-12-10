import { describe, expect, it } from 'vitest';
import { buildReminderText, buildWhatsAppLink, isWhatsAppLink } from '../src/main/whatsapp/link';

const TEXT = 'Hola Ana, tu pago vence el 5 de diciembre';

describe('buildWhatsAppLink', () => {
  it('arma el enlace normal', () => {
    expect(buildWhatsAppLink('88887777', TEXT)).toEqual({
      ok: true,
      url: `https://wa.me/50688887777?text=${encodeURIComponent(TEXT)}`,
    });
  });

  it.each([
    ['8888 7777', '50688887777'],
    ['+506 8888-7777', '50688887777'],
    ['00506 8888 7777', '50688887777'],
    ['+1 (305) 555-0123', '13055550123'],
  ])('usa la regla del teléfono de la app: %s', (phone, digits) => {
    const result = buildWhatsAppLink(phone, 'hola');
    expect(result).toEqual({ ok: true, url: `https://wa.me/${digits}?text=hola` });
  });

  it('codifica tildes, ñ, saltos de línea y & # % ?', () => {
    const text = 'Año ñandú, canción\nlínea 2 & #3 100% ¿listo?';
    const result = buildWhatsAppLink('88887777', text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const encodedPart = result.url.split('?text=')[1] ?? '';
    expect(encodedPart).not.toMatch(/[&#?\s]/);
    expect(encodedPart).toContain('%0A');
    expect(encodedPart).toContain('%26');
    expect(encodedPart).toContain('%23');
    expect(encodedPart).toContain('%25');
    expect(encodedPart).toContain('%3F');

    expect(new URL(result.url).searchParams.get('text')).toBe(text);
    expect(isWhatsAppLink(result.url)).toBe(true);
  });

  it.each([
    ['', 'phone-missing'],
    ['   ', 'phone-missing'],
    ['123', 'phone-invalid'],
    ['1234567', 'phone-invalid'],
    ['50688887777', 'phone-invalid'],
    ['1234567890123456', 'phone-invalid'],
    ['+506 888', 'phone-invalid'],
    ['8888abcd', 'phone-invalid'],
    ['88887777; rm', 'phone-invalid'],
  ])('no arma enlace con el teléfono «%s»', (phone, reason) => {
    expect(buildWhatsAppLink(phone, TEXT)).toEqual({ ok: false, reason });
  });

  it('rechaza texto vacío o con un carácter suelto inválido', () => {
    expect(buildWhatsAppLink('88887777', '  ')).toEqual({ ok: false, reason: 'text-empty' });
    expect(buildWhatsAppLink('88887777', 'hola \uD800')).toEqual({
      ok: false,
      reason: 'text-invalid',
    });
  });
});

describe('isWhatsAppLink', () => {
  it('acepta un enlace de WhatsApp bien formado', () => {
    expect(isWhatsAppLink('https://wa.me/50688887777?text=hola')).toBe(true);
  });

  it('rechaza lo que no es WhatsApp', () => {
    const foreign = [
      'https://example.com/50688887777?text=hola',
      'http://wa.me/50688887777?text=hola',
      'https://wa.me.malo.com/50688887777',
      'https://malo.com/wa.me/50688887777',
      'https://wa.me@malo.com/50688887777',
      'https://usuario:clave@wa.me/50688887777',
      'https://wa.me:8443/50688887777',
      'https://wa.me/',
      'https://wa.me/abc',
      'https://wa.me/123',
      'whatsapp://send?phone=50688887777',
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'calc.exe',
      '',
    ];
    for (const link of foreign) expect(isWhatsAppLink(link), link).toBe(false);
  });
});

describe('buildReminderText', () => {
  it('arma el texto fijo de D29 con nombre, monto y fecha límite', () => {
    const text = buildReminderText({
      name: 'Ana Ficticia',
      amount: '₡25 000',
      dueDate: '5 de diciembre de 2026',
    });
    expect(text).toBe(
      'Hola Ana Ficticia: te escribo para recordarte el pago de ₡25 000, con fecha límite el 5 de diciembre de 2026. ¡Gracias!',
    );
  });
});
