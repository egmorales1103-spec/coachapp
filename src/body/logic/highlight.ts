import type { MuscleId } from '../../shared/platform/muscles';
import { type BodyLayer, isPeeled } from './layers';
import { MUSCLE_VIEWS } from './muscle-views';

export interface Highlight {
  glow: number;
  stripes: number;
  hover: number;
  dim: number;
  ghost: number;
}

export type HighlightKey = keyof Highlight;
export const HIGHLIGHT_KEYS: readonly HighlightKey[] = ['glow', 'stripes', 'hover', 'dim', 'ghost'];

export const RESTING: Highlight = { glow: 0, stripes: 0, hover: 0, dim: 0, ghost: 0 };

const FOCUS_DIM = 0.72;
const EXERCISE_DIM = 0.55;
const SECONDARY_GLOW = 0.82;
const EASE_PER_SECOND = 9;
const SETTLED = 0.004;

export function bodyHighlight(
  part: string,
  selected: MuscleId | null,
  hovered: MuscleId | null,
  layer: BodyLayer = 'surface',
): Highlight {
  const isLifted = layer === 'deep' && isPeeled(part);
  if (!selected) {
    return { ...RESTING, ghost: isLifted ? 1 : 0, hover: part === hovered && !isLifted ? 1 : 0 };
  }
  if (part === selected) return { ...RESTING, glow: 1, hover: part === hovered ? 1 : 0 };
  const isCovering = isLifted || MUSCLE_VIEWS[selected].coveredBy.includes(part);
  return {
    ...RESTING,
    dim: FOCUS_DIM,
    ghost: isCovering ? 1 : 0,
    hover: part === hovered && !isCovering ? 1 : 0,
  };
}

export type ExerciseRole = 'primary' | 'secondary' | 'resting';

export function exerciseRole(
  part: string,
  primary: readonly string[],
  secondary: readonly string[],
): ExerciseRole {
  if (primary.includes(part)) return 'primary';
  return secondary.includes(part) ? 'secondary' : 'resting';
}

export const ROLE_HIGHLIGHTS: Readonly<Record<ExerciseRole, Highlight>> = {
  primary: { ...RESTING, glow: 1 },
  secondary: { ...RESTING, glow: SECONDARY_GLOW, stripes: 1 },
  resting: { ...RESTING, dim: EXERCISE_DIM },
};

export function easeHighlight(
  current: Highlight,
  goal: Highlight,
  seconds: number,
): { value: Highlight; isMoving: boolean } {
  const amount = 1 - Math.exp(-EASE_PER_SECOND * seconds);
  let isMoving = false;
  const value = { ...goal };
  for (const key of HIGHLIGHT_KEYS) {
    const gap = goal[key] - current[key];
    if (Math.abs(gap) < SETTLED) continue;
    value[key] = current[key] + gap * amount;
    isMoving = true;
  }
  return { value, isMoving };
}
