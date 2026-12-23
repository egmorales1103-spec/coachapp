import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../electron-builder.config';
import { findUnlicensed, licensesText, packageOf } from '../tools/licenses/third-party-licenses';

const PROJECT_ROOT = join(import.meta.dirname, '..');

describe('licencias de terceros', () => {
  it('conserva el aviso completo de cada componente que viaja en las apps', () => {
    const text = licensesText(PROJECT_ROOT);
    for (const notice of [
      /three\.js authors/,
      /Meta Platforms/,
      /Arseny Kapoulkine/,
      /Lucide/,
      /SIL OPEN FONT LICENSE/i,
    ]) {
      expect(text).toMatch(notice);
    }
    expect(text.match(/Permission is hereby granted/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('reconoce el paquete de un módulo en Windows y en Linux', () => {
    expect(packageOf('C:\\app\\node_modules\\three\\build\\three.js')).toBe('three');
    expect(packageOf('/app/node_modules/@scope/name/index.js')).toBe('@scope/name');
    expect(packageOf('/app/src/body/index.tsx')).toBeNull();
  });

  it('señala un paquete que entra sin su licencia', () => {
    const modules = [
      '/app/node_modules/three/a.js',
      '/app/node_modules/nuevo/b.js',
      '/app/src/a.ts',
    ];
    expect(findUnlicensed(modules)).toEqual(['nuevo']);
  });
});

describe('contenido del instalador', () => {
  it('solo toma de out las tres partes de la app', () => {
    const fromOut = [config.files].flat().filter((entry) => String(entry).startsWith('out'));
    expect(fromOut).toEqual(['out/main/**', 'out/preload/**', 'out/renderer/**']);
  });
});
