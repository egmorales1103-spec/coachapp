import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BACKUP_SETTINGS_FILE,
  readBackupFolder,
  saveBackupFolder,
} from '../src/main/backup/settings';

let folder: string;
const settingsPath = () => join(folder, BACKUP_SETTINGS_FILE);
const dataFolder = () => join(folder, 'datos');

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'coachdesk-ajuste-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('ajuste de la carpeta de respaldo', () => {
  it('guarda con la forma acordada, sin dejar temporales, y lo lee de vuelta', () => {
    saveBackupFolder(settingsPath(), folder);

    expect(JSON.parse(readFileSync(settingsPath(), 'utf8'))).toEqual({ version: 1, folder });
    expect(readdirSync(folder)).toEqual([BACKUP_SETTINGS_FILE]);
    expect(readBackupFolder(settingsPath(), dataFolder())).toBe(folder);
  });

  it('elegir otra carpeta reemplaza la anterior', () => {
    saveBackupFolder(settingsPath(), join(folder, 'una'));
    saveBackupFolder(settingsPath(), join(folder, 'otra'));

    expect(readBackupFolder(settingsPath(), dataFolder())).toBe(join(folder, 'otra'));
  });

  it('sin archivo no hay carpeta', () => {
    expect(readBackupFolder(settingsPath(), dataFolder())).toBeNull();
  });

  it.each([
    ['vacío', ''],
    ['no es JSON', '{"version":1,'],
    ['null', 'null'],
    ['un texto', '"C:\\\\respaldo"'],
    ['una lista', '[1]'],
    ['otra versión', '{"version":2,"folder":"C:\\\\respaldo"}'],
    ['versión como texto', '{"version":"1","folder":"C:\\\\respaldo"}'],
    ['sin carpeta', '{"version":1}'],
    ['carpeta que no es texto', '{"version":1,"folder":7}'],
    ['carpeta vacía', '{"version":1,"folder":""}'],
    ['ruta relativa', '{"version":1,"folder":"respaldo"}'],
  ])('un ajuste dañado (%s) cuenta como sin carpeta y no se sobrescribe', (_name, content) => {
    writeFileSync(settingsPath(), content);

    expect(readBackupFolder(settingsPath(), dataFolder())).toBeNull();
    expect(readFileSync(settingsPath(), 'utf8')).toBe(content);
  });

  it('un ajuste que no se puede leer cuenta como sin carpeta', () => {
    mkdirSync(settingsPath());

    expect(readBackupFolder(settingsPath(), dataFolder())).toBeNull();
  });

  it.each(['\\\\servidor\\respaldos', '//servidor/respaldos'])(
    'una ruta de red (%s) en el ajuste cuenta como sin carpeta y no se sobrescribe',
    (network) => {
      const content = JSON.stringify({ version: 1, folder: network });
      writeFileSync(settingsPath(), content);

      expect(readBackupFolder(settingsPath(), dataFolder())).toBeNull();
      expect(readFileSync(settingsPath(), 'utf8')).toBe(content);
      expect(() => saveBackupFolder(settingsPath(), network)).toThrow(TypeError);
    },
  );

  it('no guarda una ruta relativa', () => {
    expect(() => saveBackupFolder(settingsPath(), 'respaldo')).toThrow(TypeError);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('si no se puede reemplazar el ajuste, lanza y no deja el temporal', () => {
    mkdirSync(settingsPath());

    expect(() => saveBackupFolder(settingsPath(), folder)).toThrow();
    expect(readdirSync(folder)).toEqual([BACKUP_SETTINGS_FILE]);
  });
});
