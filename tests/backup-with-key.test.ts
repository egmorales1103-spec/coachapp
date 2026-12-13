import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runDailyBackup } from '../src/main/backup/daily';
import { removeSurplusCopies } from '../src/main/backup/folder';
import { dailyBackupName, preRestoreCopyName } from '../src/main/backup/rules';
import { BACKUP_SETTINGS_FILE, saveBackupFolder } from '../src/main/backup/settings';
import { VerifiedCopyError, writeVerifiedCopy } from '../src/main/backup/verified-copy';
import { type DatabaseKey, parseDatabaseKey, toRawKeyPragma } from '../src/main/db/database-key';
import type { Migration } from '../src/main/db/migrate';
import { type AppDatabase, openDatabase } from '../src/main/db/open';
import { PremigrationCopyError } from '../src/main/db/premigration-copy';
import {
  createKeyMaterial,
  type KdfParams,
  KEY_FILE_NAME,
  readKeyFile,
  unlockWithPassword,
  writeKeyFile,
} from '../src/main/security/key-file';
import type { IsoDate } from '../src/shared/rules/date';

const faults = vi.hoisted(() => ({
  onRename: undefined as undefined | ((from: string, to: string) => void),
  onWrite: undefined as undefined | ((path: string) => void),
  onRemove: undefined as undefined | ((path: string) => void),
  corruptWrite: undefined as undefined | ((path: string, data: unknown) => unknown),
}));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const renameSync: typeof real.renameSync = (from, to) => {
    faults.onRename?.(String(from), String(to));
    real.renameSync(from, to);
  };
  const writeFileSync: typeof real.writeFileSync = (path, data, options) => {
    faults.onWrite?.(String(path));
    const written = faults.corruptWrite ? faults.corruptWrite(String(path), data) : data;
    real.writeFileSync(path, written as typeof data, options);
  };
  const rmSync: typeof real.rmSync = (path, options) => {
    faults.onRemove?.(String(path));
    real.rmSync(path, options);
  };
  return { ...real, renameSync, writeFileSync, rmSync };
});

const SMALL_PARAMS: KdfParams = { N: 1024, r: 8, p: 1 };
const PASSWORD = 'contrasena-inventada-de-prueba';
const RECOVERY_CODE = 'K7QD-9MXR-2HJN-P4TV-8WBC';
const INVENTED_NOTE = 'Zuleica Inventada Pruebas';
const TODAY = '2026-12-13';

const createNote: Migration = {
  version: 1,
  description: 'tabla de prueba',
  up: (db) => db.exec('CREATE TABLE nota (texto TEXT NOT NULL)'),
};
const addColor: Migration = {
  version: 2,
  description: 'columna de prueba',
  up: (db) => db.exec('ALTER TABLE nota ADD COLUMN color TEXT'),
};

let root: string;
let dataFolder: string;
let backupFolder: string;
let key: DatabaseKey;
let keyFilePath: string;
let db: AppDatabase;
let opened: Database.Database[];

const inBackup = (name: string) => join(backupFolder, name);
const inData = (name: string) => join(dataFolder, name);
const filesIn = (folder: string) => readdirSync(folder).sort();
const dayName = (day: number) =>
  dailyBackupName(`2026-12-${String(day).padStart(2, '0')}` as IsoDate);

function track<T extends Database.Database>(database: T): T {
  opened.push(database);
  return database;
}

function openCopy(path: string, withKey: DatabaseKey | undefined): Database.Database {
  const copy = track(new Database(path, { readonly: true, fileMustExist: true }));
  if (withKey !== undefined) {
    copy.pragma("cipher = 'sqlcipher'");
    copy.pragma('legacy = 4');
    copy.pragma(toRawKeyPragma(withKey));
  }
  return copy;
}

const notesOf = (copy: Database.Database) => copy.prepare('SELECT texto FROM nota').pluck().all();

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un error y no ocurrió');
}

function writeCopyPair(folder: string, name: string): void {
  writeFileSync(join(folder, name), `copia ${name}`);
  writeFileSync(join(folder, `${name}.clave`), `clave ${name}`);
}

const protection = () => ({ key, keyFilePath });

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-copias-clave-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
  saveBackupFolder(inData(BACKUP_SETTINGS_FILE), backupFolder);
  opened = [];
  const material = await createKeyMaterial(
    { password: PASSWORD, recoveryCode: RECOVERY_CODE },
    SMALL_PARAMS,
  );
  key = material.key;
  keyFilePath = inData(KEY_FILE_NAME);
  writeKeyFile(keyFilePath, material.keyFile);
  db = track(openDatabase(inData('datos.db'), [createNote], { isDevelopment: false, key }));
  db.prepare('INSERT INTO nota (texto) VALUES (?)').run(INVENTED_NOTE);
});

afterEach(() => {
  faults.onRename = undefined;
  faults.onWrite = undefined;
  faults.onRemove = undefined;
  faults.corruptWrite = undefined;
  vi.restoreAllMocks();
  for (const database of opened) if (database.open) database.close();
  rmSync(root, { recursive: true, force: true });
});

describe('copia verificada con clave: caso normal', () => {
  it('deja la copia cifrada y su .clave con los mismos bytes que datos.db.clave', () => {
    const target = inBackup('copia.db');

    writeVerifiedCopy(db, target, protection());

    expect(filesIn(backupFolder)).toEqual(['copia.db', 'copia.db.clave']);
    expect(readFileSync(`${target}.clave`).equals(readFileSync(keyFilePath))).toBe(true);
    expect(notesOf(openCopy(target, key))).toEqual([INVENTED_NOTE]);
    expect(() => notesOf(openCopy(target, undefined))).toThrow();
    expect(readFileSync(target).includes(INVENTED_NOTE)).toBe(false);
  });

  it('escribe el .clave antes de renombrar la copia', () => {
    const target = inBackup('copia.db');
    const seen: boolean[] = [];
    faults.onRename = (_from, to) => {
      if (to === target) seen.push(existsSync(`${target}.clave`));
    };

    writeVerifiedCopy(db, target, protection());

    expect(seen).toEqual([true]);
  });

  it('sin clave no escribe ningún .clave y la copia queda sin cifrar', () => {
    const plain = track(openDatabase(inData('plana.db'), [createNote], { isDevelopment: false }));
    const target = inBackup('copia.db');

    writeVerifiedCopy(plain, target);

    expect(filesIn(backupFolder)).toEqual(['copia.db']);
    expect(notesOf(openCopy(target, undefined))).toEqual([]);
  });

  it('con el .clave y la contraseña de hoy la copia abre desde otra carpeta', async () => {
    const target = inBackup('copia.db');
    writeVerifiedCopy(db, target, protection());
    const elsewhere = join(root, 'otra-computadora');
    mkdirSync(elsewhere);
    for (const name of ['copia.db', 'copia.db.clave']) {
      writeFileSync(join(elsewhere, name), readFileSync(inBackup(name)));
    }

    const recovered = await unlockWithPassword(
      readKeyFile(join(elsewhere, 'copia.db.clave')),
      PASSWORD,
    );

    expect(notesOf(openCopy(join(elsewhere, 'copia.db'), recovered))).toEqual([INVENTED_NOTE]);
  });

  it('reemplaza el .clave huérfano y el .clave.parcial de un intento anterior', () => {
    const target = inBackup('copia.db');
    writeFileSync(`${target}.clave`, 'huérfano viejo');
    writeFileSync(`${target}.clave.parcial`, 'parcial viejo');

    writeVerifiedCopy(db, target, protection());

    expect(filesIn(backupFolder)).toEqual(['copia.db', 'copia.db.clave']);
    expect(readFileSync(`${target}.clave`).equals(readFileSync(keyFilePath))).toBe(true);
  });
});

describe('copia verificada con clave: dato inválido o faltante', () => {
  it('con el archivo de clave ausente no deja nada y responde copy-failed', () => {
    rmSync(keyFilePath);

    const error = catchError(() => writeVerifiedCopy(db, inBackup('copia.db'), protection()));

    expect(error).toBeInstanceOf(VerifiedCopyError);
    expect((error as VerifiedCopyError).kind).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('con el archivo de clave dañado no deja nada y responde copy-failed', () => {
    writeFileSync(keyFilePath, '{"esto no es": "un archivo de clave"');

    const error = catchError(() => writeVerifiedCopy(db, inBackup('copia.db'), protection()));

    expect((error as VerifiedCopyError).kind).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('con una clave que no es la de la base la copia no pasa la comprobación', () => {
    const otherKey = parseDatabaseKey(new Uint8Array(32).fill(7));

    const error = catchError(() =>
      writeVerifiedCopy(db, inBackup('copia.db'), { key: otherKey, keyFilePath }),
    );

    expect((error as VerifiedCopyError).kind).toBe('copy-invalid');
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('una clave de otro largo se rechaza sin escribir nada', () => {
    const shortKey = new Uint8Array(5) as DatabaseKey;

    expect(() =>
      writeVerifiedCopy(db, inBackup('copia.db'), { key: shortKey, keyFilePath }),
    ).toThrow();
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('si ya existe una copia con ese nombre no la pisa ni toca su .clave', () => {
    const target = inBackup('copia.db');
    writeCopyPair(backupFolder, 'copia.db');

    const error = catchError(() => writeVerifiedCopy(db, target, protection()));

    expect((error as VerifiedCopyError).kind).toBe('copy-failed');
    expect(readFileSync(target, 'utf8')).toBe('copia copia.db');
    expect(readFileSync(`${target}.clave`, 'utf8')).toBe('clave copia.db');
    expect(filesIn(backupFolder)).toEqual(['copia.db', 'copia.db.clave']);
  });

  it('el error no lleva la clave, la contraseña ni el código', () => {
    rmSync(keyFilePath);

    const error = catchError(() => writeVerifiedCopy(db, inBackup('copia.db'), protection()));
    const text = JSON.stringify(error, Object.getOwnPropertyNames(error)) + String(error);

    expect(text).not.toContain(Buffer.from(key).toString('hex'));
    expect(text).not.toContain(Buffer.from(key).toString('base64'));
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(RECOVERY_CODE);
  });
});

describe('copia verificada con clave: disco, carpeta o USB con problemas', () => {
  const kindOf = (target: string) =>
    (catchError(() => writeVerifiedCopy(db, target, protection())) as VerifiedCopyError).kind;

  it('disco lleno al copiar el .clave: no queda copia, ni .clave, ni parciales', () => {
    faults.onWrite = (path) => {
      if (path.endsWith('.clave.parcial')) {
        throw Object.assign(new Error('simulado'), { code: 'ENOSPC' });
      }
    };

    expect(kindOf(inBackup('copia.db'))).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('carpeta de solo lectura al copiar el .clave: no queda nada a medias', () => {
    faults.onWrite = (path) => {
      if (path.endsWith('.clave.parcial')) {
        throw Object.assign(new Error('simulado'), { code: 'EACCES' });
      }
    };

    expect(kindOf(inBackup('copia.db'))).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('USB sacada entre la copia y su .clave: no queda la copia renombrada', () => {
    faults.onRename = (from) => {
      if (from.endsWith('.clave.parcial')) {
        rmSync(backupFolder, { recursive: true, force: true });
        throw Object.assign(new Error('simulado'), { code: 'ENOENT' });
      }
    };

    expect(kindOf(inBackup('copia.db'))).toBe('copy-failed');
    expect(existsSync(inBackup('copia.db'))).toBe(false);
  });

  it('si el .clave.parcial queda con otros bytes no queda copia, ni .clave, ni parcial', () => {
    writeCopyPair(backupFolder, dayName(1));
    faults.corruptWrite = (path, data) =>
      path.endsWith('.clave.parcial') ? Buffer.from('bytes distintos') : data;

    expect(kindOf(inBackup('copia.db'))).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([dayName(1), `${dayName(1)}.clave`]);
    expect(readFileSync(inBackup(dayName(1)), 'utf8')).toBe(`copia ${dayName(1)}`);
    expect(readFileSync(inBackup(`${dayName(1)}.clave`), 'utf8')).toBe(`clave ${dayName(1)}`);
  });

  it('si falla el renombre de la copia se quita también su .clave', () => {
    writeCopyPair(backupFolder, dayName(1));
    faults.onRename = (_from, to) => {
      if (to === inBackup('copia.db')) {
        throw Object.assign(new Error('simulado'), { code: 'EBUSY' });
      }
    };

    expect(kindOf(inBackup('copia.db'))).toBe('copy-failed');
    expect(filesIn(backupFolder)).toEqual([dayName(1), `${dayName(1)}.clave`]);
  });

  it('el intento siguiente a un corte tras el .clave reemplaza lo que quedó y termina', () => {
    const target = inBackup('copia.db');
    faults.onRename = (_from, to) => {
      if (to === target) throw Object.assign(new Error('simulado'), { code: 'EBUSY' });
    };
    kindOf(target);
    faults.onRename = undefined;
    writeFileSync(`${target}.clave`, 'huérfano de un corte');

    writeVerifiedCopy(db, target, protection());

    expect(filesIn(backupFolder)).toEqual(['copia.db', 'copia.db.clave']);
    expect(readFileSync(`${target}.clave`).equals(readFileSync(keyFilePath))).toBe(true);
  });
});

describe('respaldo diario con clave', () => {
  const backUp = (extra: { key?: DatabaseKey; keyFilePath?: string } = protection()) =>
    runDailyBackup(db, {
      settingsPath: inData(BACKUP_SETTINGS_FILE),
      dataFolder,
      today: TODAY,
      isDevelopment: false,
      ...extra,
    });

  it('deja la copia de hoy y su .clave', () => {
    expect(backUp()).toEqual({ outcome: 'created', pruneFailed: false });

    expect(filesIn(backupFolder)).toEqual([dayName(13), `${dayName(13)}.clave`]);
    expect(notesOf(openCopy(inBackup(dayName(13)), key))).toEqual([INVENTED_NOTE]);
  });

  it('respaldar dos veces el mismo día no duplica ni cambia la copia ni su .clave', () => {
    backUp();
    const copyBefore = readFileSync(inBackup(dayName(13)));
    const keyBefore = readFileSync(inBackup(`${dayName(13)}.clave`));

    expect(backUp()).toEqual({ outcome: 'already-today' });

    expect(filesIn(backupFolder)).toEqual([dayName(13), `${dayName(13)}.clave`]);
    expect(readFileSync(inBackup(dayName(13))).equals(copyBefore)).toBe(true);
    expect(readFileSync(inBackup(`${dayName(13)}.clave`)).equals(keyBefore)).toBe(true);
  });

  it('con la clave pero sin la ruta del archivo de clave responde backup-failed y no escribe', () => {
    expect(backUp({ key })).toMatchObject({ outcome: 'backup-failed' });
    expect(filesIn(backupFolder)).toEqual([]);
  });

  it('con el archivo de clave ausente responde backup-failed y conserva las copias anteriores', () => {
    writeCopyPair(backupFolder, dayName(1));
    rmSync(keyFilePath);

    expect(backUp()).toMatchObject({ outcome: 'backup-failed' });
    expect(filesIn(backupFolder)).toEqual([dayName(1), `${dayName(1)}.clave`]);
  });

  it('con la USB desconectada responde folder-missing y al volver hace la copia', () => {
    rmSync(backupFolder, { recursive: true });
    expect(backUp()).toMatchObject({ outcome: 'folder-missing' });

    mkdirSync(backupFolder);

    expect(backUp()).toMatchObject({ outcome: 'created' });
    expect(filesIn(backupFolder)).toEqual([dayName(13), `${dayName(13)}.clave`]);
  });

  it('con 10 copias anteriores quita la más vieja con su .clave y no toca datos.db.clave', () => {
    for (let day = 1; day <= 10; day++) writeCopyPair(backupFolder, dayName(day));
    writeFileSync(inBackup(KEY_FILE_NAME), 'no se toca');

    backUp();

    const names = filesIn(backupFolder);
    expect(names).not.toContain(dayName(1));
    expect(names).not.toContain(`${dayName(1)}.clave`);
    expect(names).toContain(dayName(2));
    expect(names).toContain(`${dayName(2)}.clave`);
    expect(names).toContain(`${dayName(13)}.clave`);
    expect(names).toContain(KEY_FILE_NAME);
    expect(readFileSync(inData(KEY_FILE_NAME)).length).toBeGreaterThan(0);
  });
});

describe('poda de copias con su .clave', () => {
  const options = (keepName: string) => ({ keep: 2, keepName, isDevelopment: false });

  it('diarias: borra cada copia sobrante con su .clave y deja las demás', () => {
    for (let day = 1; day <= 3; day++) writeCopyPair(backupFolder, dayName(day));
    writeFileSync(inBackup(KEY_FILE_NAME), 'no se toca');

    removeSurplusCopies(backupFolder, 'daily', options(dayName(3)));

    expect(filesIn(backupFolder)).toEqual(
      [KEY_FILE_NAME, dayName(2), `${dayName(2)}.clave`, dayName(3), `${dayName(3)}.clave`].sort(),
    );
  });

  it('previas a restaurar: borra el par y nunca datos.db.clave', () => {
    const names = [1, 2, 3].map((n) => preRestoreCopyName('2026-12-13' as IsoDate, n));
    for (const name of names) writeCopyPair(dataFolder, name);
    const realKeyFile = readFileSync(keyFilePath);

    removeSurplusCopies(dataFolder, 'pre-restore', options(names[2] as string));

    expect(filesIn(dataFolder)).not.toContain(names[0]);
    expect(filesIn(dataFolder)).not.toContain(`${names[0]}.clave`);
    expect(filesIn(dataFolder)).toContain(`${names[1]}.clave`);
    expect(filesIn(dataFolder)).toContain(`${names[2]}.clave`);
    expect(readFileSync(keyFilePath).equals(realKeyFile)).toBe(true);
  });

  it('previas a migrar: borra el par y nunca datos.db.clave', () => {
    const names = [1, 2, 3].map((version) => `datos.db.desde-v${version}-2026-12-1${version}.bak`);
    for (const name of names) writeCopyPair(dataFolder, name);

    removeSurplusCopies(dataFolder, 'pre-migration', {
      keep: 2,
      keepName: names[2] as string,
      isDevelopment: false,
    });

    expect(filesIn(dataFolder)).not.toContain(names[0]);
    expect(filesIn(dataFolder)).not.toContain(`${names[0]}.clave`);
    expect(filesIn(dataFolder)).toContain(KEY_FILE_NAME);
    expect(filesIn(dataFolder)).toContain(`${names[2]}.clave`);
  });

  it('si no se puede borrar la copia, su .clave se conserva y el fallo se avisa', () => {
    for (let day = 1; day <= 3; day++) writeCopyPair(backupFolder, dayName(day));
    faults.onRemove = (path) => {
      if (path === inBackup(dayName(1))) {
        throw Object.assign(new Error('simulado'), { code: 'EBUSY' });
      }
    };

    expect(() => removeSurplusCopies(backupFolder, 'daily', options(dayName(3)))).toThrow(
      AggregateError,
    );
    expect(filesIn(backupFolder)).toContain(dayName(1));
    expect(filesIn(backupFolder)).toContain(`${dayName(1)}.clave`);
  });

  it('un .clave sin su copia no se borra', () => {
    writeFileSync(inBackup(`${dayName(1)}.clave`), 'huérfano');
    for (let day = 2; day <= 5; day++) writeCopyPair(backupFolder, dayName(day));

    removeSurplusCopies(backupFolder, 'daily', options(dayName(5)));

    expect(filesIn(backupFolder)).toContain(`${dayName(1)}.clave`);
  });
});

describe('copia previa a migrar con la base cifrada', () => {
  function seedEncryptedVersionOne(name: string): void {
    const seeded = openDatabase(inData(name), [createNote], { isDevelopment: false, key });
    seeded.prepare('INSERT INTO nota (texto) VALUES (?)').run(INVENTED_NOTE);
    seeded.close();
  }

  it('crea la copia cifrada con su .clave y la migración termina', () => {
    seedEncryptedVersionOne('migrar.db');

    const migrated = track(
      openDatabase(inData('migrar.db'), [createNote, addColor], {
        isDevelopment: false,
        key,
        keyFilePath,
      }),
    );

    expect(migrated.pragma('user_version', { simple: true })).toBe(2);
    const copyName = filesIn(dataFolder).find((name) => name.endsWith('.bak')) ?? '';
    expect(copyName).toMatch(/^migrar\.db\.desde-v1-\d{4}-\d{2}-\d{2}\.bak$/);
    expect(filesIn(dataFolder)).toContain(copyName);
    expect(filesIn(dataFolder)).toContain(`${copyName}.clave`);
    expect(readFileSync(inData(`${copyName}.clave`)).equals(readFileSync(keyFilePath))).toBe(true);
    const copy = openCopy(inData(copyName), key);
    expect(notesOf(copy)).toEqual([INVENTED_NOTE]);
    expect(copy.pragma('user_version', { simple: true })).toBe(1);
    expect(() => notesOf(openCopy(inData(copyName), undefined))).toThrow();
  });

  it('con la clave pero sin ruta del archivo de clave no migra y no escribe copias', () => {
    seedEncryptedVersionOne('migrar.db');
    const before = filesIn(dataFolder);

    const error = catchError(() =>
      openDatabase(inData('migrar.db'), [createNote, addColor], { isDevelopment: false, key }),
    );

    expect(error).toBeInstanceOf(PremigrationCopyError);
    expect(filesIn(dataFolder)).toEqual(before);
    const reopened = track(
      openDatabase(inData('migrar.db'), [createNote], { isDevelopment: false, key }),
    );
    expect(reopened.pragma('user_version', { simple: true })).toBe(1);
  });

  it('con el archivo de clave ausente no migra y no deja copias', () => {
    seedEncryptedVersionOne('migrar.db');
    rmSync(keyFilePath);
    const before = filesIn(dataFolder);

    const error = catchError(() =>
      openDatabase(inData('migrar.db'), [createNote, addColor], {
        isDevelopment: false,
        key,
        keyFilePath,
      }),
    );

    expect(error).toBeInstanceOf(PremigrationCopyError);
    expect(filesIn(dataFolder)).toEqual(before);
  });

  it('una base nueva con clave no necesita copia ni archivo de clave', () => {
    const fresh = track(
      openDatabase(inData('nueva.db'), [createNote, addColor], { isDevelopment: false, key }),
    );

    expect(fresh.pragma('user_version', { simple: true })).toBe(2);
    expect(filesIn(dataFolder).filter((name) => name.includes('.bak'))).toEqual([]);
  });
});
