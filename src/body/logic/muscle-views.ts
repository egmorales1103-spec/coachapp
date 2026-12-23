import { findMuscle, type MuscleId } from '../../shared/platform/muscles';
import { INNER_LAYER } from './layers';

export type BodyHalf = 'L' | 'R';
export type FacingSide = 'front' | 'back';

export interface MuscleView {
  azimuth: number;
  elevation: number;
  framesBothSides: boolean;
  coveredBy: readonly string[];
}

const DEGREE = Math.PI / 180;

const view = (
  azimuth: number,
  elevation: number,
  framesBothSides: boolean,
  muscles: readonly MuscleId[] = [],
): MuscleView => ({
  azimuth: azimuth * DEGREE,
  elevation: elevation * DEGREE,
  framesBothSides,
  coveredBy: muscles.length > 0 ? [...muscles, INNER_LAYER] : [],
});

export const MUSCLE_VIEWS: Readonly<Record<MuscleId, MuscleView>> = {
  'pectoralis-major': view(16, 6, true),
  'serratus-anterior': view(62, 2, false, [
    'latissimus-dorsi',
    'pectoralis-major',
    'triceps-brachii',
    'biceps-brachii',
    'brachialis',
  ]),
  'trapezius-upper': view(158, 16, true),
  'trapezius-middle': view(166, 8, true),
  'trapezius-lower': view(168, 4, true),
  rhomboids: view(164, 8, true, ['trapezius-middle', 'trapezius-lower', 'trapezius-upper']),
  'latissimus-dorsi': view(156, 2, true),
  'teres-major': view(148, 4, false),
  infraspinatus: view(152, 6, false, ['trapezius-lower', 'trapezius-middle', 'deltoid-posterior']),
  'erector-spinae': view(166, 2, true, [
    'latissimus-dorsi',
    'trapezius-middle',
    'trapezius-lower',
    'rhomboids',
  ]),
  'deltoid-anterior': view(34, 8, false),
  'deltoid-lateral': view(82, 8, false),
  'deltoid-posterior': view(142, 8, false),
  'biceps-brachii': view(24, 4, false),
  brachialis: view(58, 2, false, ['biceps-brachii']),
  brachioradialis: view(57, 4, false),
  'triceps-brachii': view(142, 4, false),
  'forearm-flexors': view(8, 2, false),
  'forearm-extensors': view(118, 2, false),
  'rectus-abdominis': view(14, 2, true),
  obliques: view(44, 2, false),
  'gluteus-maximus': view(154, 2, true),
  'gluteus-medius': view(112, 8, false, ['gluteus-maximus']),
  quadriceps: view(20, 2, true),
  adductors: view(-6, -4, true),
  hamstrings: view(160, 0, true),
  gastrocnemius: view(156, 0, true),
  soleus: view(136, 0, false, ['gastrocnemius']),
  'tibialis-anterior': view(26, 2, false),
};

export const FACING_AZIMUTH: Readonly<Record<FacingSide, number>> = { front: 0, back: Math.PI };

export const facingSide = (azimuth: number): FacingSide =>
  Math.cos(azimuth) >= 0 ? 'front' : 'back';

export const nearestHalf = (azimuth: number): BodyHalf => (Math.sin(azimuth) >= 0 ? 'L' : 'R');

export function viewFor(
  muscle: MuscleId,
  half: BodyHalf,
): { azimuth: number; elevation: number; halves: readonly BodyHalf[] } {
  const { azimuth, elevation, framesBothSides } = MUSCLE_VIEWS[muscle];
  return {
    azimuth: half === 'L' ? azimuth : -azimuth,
    elevation,
    halves: framesBothSides ? ['L', 'R'] : [half],
  };
}

export const muscleName = (id: MuscleId): string => findMuscle(id)?.name ?? '';
