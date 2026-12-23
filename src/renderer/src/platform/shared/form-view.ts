import { readText, type TextRule, toResult } from '../../../../shared/platform/input';
import { PROGRAM_LIMITS } from '../../../../shared/platform/programs';

export type FieldErrors = Readonly<Record<string, string>>;

export const FORM_ERROR_KEY = 'form';
export const NAME_ERROR_KEY = 'name';
export const GUIDANCE_ERROR_KEY = 'guidance';
export const COPY_SUFFIX = ' (copia)';

export const HEALTH_REMINDER =
  'No escribas enfermedades, lesiones, alergias ni otros datos de salud de tu cliente.';

const WHOLE_NUMBER = /^\d{1,6}$/;

export const newId = (): string => crypto.randomUUID();

export const fieldKey = (id: string, field: string): string => `${id}.${field}`;

export function textProblem(text: string, rule: TextRule): string | null {
  const checked = toResult(() => readText(text, rule));
  return checked.ok ? null : (checked.errors[0]?.message ?? `${rule.label}: revisá el texto.`);
}

export const copyName = (name: string): string =>
  `${[...name].slice(0, PROGRAM_LIMITS.name - COPY_SUFFIX.length).join('')}${COPY_SUFFIX}`;

export const countLabel = (count: number, one: string, many: string): string =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

export function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const item = items[from];
  if (item === undefined || to < 0 || to >= items.length || from === to) return [...items];
  return insertAt(
    items.filter((_, index) => index !== from),
    to,
    item,
  );
}

export function readWholeNumber(text: string, min: number, max: number): number | null {
  const trimmed = text.trim();
  if (!WHOLE_NUMBER.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= min && value <= max ? value : null;
}
