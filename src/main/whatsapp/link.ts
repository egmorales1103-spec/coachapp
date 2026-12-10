import { normalizePhone } from '../../shared/rules/contact';

const WHATSAPP_HOST = 'wa.me';

export type LinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'phone-missing' | 'phone-invalid' | 'text-empty' | 'text-invalid' };

export function buildWhatsAppLink(phone: string, text: string): LinkResult {
  const normalized = normalizePhone(phone);
  if (!normalized.ok) return { ok: false, reason: 'phone-invalid' };
  if (normalized.value === null) return { ok: false, reason: 'phone-missing' };
  if (text.trim() === '') return { ok: false, reason: 'text-empty' };

  let encoded: string;
  try {
    encoded = encodeURIComponent(text);
  } catch {
    return { ok: false, reason: 'text-invalid' };
  }
  const digits = normalized.value.slice(1);
  return { ok: true, url: `https://${WHATSAPP_HOST}/${digits}?text=${encoded}` };
}

export function isWhatsAppLink(candidate: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === WHATSAPP_HOST &&
    parsed.port === '' &&
    parsed.username === '' &&
    parsed.password === '' &&
    /^\/\d{8,15}$/.test(parsed.pathname)
  );
}

export function buildReminderText(input: {
  name: string;
  amount: string;
  dueDate: string;
}): string {
  return `Hola ${input.name}: te escribo para recordarte el pago de ${input.amount}, con fecha límite el ${input.dueDate}. ¡Gracias!`;
}
