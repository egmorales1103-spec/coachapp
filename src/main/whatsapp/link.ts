// T-22: armado y validación del enlace de WhatsApp. Funciones puras: sin Electron, sin red y sin
// base de datos, para poder probarlas solas y para que T-32 las reutilice.
// IMPORTANTE: este archivo no importa nada a propósito. El script de prueba manual
// (scripts/t22-whatsapp.mjs) lo carga directo con Electron, y así no hace falta compilar.

// Código de país que D22 asume cuando el teléfono trae 8 dígitos.
const DEFAULT_COUNTRY_CODE = '506';
const LOCAL_DIGITS = 8;
// E.164 (el estándar internacional de teléfonos) permite como máximo 15 dígitos.
const MAX_DIGITS = 15;

// Solo este servidor es de WhatsApp para la app. Comparar el nombre exacto evita que
// "wa.me.malo.com" o "malo.com/wa.me" pasen por WhatsApp.
const WHATSAPP_HOST = 'wa.me';

export type PhoneResult =
  | { ok: true; digits: string }
  | { ok: false; reason: 'phone-missing' | 'phone-invalid' };

export type LinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'phone-missing' | 'phone-invalid' | 'text-empty' | 'text-invalid' };

// Deja solo los dígitos con código de país, sin "+". wa.me exige ese formato.
export function normalizePhone(raw: string): PhoneResult {
  // Se aceptan los separadores que un coach escribe a mano. Cualquier otra letra o símbolo
  // hace inválido el número, en lugar de borrarlo en silencio y adivinar.
  const withoutSeparators = raw.replace(/[\s\-().]/g, '');
  if (withoutSeparators === '') return { ok: false, reason: 'phone-missing' };

  const body = withoutSeparators.startsWith('+') ? withoutSeparators.slice(1) : withoutSeparators;
  if (!/^\d+$/.test(body)) return { ok: false, reason: 'phone-invalid' };

  // D22: 8 dígitos se toman como +506. El resto debe traer ya su código de país.
  if (body.length === LOCAL_DIGITS) return { ok: true, digits: DEFAULT_COUNTRY_CODE + body };
  if (body.length > LOCAL_DIGITS && body.length <= MAX_DIGITS) return { ok: true, digits: body };
  return { ok: false, reason: 'phone-invalid' };
}

export function buildWhatsAppLink(phone: string, text: string): LinkResult {
  const normalized = normalizePhone(phone);
  if (!normalized.ok) return normalized;
  if (text.trim() === '') return { ok: false, reason: 'text-empty' };

  let encoded: string;
  try {
    // encodeURIComponent codifica & # % ? y los saltos de línea (%0A). Con encodeURI,
    // un "&" o un "#" del texto cortaría el mensaje a la mitad.
    encoded = encodeURIComponent(text);
  } catch {
    // Pasa con un carácter suelto a medias (par sustituto sin pareja). Se rechaza el texto.
    return { ok: false, reason: 'text-invalid' };
  }
  return { ok: true, url: `https://${WHATSAPP_HOST}/${normalized.digits}?text=${encoded}` };
}

// Última barrera antes de abrir nada fuera de la app (CLAUDE.md: solo enlaces de WhatsApp).
// No confía en cómo se armó el enlace: revisa el resultado final.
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
    // Defensa extra: un enlace con usuario o clave es sospechoso aunque el servidor coincida.
    parsed.username === '' &&
    parsed.password === '' &&
    /^\/\d{8,15}$/.test(parsed.pathname)
  );
}

// D29: un solo texto fijo, con nombre, monto y fecha límite; el coach no lo edita.
// El monto y la fecha llegan ya con formato: el dinero en céntimos lo formatea T-16, no esta función.
// La redacción exacta es provisional (ver "Preguntas abiertas" en la ficha de T-22).
export function buildReminderText(input: {
  name: string;
  amount: string;
  dueDate: string;
}): string {
  return `Hola ${input.name}, te recordamos que tu pago de ${input.amount} vence el ${input.dueDate}. ¡Gracias!`;
}
