import type { Intersection, Object3D } from 'three';

const TOUCH_RINGS = [7, 14, 22];
const MOUSE_RINGS = [4];
const RAYS_PER_RING = 8;

export interface Pick<Result> {
  result: Result | null;
  hitBody: boolean;
}

export function pickNear<Result>(
  x: number,
  y: number,
  isTouch: boolean,
  cast: (x: number, y: number) => Intersection<Object3D> | undefined,
  read: (hit: Intersection<Object3D>) => Result | null,
): Pick<Result> {
  const direct = cast(x, y);
  const found = direct ? read(direct) : null;
  if (found) return { result: found, hitBody: true };
  for (const radius of isTouch ? TOUCH_RINGS : MOUSE_RINGS) {
    for (let ray = 0; ray < RAYS_PER_RING; ray += 1) {
      const angle = (ray / RAYS_PER_RING) * Math.PI * 2;
      const hit = cast(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
      const near = hit ? read(hit) : null;
      if (near) return { result: near, hitBody: true };
    }
  }
  return { result: null, hitBody: direct !== undefined };
}
