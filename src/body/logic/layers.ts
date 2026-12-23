import type { MuscleId } from '../../shared/platform/muscles';

export type BodyLayer = 'surface' | 'deep';

export const INNER_LAYER = 'passive.fascia';

const PEELED: ReadonlySet<string> = new Set<MuscleId | typeof INNER_LAYER>([
  'trapezius-upper',
  'trapezius-middle',
  'trapezius-lower',
  'latissimus-dorsi',
  'deltoid-posterior',
  'pectoralis-major',
  'biceps-brachii',
  'gluteus-maximus',
  'gastrocnemius',
  INNER_LAYER,
]);

export const isPeeled = (part: string): boolean => PEELED.has(part);
