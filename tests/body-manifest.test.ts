import { describe, expect, it } from 'vitest';
import { findReadyExercises, parseManifest } from '../src/body/logic/manifest';

const bodyFile = (level: string) => ({ file: `body-${level}.glb`, triangles: 1000, bytes: 2000 });
const exercise = (overrides: object = {}) => ({
  file: 'exercises/sentadilla-barra.glb',
  duration: 4,
  ready: true,
  equipment: [{ node: 'barbell' }],
  cameras: [{ azimuth: -90, elevation: 0 }],
  ...overrides,
});
const manifest = (exercises: object = {}) => ({
  version: 1,
  body: { high: bodyFile('high'), medium: bodyFile('medium'), low: bodyFile('low') },
  exercises,
});

describe('manifiesto de recursos 3D', () => {
  it('lee los niveles y completa lo que un ejercicio no trae', () => {
    const { body, exercises } = parseManifest(manifest({ 'sentadilla-barra': exercise() }));
    expect(body.medium.file).toBe('body-medium.glb');
    expect(exercises.get('sentadilla-barra')).toEqual({
      file: 'exercises/sentadilla-barra.glb',
      duration: 4,
      isReady: true,
      keyPoses: [0, 2],
      view: 'front',
      equipment: [{ node: 'barbell', as: 'barbell', position: null, quaternion: null }],
      cameras: [{ azimuth: -Math.PI / 2, elevation: 0 }],
    });
  });

  it.each([
    ['otra versión', { ...manifest(), version: 2 }],
    ['sin cuerpo', { version: 1 }],
    ['duración inválida', manifest({ 'sentadilla-barra': exercise({ duration: 0 }) })],
    [
      'posición incompleta',
      manifest({ x: exercise({ equipment: [{ node: 'a', position: [1] }] }) }),
    ],
    ['vacío', null],
  ])('rechaza un manifiesto con %s', (_case, content) => {
    expect(() => parseManifest(content)).toThrow('manifiesto 3D');
  });

  it('anuncia solo los ejercicios listos, conocidos y con sus archivos', () => {
    const parsed = parseManifest(
      manifest({
        'sentadilla-barra': exercise(),
        dominada: exercise({ file: 'exercises/dominada.glb', ready: false }),
        'press-banca': exercise({ file: 'exercises/no-existe.glb' }),
        'ejercicio-inventado': exercise(),
      }),
    );
    const hasFile = (file: string) => file !== 'exercises/no-existe.glb';
    expect(findReadyExercises(parsed, hasFile)).toEqual(['sentadilla-barra']);
    expect(findReadyExercises(parsed, (file) => file !== 'equipment.glb')).toEqual([]);
  });
});
