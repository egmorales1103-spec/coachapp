import { describe, expect, it } from 'vitest';
import { fitTypedText } from '../src/renderer/src/components/typed-text';
import { readText } from '../src/shared/platform/input';

describe('texto escrito o pegado', () => {
  it('cambia los tabuladores por espacios sin mover el cursor', () => {
    expect(fitTypedText('Press\t40 kg', 6)).toEqual({ text: 'Press 40 kg', caret: 6 });
  });

  it('cuenta los emojis igual que la validación', () => {
    const text = '💪'.repeat(80);
    expect(fitTypedText(text, text.length, 80).text).toBe(text);
    expect(readText(text, { label: 'Nombre', max: 80 })).toBe(text);
    expect(fitTypedText(`${text}💪`, text.length + 2, 80).text).toBe(text);
  });

  it('cuenta como una letra la tilde escrita en dos partes', () => {
    const text = 'e\u0301'.repeat(80);
    expect(fitTypedText(text, text.length, 80).text).toBe(text);
  });

  it('al llegar al límite recorta lo recién escrito, no lo que ya estaba', () => {
    expect(fitTypedText('abXYcd', 4, 5)).toEqual({ text: 'abXcd', caret: 3 });
  });
});
