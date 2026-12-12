import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { describe, expect, it } from 'vitest';
import {
  type CopyKind,
  copiesToRemove,
  DAILY_BACKUPS_KEPT,
  dailyBackupName,
  FOLDER_COPIES_KEPT,
  needsDailyBackup,
  parseCopyName,
  preRestoreCopyName,
} from '../src/main/backup/rules';
import { createPremigrationCopy } from '../src/main/db/premigration-copy';
import { type IsoDate, parseIsoDate } from '../src/shared/rules/date';

function isoDate(text: string): IsoDate {
  const parsed = parseIsoDate(text);
  if (!parsed.ok) throw new Error(`Fecha de prueba inválida: ${text}`);
  return parsed.value;
}

const dayOfDecember = (day: number) => isoDate(`2026-12-${String(day).padStart(2, '0')}`);
const decemberDailies = (count: number) =>
  Array.from({ length: count }, (_, index) => dailyBackupName(dayOfDecember(index + 1)));
const preMigration = (version: number, date: string, suffix = '') =>
  `datos.db.desde-v${version}-${date}${suffix}.bak`;
const shuffled = (names: string[]) => [
  ...names.filter((_, index) => index % 2 === 1).reverse(),
  ...names.filter((_, index) => index % 2 === 0),
];

function removeDailies(names: string[], keepName: string, isDevelopment = false) {
  return copiesToRemove(names, 'daily', { keep: DAILY_BACKUPS_KEPT, keepName, isDevelopment });
}

function removeFolderCopies(names: string[], kind: CopyKind, keepName: string) {
  return copiesToRemove(names, kind, { keep: FOLDER_COPIES_KEPT, keepName, isDevelopment: false });
}

const FOREIGN_NAMES = [
  'foto.jpg',
  'datos.db',
  'datos.db-wal',
  'respaldo.json',
  'respaldo-2026-12-11.db',
  'Coachapp-respaldo-2026-12-11.db',
  'coachapp-respaldo-2026-12-11.DB',
  'coachapp-respaldo-2026-02-30.db',
  'coachapp-respaldo-2026-13-01.db',
  'coachapp-respaldo-2026-1-01.db',
  'coachapp-respaldo-2026-12-11.db.parcial',
  'coachapp-respaldo-2026-12-11.db.clave',
  'coachapp-respaldo-2026-12-11-2.db',
  'coachapp-respaldo-2026-12-11 (1).db',
  'copia de coachapp-respaldo-2026-12-11.db',
  'coachapp-respaldo-2026-12-11.db\n',
  'C:\\respaldos\\coachapp-respaldo-2026-12-11.db',
  'datos.db.desde-v1-2026-12-11.bak.parcial',
  'datos.db.desde-v1-2026-02-30.bak',
  'datos.db.desde-v0-2026-12-11.bak',
  'datos.db.desde-v1-2026-12-11-1.bak',
  'datos.db.desde-v1-2026-12-11-02.bak',
  'datos.db.desde-v1-2026-12-11.BAK',
  'datos-ficticios.db.desde-v1-2026-12-11.bak',
  'otra.db.desde-v1-2026-12-11.bak',
  'datos.db.antes-de-restaurar-2026-12-11.bak.parcial',
  'datos.db.antes-de-restaurar-2026-02-30.bak',
  'datos.db.antes-de-restaurar-2026-12-11-0.bak',
  '',
];

describe('nombres de las copias', () => {
  it('la diaria lleva la carpeta de datos y la fecha, y se vuelve a leer', () => {
    const name = dailyBackupName(isoDate('2026-12-11'));
    expect(name).toBe('coachapp-respaldo-2026-12-11.db');
    expect(parseCopyName(name)).toEqual({
      kind: 'daily',
      date: '2026-12-11',
      sequence: 1,
      fromVersion: null,
    });
  });

  it.each([
    [1, 'datos.db.antes-de-restaurar-2026-12-11.bak'],
    [2, 'datos.db.antes-de-restaurar-2026-12-11-2.bak'],
    [10, 'datos.db.antes-de-restaurar-2026-12-11-10.bak'],
  ])('la previa a restaurar número %i se arma y se vuelve a leer', (sequence, expected) => {
    const name = preRestoreCopyName(isoDate('2026-12-11'), sequence);
    expect(name).toBe(expected);
    expect(parseCopyName(name)).toEqual({
      kind: 'pre-restore',
      date: '2026-12-11',
      sequence,
      fromVersion: null,
    });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'con repetición %s no arma un nombre',
    (sequence) => {
      expect(() => preRestoreCopyName(isoDate('2026-12-11'), sequence)).toThrow(RangeError);
    },
  );

  it('reconoce los nombres que genera la copia previa a migrar, con y sin repetición', () => {
    const folder = mkdtempSync(join(tmpdir(), 'coachapp-'));
    const db = new Database(':memory:');
    try {
      db.pragma('user_version = 1');
      const copyDate = new Date(2026, 11, 11);
      createPremigrationCopy(db, join(folder, 'datos.db'), 1, copyDate);
      createPremigrationCopy(db, join(folder, 'datos.db'), 1, copyDate);

      const parsed = readdirSync(folder).map(parseCopyName);

      expect(parsed).toHaveLength(2);
      expect(parsed).toEqual(
        expect.arrayContaining(
          [1, 2].map((sequence) => ({
            kind: 'pre-migration',
            date: '2026-12-11',
            sequence,
            fromVersion: 1,
          })),
        ),
      );
    } finally {
      db.close();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it.each(FOREIGN_NAMES)('«%s» no es una copia', (name) => {
    expect(parseCopyName(name)).toBeNull();
  });
});

describe('si hoy toca la copia diaria', () => {
  const today = isoDate('2026-12-11');

  it('no, si ya hay una de hoy', () => {
    expect(needsDailyBackup(['foto.jpg', dailyBackupName(today)], today)).toBe(false);
  });

  it.each([
    ['la lista está vacía', []],
    ['solo hay de otros días', decemberDailies(10)],
    ['solo hay un parcial de hoy', ['coachapp-respaldo-2026-12-11.db.parcial']],
    ['el nombre de hoy está en mayúsculas', ['COACHAPP-RESPALDO-2026-12-11.DB']],
    [
      'hoy solo hay copias de otro tipo',
      [preMigration(1, '2026-12-11'), preRestoreCopyName(today, 1)],
    ],
  ])('sí, si %s', (_case, names) => {
    expect(needsDailyBackup(names, today)).toBe(true);
  });
});

describe('copias que se quitan', () => {
  it('de 12 diarias quita las 2 más viejas, sin importar el orden de la lista', () => {
    const names = decemberDailies(12);
    expect(removeDailies(shuffled(names), dailyBackupName(dayOfDecember(12)))).toEqual(
      names.slice(0, 2),
    );
  });

  it.each([0, 1, 9, 10])('con %i diarias no quita ninguna', (count) => {
    expect(removeDailies(decemberDailies(count), dailyBackupName(dayOfDecember(10)))).toEqual([]);
  });

  it('ordena por la fecha del nombre aunque cambien el mes y el año', () => {
    const names = ['2027-01-02', '2026-12-31', '2026-09-30', '2027-01-01'].map((date) =>
      dailyBackupName(isoDate(date)),
    );
    const removed = copiesToRemove(names, 'daily', {
      keep: 2,
      keepName: dailyBackupName(isoDate('2027-01-02')),
      isDevelopment: false,
    });
    expect(removed).toEqual(['coachapp-respaldo-2026-09-30.db', 'coachapp-respaldo-2026-12-31.db']);
  });

  it('de 5 previas a migrar de versiones distintas quita las 2 más viejas y no toca las diarias', () => {
    const copies = [1, 2, 3, 4, 5].map((version) => preMigration(version, `2026-12-0${version}`));
    const names = shuffled([...decemberDailies(12), ...copies]);
    expect(removeFolderCopies(names, 'pre-migration', preMigration(5, '2026-12-05'))).toEqual(
      copies.slice(0, 2),
    );
  });

  it('de las previas a migrar conserva la más reciente de cada una de las últimas 3 versiones', () => {
    const names = [
      preMigration(2, '2026-12-11', '-3'),
      preMigration(1, '2026-12-11'),
      preMigration(2, '2026-12-11', '-2'),
      preMigration(2, '2026-12-11'),
    ];
    expect(removeFolderCopies(names, 'pre-migration', preMigration(2, '2026-12-11', '-3'))).toEqual(
      [preMigration(2, '2026-12-11'), preMigration(2, '2026-12-11', '-2')],
    );
  });

  it('de las previas a migrar conserva siempre la recién hecha aunque no sea la más reciente de su versión', () => {
    const date = '2026-12-11';
    const names = [preMigration(1, date, '-2'), preMigration(1, date)];
    expect(removeFolderCopies(names, 'pre-migration', preMigration(1, date))).toEqual([]);
  });

  it('en la misma fecha, la de mayor repetición es la más nueva', () => {
    const date = '2026-12-11';
    const names = ['-10', '-3', '', '-2', '-9'].map((suffix) => preMigration(1, date, suffix));
    expect(removeFolderCopies(names, 'pre-migration', preMigration(1, date, '-10'))).toEqual(
      ['', '-2', '-3', '-9'].map((suffix) => preMigration(1, date, suffix)),
    );
  });

  it('en la misma fecha, la de una versión posterior es la más nueva', () => {
    const date = '2026-12-11';
    const names = [
      preMigration(10, date),
      preMigration(2, date),
      preMigration(1, date, '-3'),
      preMigration(1, date),
      preMigration(1, date, '-2'),
    ];
    expect(removeFolderCopies(names, 'pre-migration', preMigration(10, date))).toEqual([
      preMigration(1, date),
      preMigration(1, date, '-2'),
    ]);
  });

  it('quita las previas a restaurar sin tocar las de otros tipos', () => {
    const copies = [1, 2, 3, 4].map((day) => preRestoreCopyName(dayOfDecember(day), 1));
    const names = [...decemberDailies(12), preMigration(1, '2026-01-01'), ...copies];
    expect(
      removeFolderCopies(names, 'pre-restore', preRestoreCopyName(dayOfDecember(4), 1)),
    ).toEqual(copies.slice(0, 1));
  });

  it('un nombre repetido en la lista cuenta una sola vez', () => {
    const names = decemberDailies(11);
    expect(removeDailies([...names, ...names], dailyBackupName(dayOfDecember(11)))).toEqual(
      names.slice(0, 1),
    );
  });

  it.each([
    ['daily', dailyBackupName(dayOfDecember(11))],
    ['pre-migration', preMigration(1, '2026-12-11')],
    ['pre-restore', preRestoreCopyName(dayOfDecember(11), 1)],
  ] as const)('al quitar copias %s nunca marca un archivo ajeno', (kind, newCopy) => {
    const names = [...FOREIGN_NAMES, newCopy];
    expect(
      copiesToRemove(names, kind, { keep: 1, keepName: newCopy, isDevelopment: false }),
    ).toEqual([]);
  });

  it('con el reloj atrasado no quita ninguna', () => {
    const newCopy = dailyBackupName(isoDate('2026-11-01'));
    expect(removeDailies([...decemberDailies(10), newCopy], newCopy)).toEqual([]);
  });

  it('basta una copia con fecha posterior, aunque sobren muchas más viejas', () => {
    const newCopy = dailyBackupName(dayOfDecember(12));
    const names = [...decemberDailies(12), dailyBackupName(isoDate('2027-01-01'))];
    expect(removeDailies(names, newCopy)).toEqual([]);
  });

  it('una copia de otro tipo con fecha futura no frena nada', () => {
    const names = [
      ...decemberDailies(11),
      preMigration(1, '2027-01-01'),
      preRestoreCopyName(isoDate('2027-01-01'), 1),
    ];
    expect(removeDailies(names, dailyBackupName(dayOfDecember(11)))).toEqual(decemberDailies(1));
  });

  it('con la misma fecha que la nueva se sigue podando y no quita la recién hecha', () => {
    const date = '2026-12-11';
    const newCopy = preMigration(1, date);
    const sameDay = [preMigration(1, date, '-2'), preMigration(2, date)];
    expect(
      copiesToRemove([newCopy, ...sameDay], 'pre-migration', {
        keep: 1,
        keepName: newCopy,
        isDevelopment: false,
      }),
    ).toEqual([preMigration(1, date, '-2')]);
  });

  it.each([
    ['está vacío', ''],
    ['llega con ruta', `C:\\respaldos\\${dailyBackupName(dayOfDecember(12))}`],
    ['es un parcial', `${dailyBackupName(dayOfDecember(12))}.parcial`],
    ['es de otro tipo', preMigration(1, '2026-12-12')],
  ])('si el nombre de la recién hecha %s no quita ninguna', (_case, keepName) => {
    expect(removeDailies(decemberDailies(12), keepName)).toEqual([]);
  });

  it('en desarrollo no quita ninguna', () => {
    expect(removeDailies(decemberDailies(31), dailyBackupName(dayOfDecember(31)), true)).toEqual(
      [],
    );
  });

  it.each([0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'con keep %s lanza un error, también en desarrollo',
    (keep) => {
      for (const isDevelopment of [false, true]) {
        expect(() =>
          copiesToRemove(decemberDailies(12), 'daily', { keep, keepName: '', isDevelopment }),
        ).toThrow(RangeError);
      }
    },
  );

  it('no modifica la lista que recibe', () => {
    const names = shuffled(decemberDailies(12));
    const before = [...names];
    removeDailies(names, dailyBackupName(dayOfDecember(12)));
    expect(names).toEqual(before);
  });
});
