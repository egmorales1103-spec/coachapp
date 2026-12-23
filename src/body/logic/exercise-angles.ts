import type { ExerciseAsset, ExerciseCamera, ExerciseView } from './manifest';

export type CameraSide = ExerciseView | 'free';
export type Angle = ExerciseCamera;

const angle = (azimuth: number, elevation: number): Angle => ({
  azimuth: (azimuth * Math.PI) / 180,
  elevation: (elevation * Math.PI) / 180,
});

const FACING: Readonly<Record<ExerciseView, Angle>> = {
  front: angle(0, 5),
  side: angle(-90, 4),
  back: angle(180, 6),
};

const DEFAULT_OPENING = angle(-40, 8);

const OPENINGS: Readonly<Record<string, Angle>> = {
  'abdominal-crunch': angle(-50, 34),
  'curl-mancuernas': angle(-30, 8),
  dominada: angle(-150, 8),
  'elevacion-lateral': angle(-30, 28),
  'elevacion-talones': angle(-145, 10),
  flexion: angle(-38, 8),
  'hip-thrust': angle(-60, 3),
  'peso-muerto-rumano': angle(-145, 10),
  'press-banca': angle(-145, 36),
  'press-frances': angle(-32, 16),
  'press-hombros-mancuernas': angle(-140, 34),
  'remo-barra': angle(-150, 30),
  'sentadilla-barra': angle(-110, 14),
  zancada: angle(-115, 10),
};

const LYING_VIEWS = { front: angle(22, 16), back: angle(-140, 32) };
const LYING_EXERCISES: ReadonlySet<string> = new Set(['abdominal-crunch', 'flexion', 'hip-thrust']);

const CLEAR_SIDES: Readonly<Record<string, Angle>> = {
  barbell: angle(-76, 20),
  'pullup-bar': angle(-118, 8),
};

export const anglesFor = (
  exerciseId: string,
  { cameras, equipment }: Pick<ExerciseAsset, 'cameras' | 'equipment'>,
): Readonly<Record<CameraSide, Angle>> => ({
  ...FACING,
  ...(LYING_EXERCISES.has(exerciseId) ? LYING_VIEWS : {}),
  free: OPENINGS[exerciseId] ?? cameras[0] ?? DEFAULT_OPENING,
  side: equipment.map(({ node }) => CLEAR_SIDES[node]).find(Boolean) ?? FACING.side,
});
