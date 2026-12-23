import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { SkinnedBody } from './inspect-clips.ts';
import { compress, io, packClip } from './optimize.mjs';

const LEVELS = ['high', 'medium', 'low'];
const VERSION = 1;
const [, , build, bodies, output] = process.argv;
const definitions = resolve(import.meta.dirname, 'exercises');
const round = (value) => Math.round(value * 10000) / 10000;

const unit = (vector) => {
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => round(value / length));
};

const countTriangles = (document) =>
  document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((total, primitive) => total + primitive.getIndices().getCount() / 3, 0);

const poseSkeleton = (document, turns) => {
  const world = new Map();
  const visit = (node, parent) => {
    const matrix = new Matrix4().compose(
      new Vector3().fromArray(node.getTranslation()),
      new Quaternion().fromArray(turns[node.getName()] ?? node.getRotation()),
      new Vector3(1, 1, 1),
    );
    world.set(node.getName(), parent ? matrix.premultiply(parent) : matrix);
    for (const child of node.listChildren()) visit(child, world.get(node.getName()));
  };
  for (const node of document.getRoot().listScenes()[0].listChildren()) visit(node, null);
  return world;
};

const describeMuscle = (points, primitive) => {
  const axes = [0, 1, 2];
  const low = axes.map((axis) => points.reduce((least, point) => Math.min(least, point[axis]), Infinity));
  const high = axes.map((axis) => points.reduce((most, point) => Math.max(most, point[axis]), -Infinity));
  const center = low.map((value, axis) => (value + high[axis]) / 2);
  const [normals, shades] = ['NORMAL', 'COLOR_0'].map((name) => primitive.getAttribute(name));
  const facing = [0, 0, 0];
  let radius = 0;
  points.forEach((point, index) => {
    const exposure = shades.getElement(index, [])[0] ** 4;
    radius = Math.max(radius, Math.hypot(...point.map((value, axis) => value - center[axis])));
    normals.getElement(index, []).forEach((value, axis) => {
      facing[axis] += value * exposure;
    });
  });
  facing[1] *= 0.35;
  return { center: center.map(round), radius: round(radius), cameraDirection: unit(facing) };
};

const publishBody = () =>
  Promise.all(
    LEVELS.map(async (level) => {
      const file = `body-${level}.glb`;
      copyFileSync(join(bodies, file), join(output, file));
      const document = await io.read(join(output, file));
      return [level, { file, triangles: countTriangles(document), bytes: statSync(join(output, file)).size }];
    }),
  ).then(Object.fromEntries);

const listMuscles = async (restPose) => {
  const document = await io.read(join(build, 'body-high-source.glb'));
  const points = new Map();
  new SkinnedBody(document).visit(poseSkeleton(document, restPose), (part, x, y, z) => {
    if (!points.has(part)) points.set(part, []);
    points.get(part).push([x, y, z]);
  });
  return document
    .getRoot()
    .listNodes()
    .filter((node) => node.getExtras().selectable && node.getExtras().side === 'L')
    .map((node) => {
      const id = node.getExtras().muscle;
      const [primitive] = node.getMesh().listPrimitives();
      return { id, nodes: [`${id}.L`, `${id}.R`], ...describeMuscle(points.get(node.getName()), primitive) };
    });
};

const publishPacked = async (source, target, prepare) => {
  const document = await io.read(source);
  await prepare(document);
  await io.write(target, document);
};

const describePhases = (timeline) => {
  let start = 0;
  return timeline.map(({ phase, seconds }) => {
    const from = round(start);
    start += seconds;
    return { phase, start: from, end: round(start) };
  });
};

const publishExercise = async (name) => {
  const definition = JSON.parse(readFileSync(join(definitions, name), 'utf8'));
  const file = `exercises/${definition.id}.glb`;
  await publishPacked(join(build, 'exercises', `${definition.id}.glb`), join(output, file), packClip);
  const phases = describePhases(definition.timeline);
  const lowest = phases.find(({ phase }) => phase === definition.keyPhase);
  return [
    definition.id,
    {
      file,
      duration: phases.at(-1).end,
      ready: definition.ready,
      keyPoses: [0, lowest.start],
      view: definition.view,
      phases,
      equipment: definition.equipment,
      cameras: definition.cameras,
      contacts: definition.contacts,
      balanced: definition.balanced,
      load: definition.load,
    },
  ];
};

mkdirSync(join(output, 'exercises'), { recursive: true });
const body = await publishBody();
const restPose = JSON.parse(readFileSync(join(build, 'rest-pose.json'), 'utf8'));
const muscles = await listMuscles(restPose);
await publishPacked(join(build, 'equipment-source.glb'), join(output, 'equipment.glb'), compress);
const exercises = [];
for (const name of readdirSync(definitions).filter((entry) => entry.endsWith('.json')).sort())
  exercises.push(await publishExercise(name));
const manifest = {
  version: VERSION,
  units: 'metres',
  up: '+Y',
  forward: '+Z',
  body,
  helpers: {},
  restPose,
  equipment: { file: 'equipment.glb', nodes: ['barbell', 'dumbbell', 'bench', 'pullup-bar', 'mat'] },
  muscles,
  exercises: Object.fromEntries(exercises),
};
writeFileSync(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
for (const [level, { triangles, bytes }] of Object.entries(body))
  console.log(level, triangles, `${(bytes / 1e6).toFixed(2)} MB`);
console.log('equipment', statSync(join(output, 'equipment.glb')).size, 'muscles', muscles.length);
for (const [id, { file, duration }] of exercises) console.log(id, duration, statSync(join(output, file)).size);
