import { describe, expect, it } from 'vitest';
import {
  describedByFor,
  errorIdFor,
  hintIdFor,
} from '../src/renderer/src/components/field-description';

describe('describedByFor', () => {
  it('enlaza la ayuda cuando no hay error', () => {
    expect(describedByFor('nombre', { hint: 'Hasta 100 caracteres.' })).toBe(hintIdFor('nombre'));
  });

  it('enlaza el error en lugar de la ayuda, porque el error reemplaza a la ayuda en pantalla', () => {
    expect(
      describedByFor('nombre', { hint: 'Hasta 100 caracteres.', error: 'Escribí un nombre.' }),
    ).toBe(errorIdFor('nombre'));
  });

  it('no enlaza nada si no hay ayuda ni error', () => {
    expect(describedByFor('nombre', {})).toBeUndefined();
    expect(describedByFor('nombre', { hint: '', error: null })).toBeUndefined();
  });

  it('usa identificadores distintos para la ayuda y el error', () => {
    expect(hintIdFor('nombre')).not.toBe(errorIdFor('nombre'));
  });
});
