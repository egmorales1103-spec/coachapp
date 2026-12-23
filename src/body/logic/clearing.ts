import type { Box } from './framing';
import type { Vector } from './orbit';

export interface Clearing {
  center: Vector;
  half: Vector;
}

export const CLEARING_FADE = 0.075;
const EVERYWHERE = 100;

export const OPEN_CLEARING: Clearing = {
  center: [0, 0, 0],
  half: [EVERYWHERE, EVERYWHERE, EVERYWHERE],
};

export const clearingAround = ({ min, max }: Box): Clearing => ({
  center: [Math.abs(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  half: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2],
});

export function isCleared([x, y, z]: Vector, { center, half }: Clearing): boolean {
  const beyond = [Math.abs(x), y, z].map((value, axis) =>
    Math.max(Math.abs(value - (center[axis] ?? 0)) - (half[axis] ?? 0), 0),
  );
  return Math.hypot(...beyond) < CLEARING_FADE / 2;
}
