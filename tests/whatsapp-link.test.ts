import { describe, expect, it } from 'vitest';
import {
  buildReminderText,
  buildWhatsAppLink,
  isWhatsAppLink,
  normalizePhone,
} from '../src/main/whatsapp/link';

// Todos los datos son ficticios.
const TEXT = 'Hola Ana, tu pago vence el 5 de diciembre';

describe('normalizePhone', () => {
  it('toma 8 dígitos como +506 (D22)', () => {
    expect(normalizePhone('8888 7777')).toEqual({ ok: true, digits: '50688887777' });
  });

  it('acepta código de país con +, espacios y guiones', () => {
    expect(normalizePhone('+506 8888-7777')).toEqual({ ok: true, digits: '50688887777' });
    expect(normalizePhone('+1 (305) 555-0123')).toEqual({ ok: true, digits: '13055550123' });
  });

  it('rechaza teléfono vacío, corto, largo o con letras', () => {
    expect(normalizePhone('')).toEqual({ ok: false, reason: 'phone-missing' });
    expect(normalizePhone('   ')).toEqual({ ok: false, reason: 'phone-missing' });
    expect(normalizePhone('1234567')).toEqual({ ok: false, reason: 'phone-invalid' });
    expect(normalizePhone('1234567890123456')).toEqual({ ok: false, reason: 'phone-invalid' });
    expect(normalizePhone('8888abcd')).toEqual({ ok: false, reason: 'phone-invalid' });
    expect(normalizePhone('88887777; rm')).toEqual({ ok: false, reason: 'phone-invalid' });
  });
});

describe('buildWhatsAppLink', () => {
  it('arma el enlace normal', () => {
    expect(buildWhatsAppLink('88887777', TEXT)).toEqual({
      ok: true,
      url: `https://wa.me/50688887777?text=${encodeURIComponent(TEXT)}`,
    });
  });

  it('codifica tildes, ñ, saltos de línea y & # % ?', () => {
    const text = 'Año ñandú, canción\nlínea 2 & #3 100% ¿listo?';
    const result = buildWhatsAppLink('88887777', text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Después de "?text=" no debe quedar ningún carácter que cambie el sentido de la dirección.
    const encodedPart = result.url.split('?text=')[1] ?? '';
    expect(encodedPart).not.toMatch(/[&#?\s]/);
    expect(encodedPart).toContain('%0A');
    expect(encodedPart).toContain('%26');
    expect(encodedPart).toContain('%23');
    expect(encodedPart).toContain('%25');
    expect(encodedPart).toContain('%3F');

    // Ida y vuelta: leído como lo lee un navegador, el texto es idéntico al original.
    expect(new URL(result.url).searchParams.get('text')).toBe(text);
    expect(isWhatsAppLink(result.url)).toBe(true);
  });

  it('rechaza teléfono inválido o faltante sin armar enlace', () => {
    expect(buildWhatsAppLink('123', TEXT)).toEqual({ ok: false, reason: 'phone-invalid' });
    expect(buildWhatsAppLink('', TEXT)).toEqual({ ok: false, reason: 'phone-missing' });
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
  it('incluye nombre, monto y fecha límite', () => {
    const text = buildReminderText({
      name: 'Ana Ficticia',
      amount: '₡25 000',
      dueDate: '5/12/2026',
    });
    expect(text).toContain('Ana Ficticia');
    expect(text).toContain('₡25 000');
    expect(text).toContain('5/12/2026');
  });
});
