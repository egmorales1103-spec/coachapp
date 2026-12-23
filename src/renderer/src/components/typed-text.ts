type TypedText = { text: string; caret: number };

const characterCount = (text: string): number => [...text.normalize('NFC')].length;

export function fitTypedText(typed: string, caret: number, maxCharacters?: number): TypedText {
  const text = typed.replaceAll('\t', ' ');
  if (maxCharacters === undefined) return { text, caret };
  let before = [...text.slice(0, caret)];
  const after = text.slice(caret);
  let excess = characterCount(text) - maxCharacters;
  while (excess > 0 && before.length > 0) {
    before = before.slice(0, -excess);
    excess = characterCount(before.join('') + after) - maxCharacters;
  }
  const kept = before.join('');
  const fitted = excess > 0 ? [...after].slice(0, maxCharacters).join('') : after;
  return { text: kept + fitted, caret: kept.length };
}
