export interface BodyMapShape {
  id: string;
  path: string;
}

export interface BodyMapSide {
  width: number;
  height: number;
  shapes: readonly BodyMapShape[];
}

export const BODY_MAP: Readonly<Record<'front' | 'back', BodyMapSide>> = {
  front: { width: 100, height: 200, shapes: [] },
  back: { width: 100, height: 200, shapes: [] },
};
