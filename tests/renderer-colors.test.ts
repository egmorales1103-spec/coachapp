import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const RENDERER_ROOT = join(import.meta.dirname, '..', 'src', 'renderer');
const TOKENS_FILE = join('src', 'styles', 'tokens.css');
const STYLED_FILE_EXTENSIONS = ['.css', '.ts', '.tsx', '.html'];
const HARDCODED_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi;

function findHardcodedColors(source: string): string[] {
  return source.match(HARDCODED_COLOR) ?? [];
}

function listStyledFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listStyledFiles(path);
    return STYLED_FILE_EXTENSIONS.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
  });
}

describe('colores de la interfaz', () => {
  it('detecta colores escritos a mano en hexadecimal y en funciones de color', () => {
    expect(findHardcodedColors('.boton { background: #34343a; }')).toEqual(['#34343a']);
    expect(findHardcodedColors('color: #FFF;')).toEqual(['#FFF']);
    expect(findHardcodedColors('color: rgb(0 0 0); border-color: hsla(0, 0%, 0%, 1);')).toEqual([
      'rgb(',
      'hsla(',
    ]);
    expect(findHardcodedColors("style={{ color: 'oklch(70% 0.1 120)' }}")).toEqual(['oklch(']);
  });

  it('no confunde variables ni identificadores con colores', () => {
    expect(findHardcodedColors('color: var(--color-acento);')).toEqual([]);
    expect(findHardcodedColors("document.getElementById('root'); '#root'")).toEqual([]);
  });

  it('solo tokens.css escribe colores en el renderer', () => {
    const offenders = listStyledFiles(RENDERER_ROOT)
      .filter((path) => relative(RENDERER_ROOT, path) !== TOKENS_FILE)
      .flatMap((path) =>
        findHardcodedColors(readFileSync(path, 'utf8')).map(
          (color) => `${relative(RENDERER_ROOT, path).split(sep).join('/')}: ${color}`,
        ),
      );

    expect(offenders).toEqual([]);
  });

  it('tokens.css define los colores de la guía', () => {
    const tokens = readFileSync(join(RENDERER_ROOT, TOKENS_FILE), 'utf8');

    expect(tokens).toContain('--color-fondo: #0b0b0c;');
    expect(tokens).toContain('--color-acento: #c3d686;');
  });
});
