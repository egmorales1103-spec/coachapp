import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Accessor, type Document, type Node, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Line3, Matrix4, Quaternion, Vector3 } from 'three';

export const LIMITS = {
  slip: 0.002,
  penetration: 0.005,
  loop: 0.0005,
  imbalance: 0.045,
  bytes: 150_000,
  acceleration: 7,
  jolt: 2.5,
};

export interface Contact {
  joint: string;
  to: string;
}

export interface ClipEntry {
  file: string;
  duration: number;
  contacts: readonly Contact[];
  balanced: boolean;
  load: number;
  equipment: readonly { node: string; as: string; position?: number[]; quaternion?: number[] }[];
}

export interface Finding {
  value: number;
  where: string;
}

export interface ClipReport {
  duration: number;
  bytes: number;
  slip: Finding;
  floor: Finding;
  equipment: Finding;
  loop: Finding;
  imbalance: Finding;
  acceleration: Finding;
  jolt: Finding;
}

interface Cylinder {
  kind: 'cylinder';
  radius: number;
  from: number;
  to: number;
  height: number;
}

interface Slab {
  kind: 'box';
  center: [number, number, number];
  half: [number, number, number];
  round: number;
}

const cylinder = (radius: number, from: number, to: number, height = 0): Cylinder => ({
  kind: 'cylinder',
  radius,
  from,
  to,
  height,
});

const SHAPES: Readonly<Record<string, readonly (Cylinder | Slab)[]>> = {
  barbell: [
    cylinder(0.0143, -0.655, 0.655),
    cylinder(0.0375, 0.655, 0.685),
    cylinder(0.0375, -0.685, -0.655),
    cylinder(0.225, 0.6855, 0.7295),
    cylinder(0.225, -0.7295, -0.6855),
    cylinder(0.025, 0.73, 1.1),
    cylinder(0.025, -1.1, -0.73),
  ],
  dumbbell: [
    cylinder(0.0155, -0.066, 0.066),
    cylinder(0.052, 0.07, 0.134),
    cylinder(0.052, -0.134, -0.07),
  ],
  bench: [{ kind: 'box', center: [0, 0.3875, 0], half: [0.145, 0.0425, 0.61], round: 0.028 }],
  'pullup-bar': [cylinder(0.015, -0.62, 0.62, 2.12)],
  mat: [{ kind: 'box', center: [0, 0.006, 0], half: [0.32, 0.006, 0.915], round: 0.005 }],
};

const SEGMENTS = [
  { from: 'neck', to: 'head', at: 1.1, mass: 0.0694 },
  { from: 'pelvis', to: 'neck', at: 0.5, mass: 0.4346 },
  ...['L', 'R'].flatMap((side) => [
    { from: `upperarm.${side}`, to: `forearm.${side}`, at: 0.577, mass: 0.0271 },
    { from: `forearm.${side}`, to: `hand.${side}`, at: 0.457, mass: 0.0162 },
    { from: `hand.${side}`, to: `middle-1.${side}`, at: 0.79, mass: 0.0061 },
    { from: `thigh.${side}`, to: `shin.${side}`, at: 0.41, mass: 0.1416 },
    { from: `shin.${side}`, to: `foot.${side}`, at: 0.446, mass: 0.0433 },
    { from: `foot.${side}`, to: `toes.${side}`, at: 0.44, mass: 0.0137 },
  ]),
];

const LEVERS = [new Vector3(0, 0, 0), new Vector3(0.08, 0, 0), new Vector3(0, 0.08, 0), new Vector3(0, 0, 0.08)];
const SKIN_SAMPLES = 24;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

export async function readAsset(path: string): Promise<Document> {
  await MeshoptDecoder.ready;
  return io.read(path);
}

const widest = (current: Finding, value: number, where: string): Finding =>
  value > current.value ? { value, where } : current;
const nothing = (): Finding => ({ value: 0, where: '' });

interface Track {
  times: Accessor;
  values: Accessor;
  isRotation: boolean;
}

export class Clip {
  readonly #tracks = new Map<string, Track[]>();
  readonly #nodes: Node[] = [];
  readonly #parents = new Map<string, string>();
  readonly #fixed = new Map<string, Matrix4>();
  readonly times: number[];

  constructor(document: Document) {
    const visit = (node: Node, parent: string | null): void => {
      this.#nodes.push(node);
      if (parent) this.#parents.set(node.getName(), parent);
      for (const child of node.listChildren()) visit(child, node.getName());
    };
    for (const scene of document.getRoot().listScenes())
      for (const node of scene.listChildren()) visit(node, null);
    const [animation] = document.getRoot().listAnimations();
    if (!animation) throw new Error('El archivo no trae animación');
    let longest: Accessor | null = null;
    for (const channel of animation.listChannels()) {
      const name = channel.getTargetNode()?.getName();
      const times = channel.getSampler()?.getInput();
      const values = channel.getSampler()?.getOutput();
      if (!name || !times || !values) throw new Error('La animación tiene un canal incompleto');
      const track = { times, values, isRotation: channel.getTargetPath() === 'rotation' };
      this.#tracks.set(name, [...(this.#tracks.get(name) ?? []), track]);
      if (!longest || times.getCount() > longest.getCount()) longest = times;
    }
    this.times = Array.from(longest?.getArray() ?? []);
  }

  place(name: string, position: number[], quaternion: number[]): void {
    this.#fixed.set(
      name,
      new Matrix4().compose(
        new Vector3().fromArray(position),
        new Quaternion().fromArray(quaternion),
        new Vector3(1, 1, 1),
      ),
    );
  }

  get duration(): number {
    return this.times.at(-1) ?? 0;
  }

  at(time: number): Map<string, Matrix4> {
    const world = new Map<string, Matrix4>(this.#fixed);
    for (const node of this.#nodes) {
      const name = node.getName();
      const position = new Vector3().fromArray(node.getTranslation());
      const turn = new Quaternion().fromArray(node.getRotation());
      for (const { times, values, isRotation } of this.#tracks.get(name) ?? []) {
        const { index, share } = locate(times, time);
        const next = Math.min(index + 1, times.getCount() - 1);
        if (isRotation) {
          turn.fromArray(values.getElement(index, []));
          turn.slerp(new Quaternion().fromArray(values.getElement(next, [])), share).normalize();
        } else {
          position.fromArray(values.getElement(index, []));
          position.lerp(new Vector3().fromArray(values.getElement(next, [])), share);
        }
      }
      const matrix = new Matrix4().compose(position, turn, new Vector3(1, 1, 1));
      const parent = world.get(this.#parents.get(name) ?? '');
      world.set(name, parent ? matrix.premultiply(parent) : matrix);
    }
    return world;
  }
}

function locate(times: Accessor, time: number): { index: number; share: number } {
  const last = times.getCount() - 1;
  let index = 0;
  while (index < last - 1 && times.getScalar(index + 1) <= time) index += 1;
  const start = times.getScalar(index);
  const end = times.getScalar(Math.min(index + 1, last));
  const share = end > start ? Math.min(1, Math.max(0, (time - start) / (end - start))) : 0;
  return { index, share };
}

interface SkinnedPart {
  name: string;
  points: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
}

export class SkinnedBody {
  readonly #parts: SkinnedPart[] = [];
  readonly #joints: string[] = [];
  readonly #inverse: Matrix4[] = [];

  constructor(document: Document) {
    const [skin] = document.getRoot().listSkins();
    const inverse = skin?.getInverseBindMatrices();
    if (!skin || !inverse) throw new Error('El cuerpo no trae esqueleto');
    skin.listJoints().forEach((joint, index) => {
      this.#joints.push(joint.getName());
      this.#inverse.push(new Matrix4().fromArray(inverse.getElement(index, [])));
    });
    for (const node of document.getRoot().listNodes()) {
      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        this.#parts.push({
          name: node.getName(),
          points: Float32Array.from(gather(primitive.getAttribute('POSITION'), 3)),
          joints: Uint16Array.from(gather(primitive.getAttribute('JOINTS_0'), 4)),
          weights: Float32Array.from(gather(primitive.getAttribute('WEIGHTS_0'), 4)),
        });
      }
    }
  }

  get jointNames(): readonly string[] {
    return this.#joints;
  }

  visit(world: Map<string, Matrix4>, each: (part: string, x: number, y: number, z: number) => void) {
    const palette = this.#joints.map((name, index) => {
      const joint = world.get(name);
      const inverse = this.#inverse[index];
      if (!joint || !inverse) throw new Error(`La animación no trae la articulación ${name}`);
      return new Matrix4().multiplyMatrices(joint, inverse).elements;
    });
    for (const { name, points, joints, weights } of this.#parts) {
      for (let vertex = 0; vertex < points.length / 3; vertex += 1) {
        const px = points[vertex * 3] ?? 0;
        const py = points[vertex * 3 + 1] ?? 0;
        const pz = points[vertex * 3 + 2] ?? 0;
        let [x, y, z] = [0, 0, 0];
        for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
          const weight = weights[slot] ?? 0;
          const m = palette[joints[slot] ?? 0];
          if (weight === 0 || !m) continue;
          x += weight * (m[0] * px + m[4] * py + m[8] * pz + m[12]);
          y += weight * (m[1] * px + m[5] * py + m[9] * pz + m[13]);
          z += weight * (m[2] * px + m[6] * py + m[10] * pz + m[14]);
        }
        each(name, x, y, z);
      }
    }
  }
}

function gather(accessor: Accessor | null, size: number): number[] {
  if (!accessor) throw new Error('A la malla le falta un atributo');
  const values: number[] = [];
  const element: number[] = [];
  for (let index = 0; index < accessor.getCount(); index += 1) {
    accessor.getElement(index, element);
    for (let axis = 0; axis < size; axis += 1) values.push(element[axis] ?? 0);
  }
  return values;
}

function depthInside(shape: Cylinder | Slab, point: Vector3): number {
  if (shape.kind === 'box') {
    const [x, y, z] = [point.x, point.y, point.z].map(
      (value, axis) => Math.abs(value - (shape.center[axis] ?? 0)) - (shape.half[axis] ?? 0) + shape.round,
    ) as [number, number, number];
    const outside = Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0));
    return shape.round - outside - Math.min(Math.max(x, y, z), 0);
  }
  return Math.min(
    shape.radius - Math.hypot(point.y - shape.height, point.z),
    point.x - shape.from,
    shape.to - point.x,
  );
}

const jointAt = (world: Map<string, Matrix4>, name: string): Matrix4 => {
  const matrix = world.get(name);
  if (!matrix) throw new Error(`La animación no trae «${name}»`);
  return matrix;
};

const contactPoints = (world: Map<string, Matrix4>, { joint, to }: Contact): Vector3[] => {
  const matrix = jointAt(world, joint);
  const support = to === 'floor' ? null : jointAt(world, to).clone().invert();
  return LEVERS.map((lever) => {
    const point = lever.clone().applyMatrix4(matrix);
    return support ? point.applyMatrix4(support) : point;
  });
};

function imbalance(world: Map<string, Matrix4>, entry: ClipEntry): number {
  const center = new Vector3();
  let total = 0;
  for (const { from, to, at, mass } of SEGMENTS) {
    const start = new Vector3().setFromMatrixPosition(jointAt(world, from));
    const end = new Vector3().setFromMatrixPosition(jointAt(world, to));
    center.addScaledVector(start.lerp(end, at), mass);
    total += mass;
  }
  const moving = entry.equipment.filter(({ position }) => !position);
  for (const { as } of moving) {
    const share = entry.load / moving.length;
    center.addScaledVector(new Vector3().setFromMatrixPosition(jointAt(world, as)), share);
    total += share;
  }
  center.divideScalar(total);
  const supports = entry.contacts
    .filter(({ to }) => to === 'floor')
    .map(({ joint }) => {
      const [part, side] = joint.split('.');
      const ankle = new Vector3().setFromMatrixPosition(jointAt(world, `foot.${side}`));
      const toes = new Vector3().setFromMatrixPosition(jointAt(world, `toes.${side}`));
      const lift = Math.min(1, Math.max(0, (ankle.y - toes.y - 0.052) / 0.03));
      return ankle.lerp(toes, part === 'foot' ? 0.45 : 0.45 + 0.55 * lift).setY(0);
    });
  const [first, second] = supports;
  if (!first || !second) throw new Error('Un ejercicio de pie necesita dos apoyos en el piso');
  return new Line3(first, second).closestPointToPoint(center.setY(0), true, new Vector3()).distanceTo(center);
}

const FOLLOWED = ['pelvis', 'head', 'hand.L', 'hand.R', 'foot.L', 'foot.R', 'forearm.L', 'shin.L', 'shin.R'];

export function measureMotion(clip: Clip, entry: ClipEntry): Pick<ClipReport, 'acceleration' | 'jolt'> {
  const frames = clip.times.slice(0, -1).map((time) => clip.at(time));
  const pace = frames.length / clip.duration;
  const moving = entry.equipment.filter(({ position }) => !position).map(({ as }) => as);
  const result = { acceleration: nothing(), jolt: nothing() };
  for (const name of [...FOLLOWED, ...moving]) {
    const places = frames.map((world) => new Vector3().setFromMatrixPosition(jointAt(world, name)));
    const around = <T>(values: readonly T[], index: number): T => {
      const value = values[(index + values.length) % values.length];
      if (value === undefined) throw new Error('El clip no trae cuadros');
      return value;
    };
    const accelerations = places.map((place, index) =>
      around(places, index + 1)
        .clone()
        .add(around(places, index - 1))
        .addScaledVector(place, -2)
        .multiplyScalar(pace * pace),
    );
    accelerations.forEach((acceleration, index) => {
      const where = `${name} ${(index / pace).toFixed(2)} s`;
      result.acceleration = widest(result.acceleration, acceleration.length(), where);
      result.jolt = widest(result.jolt, around(accelerations, index + 1).distanceTo(acceleration), where);
    });
  }
  return result;
}

export function inspectClip(clip: Clip, body: SkinnedBody, entry: ClipEntry, bytes: number): ClipReport {
  for (const { as, position, quaternion } of entry.equipment)
    if (position) clip.place(as, position, quaternion ?? [0, 0, 0, 1]);
  const report: ClipReport = {
    duration: clip.duration,
    bytes,
    slip: nothing(),
    floor: nothing(),
    equipment: nothing(),
    loop: nothing(),
    imbalance: nothing(),
    ...measureMotion(clip, entry),
  };
  const first = clip.at(0);
  const anchors = entry.contacts.map((contact) => contactPoints(first, contact));
  const middles = clip.times.slice(1).map((time, index) => (time + (clip.times[index] ?? 0)) / 2);
  for (const time of [...clip.times, ...middles]) {
    const world = clip.at(time);
    entry.contacts.forEach((contact, index) => {
      contactPoints(world, contact).forEach((point, lever) => {
        const anchor = anchors[index]?.[lever];
        if (!anchor) return;
        report.slip = widest(report.slip, point.distanceTo(anchor), `${contact.joint} ${time.toFixed(2)} s`);
      });
    });
    if (entry.balanced)
      report.imbalance = widest(report.imbalance, imbalance(world, entry), `${time.toFixed(2)} s`);
  }
  const last = clip.at(clip.duration);
  for (const [name, matrix] of first) {
    const other = jointAt(last, name);
    for (const lever of LEVERS) {
      const gap = lever.clone().applyMatrix4(matrix).distanceTo(lever.clone().applyMatrix4(other));
      report.loop = widest(report.loop, gap, name);
    }
  }
  const point = new Vector3();
  for (let sample = 0; sample < SKIN_SAMPLES; sample += 1) {
    const time = (clip.duration * sample) / SKIN_SAMPLES;
    const world = clip.at(time);
    const tools = entry.equipment.map(({ node, as }) => {
      const shapes = SHAPES[node];
      if (!shapes) throw new Error(`Falta la forma del equipo ${node}`);
      return { as, shapes, inverse: jointAt(world, as).clone().invert() };
    });
    body.visit(world, (part, x, y, z) => {
      if (-y > report.floor.value) report.floor = { value: -y, where: `${part} ${time.toFixed(2)} s` };
      for (const { as, shapes, inverse } of tools) {
        point.set(x, y, z).applyMatrix4(inverse);
        for (const shape of shapes) {
          const depth = depthInside(shape, point);
          if (depth > report.equipment.value)
            report.equipment = { value: depth, where: `${part} en ${as} ${time.toFixed(2)} s` };
        }
      }
    });
  }
  return report;
}

export function findProblems(report: ClipReport, duration: number): string[] {
  const measured = [
    ['deslizamiento', report.slip, LIMITS.slip],
    ['penetración en el piso', report.floor, LIMITS.penetration],
    ['penetración en el equipo', report.equipment, LIMITS.penetration],
    ['salto del ciclo', report.loop, LIMITS.loop],
    ['desequilibrio', report.imbalance, LIMITS.imbalance],
  ] as const;
  const problems = measured
    .filter(([, finding, limit]) => finding.value > limit)
    .map(([name, { value, where }]) => `${name}: ${(value * 1000).toFixed(1)} mm (${where})`);
  if (report.acceleration.value > LIMITS.acceleration)
    problems.push(`aceleración: ${report.acceleration.value.toFixed(1)} m/s² (${report.acceleration.where})`);
  if (report.jolt.value > LIMITS.jolt)
    problems.push(`tirón: ${report.jolt.value.toFixed(1)} m/s² entre cuadros (${report.jolt.where})`);
  if (report.bytes > LIMITS.bytes) problems.push(`pesa ${report.bytes} bytes`);
  if (Math.abs(report.duration - duration) > 0.001) problems.push('la duración no coincide');
  return problems;
}

export async function inspectFolder(folder: string): Promise<Map<string, ClipReport & { problems: string[] }>> {
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) as {
    body: { medium: { file: string } };
    exercises: Record<string, ClipEntry>;
  };
  const body = new SkinnedBody(await readAsset(join(folder, manifest.body.medium.file)));
  const reports = new Map<string, ClipReport & { problems: string[] }>();
  for (const [id, entry] of Object.entries(manifest.exercises)) {
    const path = join(folder, entry.file);
    const report = inspectClip(new Clip(await readAsset(path)), body, entry, statSync(path).size);
    reports.set(id, { ...report, problems: findProblems(report, entry.duration) });
  }
  return reports;
}

const [, script, folder = 'src/body-assets'] = process.argv;
if (script && import.meta.url === pathToFileURL(script).href) {
  const millimetres = ({ value, where }: Finding) => `${(value * 1000).toFixed(2)} mm ${where}`;
  let failed = false;
  for (const [id, report] of await inspectFolder(folder)) {
    failed ||= report.problems.length > 0;
    console.log(id, `${report.duration.toFixed(2)} s`, `${report.bytes} bytes`);
    for (const key of ['slip', 'floor', 'equipment', 'loop', 'imbalance'] as const)
      console.log(' ', key, millimetres(report[key]));
    for (const key of ['acceleration', 'jolt'] as const)
      console.log(' ', key, `${report[key].value.toFixed(2)} m/s² ${report[key].where}`);
    for (const problem of report.problems) console.log('  PROBLEMA', problem);
  }
  if (failed) process.exitCode = 1;
}
