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

const boxCorners = ({ min, max }: Box): Vector[] =>
  [min[0], max[0]].flatMap((x) =>
    [min[1], max[1]].flatMap((y) => [min[2], max[2]].map((z): Vector => [x, y, z])),
  );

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

const usable = (first: number, second: number): number => clamp(1 - first - second, 0.2, 1);

export function frameBox(
  box: Box,
  azimuth: number,
  elevation: number,
  { fieldOfView, aspect }: Lens,
  margins: Margins = NO_MARGINS,
): OrbitPose {
  const center = boxCenter(box);
  const { right, up, back } = cameraAxes(azimuth, elevation);
  const tanY = Math.tan(fieldOfView / 2);
  const tanX = tanY * aspect;
  const heightShare = usable(margins.top, margins.bottom);
  const widthShare = usable(margins.left, margins.right);
  let distance = 0;
  for (const corner of boxCorners(box)) {
    const offset: Vector = [corner[0] - center[0], corner[1] - center[1], corner[2] - center[2]];
    const depth = dot(offset, back);
    distance = Math.max(
      distance,
      depth + Math.abs(dot(offset, right)) / (tanX * widthShare),
      depth + Math.abs(dot(offset, up)) / (tanY * heightShare),
    );
  }
  const shiftUp = (margins.top - margins.bottom) * tanY * distance;
  const shiftRight = (margins.right - margins.left) * tanX * distance;
  return {
    azimuth,
    elevation,
    distance,
    target: [
      center[0] + right[0] * shiftRight + up[0] * shiftUp,
      center[1] + right[1] * shiftRight + up[1] * shiftUp,
      center[2] + right[2] * shiftRight + up[2] * shiftUp,
    ],
  };
}

export function projectPoint(
  point: Vector,
  pose: OrbitPose,
  { fieldOfView, aspect }: Lens,
): { x: number; y: number } {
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
