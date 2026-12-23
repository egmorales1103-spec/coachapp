import { describe, expect, it } from 'vitest';
import { type Box, frameBox, projectPoint, trimBox } from '../src/body/logic/framing';
import { placeLabel } from '../src/body/logic/label-placement';
import { facingSide, MUSCLE_VIEWS, nearestHalf, viewFor } from '../src/body/logic/muscle-views';
import { cameraPosition, OrbitRig, wrapAngle } from '../src/body/logic/orbit';
import { MUSCLES } from '../src/shared/platform/muscles';

const LENS = { fieldOfView: 0.42, aspect: 1.6 };
const BODY: Box = { min: [-0.35, 0, -0.15], max: [0.35, 1.65, 0.2] };
const LIMITS = {
  minElevation: -0.2,
  maxElevation: 0.9,
  minDistance: 0.5,
  maxDistance: 5,
  targetRadius: 0.3,
  targetBottom: 0,
  targetTop: 1.7,
};
const START = { azimuth: 0, elevation: 0, distance: 4, target: [0, 0.8, 0] as const };

const settle = (rig: OrbitRig, steps = 600) => {
  let count = 0;
  while (rig.step(1 / 60) && count < steps) count += 1;
  return count;
};

describe('encuadre', () => {
  it.each([
    ['ancho', 1.6],
    ['de celular', 0.6],
  ])('deja la caja completa dentro de un lienzo %s', (_name, aspect) => {
    const margins = { top: 0.05, right: 0.05, bottom: 0.15, left: 0.05 };
    for (const azimuth of [0, 0.7, Math.PI, -2]) {
      const pose = frameBox(BODY, azimuth, 0.1, { ...LENS, aspect }, margins);
      for (const x of [BODY.min[0], BODY.max[0]]) {
        for (const y of [BODY.min[1], BODY.max[1]]) {
          for (const z of [BODY.min[2], BODY.max[2]]) {
            const point = projectPoint([x, y, z], pose, { ...LENS, aspect });
            expect(point.x).toBeGreaterThan(0);
            expect(point.x).toBeLessThan(1);
            expect(point.y).toBeGreaterThan(0);
            expect(point.y).toBeLessThan(1);
          }
        }
      }
    }
  });

  it('recorta el equipo ancho para no achicar el cuerpo', () => {
    const bar: Box = { min: [-1.1, 1.2, 0], max: [1.1, 1.6, 0.1] };
    expect(trimBox(bar, BODY, 0.1).max[0]).toBeCloseTo(0.45);
  });

  it('muestra desde atrás los músculos de la espalda y los refleja por lado', () => {
    for (const { id, side } of MUSCLES) {
      const isBetweenSides = Math.abs(Math.cos(MUSCLE_VIEWS[id].azimuth)) < 0.4;
      if (!isBetweenSides) expect(facingSide(viewFor(id, 'L').azimuth), id).toBe(side);
      expect(viewFor(id, 'R').azimuth).toBe(-viewFor(id, 'L').azimuth);
      expect(MUSCLE_VIEWS[id].coveredBy).not.toContain(id);
    }
    expect(nearestHalf(0.4)).toBe('L');
    expect(nearestHalf(-2)).toBe('R');
  });

  it('mantiene la etiqueta dentro del lienzo', () => {
    const stage = { width: 320, height: 300 };
    for (const anchor of [
      { x: 5, y: 5 },
      { x: 315, y: 295 },
      { x: 160, y: 150 },
    ]) {
      const { left, top } = placeLabel(anchor, { width: 130, height: 30 }, stage);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + 130).toBeLessThanOrEqual(stage.width);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top + 30).toBeLessThanOrEqual(stage.height);
    }
  });
});

describe('cámara', () => {
  it('viaja por el camino corto y termina exactamente en la meta', () => {
    const rig = new OrbitRig({ ...START, azimuth: 3 }, LIMITS);
    rig.travelTo({ ...START, azimuth: -3, distance: 2 });
    rig.step(0.4);
    expect(Math.abs(wrapAngle(rig.pose.azimuth - 3))).toBeLessThan(0.3);
    settle(rig);
    expect(rig.pose).toEqual({ ...START, azimuth: -3, distance: 2 });
    expect(rig.step(1 / 60)).toBe(false);
  });

  it('gira con inercia, se detiene y vuelve al límite de altura', () => {
    const rig = new OrbitRig(START, LIMITS);
    rig.grab();
    rig.rotateBy(0, 1);
    expect(rig.pose.elevation).toBeGreaterThan(LIMITS.maxElevation);
    rig.release(3, 0);
    expect(settle(rig)).toBeLessThan(600);
    expect(rig.pose.azimuth).toBeGreaterThan(0.3);
    expect(rig.pose.elevation).toBeCloseTo(LIMITS.maxElevation, 3);
  });

  it('respeta los límites del acercamiento y avisa cuando ya no hay más', () => {
    const rig = new OrbitRig(START, LIMITS);
    rig.zoomBy(0.001);
    settle(rig);
    expect(rig.pose.distance).toBeCloseTo(LIMITS.minDistance);
    expect(rig.canZoom(0.8)).toBe(false);
    expect(rig.canZoom(1.2)).toBe(true);
  });

  it('un arrastre interrumpe el viaje donde está', () => {
    const rig = new OrbitRig(START, LIMITS);
    rig.travelTo({ ...START, distance: 1 });
    rig.step(0.4);
    const { distance } = rig.pose;
    rig.grab();
    rig.step(0.4);
    expect(rig.pose.distance).toBeCloseTo(distance);
  });

  it('ubica el frente en +Z y el costado izquierdo en +X', () => {
    expect(cameraPosition(START)[2]).toBeCloseTo(4);
    expect(cameraPosition({ ...START, azimuth: Math.PI / 2 })[0]).toBeCloseTo(4);
  });
});
