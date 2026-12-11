import { describe, expect, it } from 'vitest';
import {
  nextPreRestoreSequence,
  parseCopyName,
  preRestoreCopyName,
} from '../src/main/backup/rules';
import { type IsoDate, parseIsoDate } from '../src/shared/rules/date';

function isoDate(text: string): IsoDate {
  const parsed = parseIsoDate(text);
  if (!parsed.ok) throw new Error(`Fecha de prueba inválida: ${text}`);
  return parsed.value;
}

const TODAY = isoDate('2026-12-11');
const copy = (sequence: number, date = TODAY) => preRestoreCopyName(date, sequence);

describe('numeración de las copias antes de restaurar', () => {
  it('empieza en 1 cuando no hay ninguna', () => {
    expect(nextPreRestoreSequence([], TODAY)).toBe(1);
  });

  it('usa el número más alto más uno aunque falten números intermedios', () => {
    expect(nextPreRestoreSequence([copy(1), copy(5)], TODAY)).toBe(6);
    expect(nextPreRestoreSequence([copy(3)], TODAY)).toBe(4);
  });

  it('no repite un número aunque se hayan quitado las copias más viejas', () => {
    expect(nextPreRestoreSequence([copy(4), copy(5), copy(6)], TODAY)).toBe(7);
  });

  it('cuenta solo las copias de ese día y de ese tipo', () => {
    const names = [
      copy(1, isoDate('2026-12-10')),
      copy(9, isoDate('2026-12-12')),
      'datos.db.desde-v2-2026-12-11-7.bak',
      'coachapp-respaldo-2026-12-11.db',
      'notas.txt',
    ];
    expect(nextPreRestoreSequence(names, TODAY)).toBe(1);
  });

  it('cuenta una copia a medias que quedó de un intento anterior', () => {
    expect(nextPreRestoreSequence([`${copy(2)}.parcial`], TODAY)).toBe(3);
  });

  it('el nombre que resulta se reconoce y conserva el número', () => {
    const name = preRestoreCopyName(TODAY, nextPreRestoreSequence([copy(1), copy(2)], TODAY));
    expect(parseCopyName(name)).toMatchObject({ kind: 'pre-restore', date: TODAY, sequence: 3 });
  });
});
