import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/main/db/migrations';
import { openDatabase } from '../src/main/db/open';
import { loadFictitiousData } from '../src/main/dev/fictitious-data';
import { listRestoreCandidates } from '../src/main/restore/inspect';

let root: string;
let dataFolder: string;
let backupFolder: string;

function writeValidCopy(path: string, migrations = MIGRATIONS): void {
  const db = openDatabase(path, migrations);
  if (migrations === MIGRATIONS) loadFictitiousData(db, () => '2026-12-11');
  db.pragma('journal_mode = DELETE');
  db.close();
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'coachdesk-candidatas-'));
  dataFolder = join(root, 'datos');
  backupFolder = join(root, 'respaldo');
  mkdirSync(dataFolder);
  mkdirSync(backupFolder);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('copias que se pueden restaurar', () => {
  it('junta las diarias y las previas, de la más nueva a la más vieja, con sus cantidades', () => {
    writeValidCopy(join(backupFolder, 'coachapp-respaldo-2026-12-10.db'));
    writeValidCopy(join(backupFolder, 'coachapp-respaldo-2026-12-09.db'));
    writeValidCopy(join(dataFolder, 'datos.db.antes-de-restaurar-2026-12-11-2.bak'));
    writeValidCopy(join(dataFolder, 'datos.db.desde-v3-2026-12-08.bak'), MIGRATIONS.slice(0, 3));

    const candidates = listRestoreCandidates({ dataFolder, backupFolder });

    expect(candidates.map(({ id, kind, date }) => ({ id, kind, date }))).toEqual([
      {
        id: 'data:datos.db.antes-de-restaurar-2026-12-11-2.bak',
        kind: 'pre-restore',
        date: '2026-12-11',
      },
      { id: 'backup:coachapp-respaldo-2026-12-10.db', kind: 'daily', date: '2026-12-10' },
      { id: 'backup:coachapp-respaldo-2026-12-09.db', kind: 'daily', date: '2026-12-09' },
      { id: 'data:datos.db.desde-v3-2026-12-08.bak', kind: 'pre-migration', date: '2026-12-08' },
    ]);
    expect(candidates[0]).toMatchObject({ schemaVersion: MIGRATIONS.length, problem: null });
    expect(candidates[0]?.contactCount).toBeGreaterThan(0);
    expect(candidates[0]?.chargeCount).toBeGreaterThan(0);
    expect(candidates[3]).toMatchObject({ schemaVersion: 3, contactCount: 0, chargeCount: 0 });
  });

  it('marca la copia dañada y la de una versión más nueva sin abortar la lista', () => {
    writeFileSync(join(backupFolder, 'coachapp-respaldo-2026-12-10.db'), 'esto no es una base');
    writeValidCopy(join(backupFolder, 'coachapp-respaldo-2026-12-09.db'));
    const newer = new Database(join(backupFolder, 'coachapp-respaldo-2026-12-08.db'));
    newer.pragma(`user_version = ${MIGRATIONS.length + 1}`);
    newer.close();

    const problems = listRestoreCandidates({ dataFolder, backupFolder }).map(
      ({ date, problem }) => [date, problem],
    );

    expect(problems).toEqual([
      ['2026-12-10', 'unreadable'],
      ['2026-12-09', null],
      ['2026-12-08', 'newer-version'],
    ]);
  });

  it('ignora lo que no es una copia reconocida y no deja archivos nuevos', () => {
    writeValidCopy(join(backupFolder, 'coachapp-respaldo-2026-12-10.db'));
    writeFileSync(join(backupFolder, 'notas.txt'), 'hola');
    writeFileSync(join(dataFolder, 'datos.db'), 'datos en uso');
    const before = [readdirSync(backupFolder), readdirSync(dataFolder)];

    const candidates = listRestoreCandidates({ dataFolder, backupFolder });

    expect(candidates).toHaveLength(1);
    expect([readdirSync(backupFolder), readdirSync(dataFolder)]).toEqual(before);
  });

  it('funciona sin carpeta de respaldo o con la USB desconectada', () => {
    writeValidCopy(join(dataFolder, 'datos.db.desde-v3-2026-12-08.bak'), MIGRATIONS.slice(0, 3));

    expect(listRestoreCandidates({ dataFolder, backupFolder: null })).toHaveLength(1);
    expect(
      listRestoreCandidates({ dataFolder, backupFolder: join(root, 'usb-desconectada') }),
    ).toHaveLength(1);
  });
});
