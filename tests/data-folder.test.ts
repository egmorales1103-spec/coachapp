import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DATA_FOLDER_VARIABLE, resolveDataFolder } from '../src/main/data-folder';

const appDataPath = resolve('perfil');
const chosen = resolve('carpeta-de-prueba');
const env = { [DATA_FOLDER_VARIABLE]: chosen };

describe('carpeta de datos', () => {
  it('la app instalada ignora la variable y usa siempre su carpeta', () => {
    expect(resolveDataFolder({ appDataPath, isPackaged: true, env })).toBe(
      join(appDataPath, 'coachapp'),
    );
  });

  it('en desarrollo usa la carpeta elegida, o la de desarrollo si falta o es relativa', () => {
    const development = join(appDataPath, 'coachapp-dev');
    expect(resolveDataFolder({ appDataPath, isPackaged: false, env })).toBe(chosen);
    expect(resolveDataFolder({ appDataPath, isPackaged: false, env: {} })).toBe(development);
    expect(
      resolveDataFolder({
        appDataPath,
        isPackaged: false,
        env: { [DATA_FOLDER_VARIABLE]: 'relativa' },
      }),
    ).toBe(development);
  });
});
