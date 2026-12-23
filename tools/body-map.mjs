import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { findMuscle } from '../src/shared/platform/muscles.ts';

const ROOT = join(import.meta.dirname, '..');
const SOURCE = join(ROOT, 'src', 'body-assets', 'body-high.glb');
const MANIFEST = join(ROOT, 'src', 'body-assets', 'manifest.json');
const TARGET = join(ROOT, 'src', 'body', 'body-map-data.ts');
const RASTER_HEIGHT = 1100;
const MAP_HEIGHT = 440;
const PADDING = 14;
const SMALLEST_AREA = 26;
const TOLERANCE = 0.9;
const DEEP_SHARE = 0.45;
const COMPONENTS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const LIMITS = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

await MeshoptDecoder.ready;

function openModel(path) {
  const file = readFileSync(path);
  const jsonLength = file.readUInt32LE(12);
  const document = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8'));
  const binary = file.subarray(28 + jsonLength);
  const views = document.bufferViews.map((view) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    if (!packed)
      return binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const start = packed.byteOffset ?? 0;
    const target = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(
      target,
      packed.count,
      packed.byteStride,
      binary.subarray(start, start + packed.byteLength),
      packed.mode,
      packed.filter,
    );
    return target;
  });
  const read = (index) => {
    const accessor = document.accessors[index];
    const width = WIDTHS[accessor.type];
    const Kind = COMPONENTS[accessor.componentType];
    const view = document.bufferViews[accessor.bufferView];
    const bytes = views[accessor.bufferView];
    const stride = view.byteStride ?? Kind.BYTES_PER_ELEMENT * width;
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const values = new Float64Array(accessor.count * width);
    const scale = accessor.normalized ? 1 / LIMITS[accessor.componentType] : 1;
    for (let item = 0; item < accessor.count; item += 1) {
      const element = new Kind(copy, (accessor.byteOffset ?? 0) + item * stride, width);
      for (let part = 0; part < width; part += 1)
        values[item * width + part] = element[part] * scale;
    }
    return values;
  };
  return { document, read };
}

const cleanName = (name) => name.replaceAll('.', '');

function standingJoints({ document, read }, restPose) {
  const [skin] = document.skins;
  const parents = new Map();
  document.nodes.forEach((node, index) => {
    for (const child of node.children ?? []) parents.set(child, index);
  });
  const rotations = new Map(
    Object.entries(restPose).map(([joint, rotation]) => [cleanName(joint), rotation]),
  );
  const worldOf = (index) => {
    const {
      name = '',
      translation = [0, 0, 0],
      rotation,
      scale = [1, 1, 1],
    } = document.nodes[index];
    const turn = rotations.get(cleanName(name)) ?? rotation ?? [0, 0, 0, 1];
    const local = new Matrix4().compose(
      new Vector3(...translation),
      new Quaternion(...turn),
      new Vector3(...scale),
    );
    const parent = parents.get(index);
    return parent === undefined ? local : worldOf(parent).multiply(local);
  };
  const inverses = read(skin.inverseBindMatrices);
  return skin.joints.map((joint, index) =>
    worldOf(joint).multiply(new Matrix4().fromArray(inverses, index * 16)),
  );
}

function readTriangles(model, restPose) {
  const joints = standingJoints(model, restPose);
  return model.document.nodes
    .filter(({ mesh }) => mesh !== undefined)
    .map((node) => {
      const [primitive] = model.document.meshes[node.mesh].primitives;
      const points = model.read(primitive.attributes.POSITION);
      const slots = model.read(primitive.attributes.JOINTS_0);
      const weights = model.read(primitive.attributes.WEIGHTS_0);
      const placed = [];
      for (let vertex = 0; vertex < points.length / 3; vertex += 1) {
        const place = new Vector3();
        for (let slot = vertex * 4; slot < vertex * 4 + 4; slot += 1) {
          if (weights[slot] === 0) continue;
          const moved = new Vector3()
            .fromArray(points, vertex * 3)
            .applyMatrix4(joints[slots[slot]]);
          place.addScaledVector(moved, weights[slot]);
        }
        placed.push(place.toArray());
      }
      return {
        id: node.extras?.muscle ?? node.name,
        points: placed,
        faces: model.read(primitive.indices),
      };
    });
}

function measure(parts) {
  const all = parts.flatMap(({ points }) => points);
  const bound = (axis, pick) => all.reduce((best, point) => pick(best, point[axis]), all[0][axis]);
  const top = bound(1, Math.max);
  const bottom = bound(1, Math.min);
  const reach = Math.max(-bound(0, Math.min), bound(0, Math.max));
  return { top, bottom, reach };
}

function rasterize(parts, facing, { top, bottom, reach }) {
  const scale = RASTER_HEIGHT / (top - bottom);
  const width = Math.ceil(reach * 2 * scale) + PADDING * 2;
  const height = RASTER_HEIGHT + PADDING * 2;
  const depth = new Float64Array(width * height).fill(Number.NEGATIVE_INFINITY);
  const owner = new Int16Array(width * height).fill(-1);
  const names = [...new Set(parts.map(({ id }) => id))];
  for (const { id, points, faces } of parts) {
    const label = names.indexOf(id);
    const flat = points.map(([x, y, z]) => [
      (x * facing + reach) * scale + PADDING,
      (top - y) * scale + PADDING,
      z * facing,
    ]);
    for (let face = 0; face < faces.length; face += 3) {
      const [a, b, c] = [flat[faces[face]], flat[faces[face + 1]], flat[faces[face + 2]]];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (area === 0) continue;
      const startX = Math.floor(Math.min(a[0], b[0], c[0]));
      const endX = Math.ceil(Math.max(a[0], b[0], c[0]));
      const startY = Math.floor(Math.min(a[1], b[1], c[1]));
      const endY = Math.ceil(Math.max(a[1], b[1], c[1]));
      for (let y = startY; y <= endY; y += 1) {
        for (let x = startX; x <= endX; x += 1) {
          const second = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
          const third = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
          if (second < 0 || third < 0 || second + third > 1) continue;
          const near = a[2] + second * (b[2] - a[2]) + third * (c[2] - a[2]);
          const cell = y * width + x;
          if (near <= depth[cell]) continue;
          depth[cell] = near;
          owner[cell] = label;
        }
      }
    }
  }
  return { owner: settle(owner, width, height), width, height, names };
}

function settle(owner, width, height) {
  let current = owner;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = current.slice();
    for (let y = 2; y < height - 2; y += 1) {
      for (let x = 2; x < width - 2; x += 1) {
        const votes = new Map();
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const label = current[(y + dy) * width + x + dx];
            votes.set(label, (votes.get(label) ?? 0) + 1);
          }
        }
        const [[winner, count]] = [...votes].sort((first, second) => second[1] - first[1]);
        if (count > 11) next[y * width + x] = winner;
      }
    }
    current = next;
  }
  return current;
}

function traceLoops({ owner, width, height }, label) {
  const inside = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && owner[y * width + x] === label;
  const edges = new Map();
  const add = (fromX, fromY, toX, toY) => {
    const key = `${fromX},${fromY}`;
    edges.set(key, [...(edges.get(key) ?? []), [toX, toY]]);
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) add(x, y, x + 1, y);
      if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!inside(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  while (edges.size > 0) {
    const [start] = edges.keys();
    const loop = [];
    let key = start;
    do {
      loop.push(key.split(',').map(Number));
      const options = edges.get(key);
      const [toX, toY] = options.pop();
      if (options.length === 0) edges.delete(key);
      key = `${toX},${toY}`;
    } while (key !== start);
    loops.push(loop);
  }
  return loops;
}

const loopArea = (loop) =>
  Math.abs(
    loop.reduce((total, [x, y], index) => {
      const [nextX, nextY] = loop[(index + 1) % loop.length];
      return total + x * nextY - nextX * y;
    }, 0) / 2,
  );

const soften = (loop) =>
  loop.map((_, index) => {
    const near = [-3, -2, -1, 0, 1, 2, 3].map(
      (step) => loop[(index + step + loop.length) % loop.length],
    );
    return [0, 1].map(
      (axis) => near.reduce((total, point) => total + point[axis], 0) / near.length,
    );
  });

function simplify(points) {
  if (points.length < 3) return points;
  const [first] = points;
  const last = points.at(-1);
  const length = Math.hypot(last[0] - first[0], last[1] - first[1]);
  let farthest = 0;
  let split = 0;
  points.forEach(([x, y], index) => {
    const distance =
      length === 0
        ? Math.hypot(x - first[0], y - first[1])
        : Math.abs((last[0] - first[0]) * (first[1] - y) - (first[0] - x) * (last[1] - first[1])) /
          length;
    if (distance > farthest) {
      farthest = distance;
      split = index;
    }
  });
  if (farthest <= TOLERANCE) return [first, last];
  return [...simplify(points.slice(0, split + 1)).slice(0, -1), ...simplify(points.slice(split))];
}

function outline(raster, label, number) {
  return traceLoops(raster, label)
    .filter((loop) => loopArea(loop) > SMALLEST_AREA)
    .map((loop) => simplify([...soften(loop), soften(loop)[0]]).slice(0, -1))
    .filter((loop) => loop.length > 2)
    .map((loop) => `M${loop.map(([x, y]) => `${number(x)} ${number(y)}`).join('L')}Z`)
    .join('');
}

const countCells = ({ owner }, label) =>
  owner.reduce((total, cell) => total + Number(cell === label), 0);

function describeSide(parts, facing) {
  const frame = measure(parts);
  const raster = rasterize(parts, facing, frame);
  const scale = MAP_HEIGHT / raster.height;
  const number = (value) => String(Math.round(value * scale * 10) / 10);
  const isPassive = (id) => id.startsWith('passive');
  const visible = raster.names
    .map((id, label) => ({ id, path: outline(raster, label, number) }))
    .filter(({ path }) => path !== '')
    .sort((first, second) => Number(isPassive(second.id)) - Number(isPassive(first.id)));
  const deep = raster.names.flatMap((id, label) => {
    if (isPassive(id)) return [];
    const alone = rasterize(
      parts.filter((part) => part.id === id),
      facing,
      frame,
    );
    const share = countCells(raster, label) / countCells(alone, 0);
    const isOwnSide = findMuscle(id)?.side === (facing === 1 ? 'front' : 'back');
    return isOwnSide && share < DEEP_SHARE ? [{ id, path: outline(alone, 0, number) }] : [];
  });
  return { width: Math.round(raster.width * scale), height: MAP_HEIGHT, shapes: visible, deep };
}

const { restPose } = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const parts = readTriangles(openModel(SOURCE), restPose);
const map = { front: describeSide(parts, 1), back: describeSide(parts, -1) };
const printShapes = (shapes) =>
  shapes
    .map(({ id, path }) => `      {\n        id: '${id}',\n        path: '${path}',\n      },`)
    .join('\n');
const printSide = ({ width, height, shapes, deep }) =>
  `{\n    width: ${width},\n    height: ${height},\n    shapes: [\n${printShapes(shapes)}\n    ],\n    deep: [\n${printShapes(deep)}\n    ],\n  }`;

writeFileSync(
  TARGET,
  `export interface BodyMapShape {
  id: string;
  path: string;
}

export interface BodyMapSide {
  width: number;
  height: number;
  shapes: readonly BodyMapShape[];
  deep: readonly BodyMapShape[];
}

export const BODY_MAP: Readonly<Record<'front' | 'back', BodyMapSide>> = {
  front: ${printSide(map.front)},
  back: ${printSide(map.back)},
};
`,
);
console.log(
  `Mapa plano: ${map.front.shapes.length} piezas de frente y ${map.back.shapes.length} de espalda`,
);
