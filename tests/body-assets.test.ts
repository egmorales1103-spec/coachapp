import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EXERCISES } from '../src/shared/platform/exercises';
import { MUSCLES } from '../src/shared/platform/muscles';
import { type ClipReport, inspectFolder, readAsset } from '../tools/3d/inspect-clips';

const FOLDER = 'src/body-assets';
const SLOW = 60_000;
const LEVELS = ['high', 'medium', 'low'] as const;
const PRIVATE_PARTS = /penis|scrot|testi|nipple|genital|areola/i;

const manifest = JSON.parse(readFileSync(join(FOLDER, 'manifest.json'), 'utf8')) as {
  body: Record<(typeof LEVELS)[number], { file: string; bytes: number }>;
  muscles: { id: string; nodes: string[] }[];
  exercises: Record<string, { file: string }>;
};

describe('cuerpo 3D', () => {
  it('trae los mismos músculos que el catálogo', () => {
    expect(manifest.muscles.map(({ id }) => id).sort()).toEqual(MUSCLES.map(({ id }) => id).sort());
  });

  it.each(LEVELS)(
    'el nivel %s trae los nodos de cada músculo y el mismo esqueleto',
    async (level) => {
      const { file, bytes } = manifest.body[level];
      const root = (await readAsset(join(FOLDER, file))).getRoot();
      const names = root.listNodes().map((node) => node.getName());
      const reference = (await readAsset(join(FOLDER, manifest.body.high.file))).getRoot();
      expect(names).toEqual(expect.arrayContaining(manifest.muscles.flatMap(({ nodes }) => nodes)));
      expect(names.filter((name) => PRIVATE_PARTS.test(name))).toEqual([]);
      expect(
        root
          .listSkins()[0]
          ?.listJoints()
          .map((joint) => joint.getName()),
      ).toEqual(
        reference
          .listSkins()[0]
          ?.listJoints()
          .map((joint) => joint.getName()),
      );
      expect(statSync(join(FOLDER, file)).size).toBe(bytes);
    },
    SLOW,
  );
});

describe('equipo 3D', () => {
  it('deja libre la transformación de cada raíz para que la mueva el clip', async () => {
    const root = (await readAsset(join(FOLDER, 'equipment.glb'))).getRoot();
    const pieces = root.listScenes()[0]?.listChildren() ?? [];
    expect(pieces.map((node) => node.getName()).sort()).toEqual(
      ['barbell', 'bench', 'dumbbell', 'mat', 'pullup-bar'].sort(),
    );
    for (const node of pieces) {
      expect(node.getTranslation()).toEqual([0, 0, 0]);
      expect(node.getRotation()).toEqual([0, 0, 0, 1]);
      expect(node.getScale()).toEqual([1, 1, 1]);
    }
  });
});

describe('ejercicios 3D', () => {
  let reports: Map<string, ClipReport & { problems: string[] }>;
  beforeAll(async () => {
    reports = await inspectFolder(FOLDER);
  }, SLOW);

  it('todos están en el catálogo', () => {
    const known = EXERCISES.map(({ id }) => id);
    expect(Object.keys(manifest.exercises).filter((id) => !known.includes(id))).toEqual([]);
  });

  it.each(Object.keys(manifest.exercises))(
    '%s no desliza, no atraviesa nada y cierra el ciclo',
    (id) => {
      expect(reports.get(id)?.problems).toEqual([]);
    },
  );
});
