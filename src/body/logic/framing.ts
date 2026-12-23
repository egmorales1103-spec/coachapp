import { cameraPosition, clamp, type OrbitPose, type Vector } from './orbit';

export interface Box {
  min: Vector;
  max: Vector;
}

export interface Lens {
  fieldOfView: number;
  aspect: number;
}

export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_MARGINS: Margins = { top: 0, right: 0, bottom: 0, left: 0 };

export const boxCenter = ({ min, max }: Box): Vector => [
  (min[0] + max[0]) / 2,
  (min[1] + max[1]) / 2,
  (min[2] + max[2]) / 2,
];

export const joinBoxes = (first: Box, second: Box): Box => ({
  min: [
    Math.min(first.min[0], second.min[0]),
    Math.min(first.min[1], second.min[1]),
    Math.min(first.min[2], second.min[2]),
  ],
  max: [
    Math.max(first.max[0], second.max[0]),
    Math.max(first.max[1], second.max[1]),
    Math.max(first.max[2], second.max[2]),
  ],
});

export const boxAround = (points: readonly Vector[]): Box =>
  points.map((point): Box => ({ min: point, max: point })).reduce(joinBoxes);

export function trimBox({ min, max }: Box, around: Box, reach: number): Box {
  const [lowX, lowY, lowZ] = around.min;
  const [highX, highY, highZ] = around.max;
  const trim = ([x, y, z]: Vector): Vector => [
    clamp(x, lowX - reach, highX + reach),
    clamp(y, lowY - reach, highY + reach),
    clamp(z, lowZ - reach, highZ + reach),
  ];
  return { min: trim(min), max: trim(max) };
}

export const boxCorners = ({ min, max }: Box): Vector[] =>
  [min[0], max[0]].flatMap((x) =>
    [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z): Vector => [x, y, z])),
  );

const CLOSE_SHARE = 0.93;

export const touchActionFor = (distance: number, homeDistance: number): 'none' | 'pan-y' =>
  distance < homeDistance * CLOSE_SHARE ? 'none' : 'pan-y';

const dot = (first: Vector, second: Vector): number =>
  first[0] * second[0] + first[1] * second[1] + first[2] * second[2];

export interface CameraAxes {
  right: Vector;
  up: Vector;
  back: Vector;
}

export function cameraAxes(azimuth: number, elevation: number): CameraAxes {
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  return {
    right: [cosA, 0, -sinA],
    up: [-sinA * sinE, cosE, -cosA * sinE],
    back: [sinA * cosE, sinE, cosA * cosE],
  };
}

export function framePoints(
  points: readonly Vector[],
  azimuth: number,
  elevation: number,
  { fieldOfView, aspect }: Lens,
  margins: Margins = NO_MARGINS,
  padding = 0,
): OrbitPose {
  const { right, up, back } = cameraAxes(azimuth, elevation);
  const tanY = Math.tan(fieldOfView / 2);
  const tanX = tanY * aspect;
  const reachFor = (axis: Vector, tangent: number, nearShare: number, farShare: number) => {
    const low = tangent * (1 - 2 * nearShare);
    const high = tangent * (1 - 2 * farShare);
    const lowPadding = padding * Math.hypot(1, low);
    const highPadding = padding * Math.hypot(1, high);
    let lowest = Number.NEGATIVE_INFINITY;
    let highest = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      const offset = dot(point, axis);
      const depth = dot(point, back);
      lowest = Math.max(lowest, depth * low - offset + lowPadding);
      highest = Math.max(highest, depth * high + offset + highPadding);
    }
    return {
      eye: (lowest + highest) / (low + high),
      centerAt: (eye: number) => (highest - eye * high + eye * low - lowest) / 2,
    };
  };
  const horizontal = reachFor(right, tanX, margins.left, margins.right);
  const vertical = reachFor(up, tanY, margins.bottom, margins.top);
  const eye = Math.max(horizontal.eye, vertical.eye);
  const depths = points.map((point) => dot(point, back));
  const middle = (Math.min(...depths) + Math.max(...depths)) / 2;
  const across = horizontal.centerAt(eye);
  const above = vertical.centerAt(eye);
  return {
    azimuth,
    elevation,
    distance: eye - middle,
    target: [
      right[0] * across + up[0] * above + back[0] * middle,
      right[1] * across + up[1] * above + back[1] * middle,
      right[2] * across + up[2] * above + back[2] * middle,
    ],
  };
}

export const frameBox = (
  box: Box,
  azimuth: number,
  elevation: number,
  lens: Lens,
  margins: Margins = NO_MARGINS,
): OrbitPose => framePoints(boxCorners(box), azimuth, elevation, lens, margins);

export function projectPoint(
  point: Vector,
  pose: OrbitPose,
  { fieldOfView, aspect }: Lens,
): ScreenPoint {
  const { right, up, back } = cameraAxes(pose.azimuth, pose.elevation);
  const eye = cameraPosition(pose);
  const offset: Vector = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
  const depth = -dot(offset, back);
  const tanY = Math.tan(fieldOfView / 2);
  return {
    x: 0.5 + dot(offset, right) / (depth * tanY * aspect * 2),
    y: 0.5 - dot(offset, up) / (depth * tanY * 2),
  };
}

export interface ScreenPoint {
  x: number;
  y: number;
}

const CORNER_CUTS = 16;

export const isCornerFree = (corner: ScreenPoint, points: readonly ScreenPoint[]): boolean =>
  Array.from({ length: CORNER_CUTS + 1 }, (_, cut) => {
    const turn = ((Math.PI / 2) * cut) / CORNER_CUTS;
    const along = ({ x, y }: ScreenPoint) => x * Math.cos(turn) + y * Math.sin(turn);
    return points.every((point) => along(point) > along(corner));
  }).includes(true);
