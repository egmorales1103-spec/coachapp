import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const CLIENT_ROOT = join(import.meta.dirname, '..', 'src', 'client');
const HARDCODED_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi;
const SMALL_TEXT = /font-size:\s*(?:0?\.(?:[0-7]\d*|80\d*|810\d*)|0)rem/g;
const FIXED_TEXT = /(?:font-size|--texto-[a-z]+):\s*[\d.]+px/g;

const styles = readdirSync(CLIENT_ROOT, { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith('.css') || path.endsWith('.tsx'))
  .map((path) => ({ path, source: readFileSync(join(CLIENT_ROOT, path), 'utf8') }));

const offendersOf = (pattern: RegExp): string[] =>
  styles.flatMap(({ path, source }) =>
    (source.match(pattern) ?? []).map((found) => `${path}: ${found}`),
  );

test('la app del cliente usa solo los colores de tokens.css', () => {
  expect(styles.length).toBeGreaterThan(30);
  expect(offendersOf(HARDCODED_COLOR)).toEqual([]);
});

test('ningún texto baja de 13 px', () => {
  expect(offendersOf(SMALL_TEXT)).toEqual([]);
});

test('el texto se mide en rem para respetar la letra del navegador', () => {
  expect(offendersOf(FIXED_TEXT)).toEqual([]);
});
