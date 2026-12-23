import type { ChangeEvent } from 'react';
import { fitTypedText } from './typed-text';

export function tidyTypedText(
  { currentTarget: field, nativeEvent }: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  maxCharacters?: number,
): void {
  if (nativeEvent instanceof InputEvent && nativeEvent.isComposing) return;
  const { text, caret } = fitTypedText(
    field.value,
    field.selectionStart ?? field.value.length,
    maxCharacters,
  );
  if (text === field.value) return;
  field.value = text;
  field.setSelectionRange(caret, caret);
}
