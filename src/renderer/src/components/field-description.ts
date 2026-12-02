export type FieldDescription = {
  hint?: string | null;
  error?: string | null;
};

export function hintIdFor(fieldId: string): string {
  return `${fieldId}-hint`;
}

export function errorIdFor(fieldId: string): string {
  return `${fieldId}-error`;
}

export function describedByFor(fieldId: string, { hint, error }: FieldDescription) {
  if (error) return errorIdFor(fieldId);
  if (hint) return hintIdFor(fieldId);
  return undefined;
}
