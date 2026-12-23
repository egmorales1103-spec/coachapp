import { findExercise } from '../../shared/platform/exercises';

export const DETAIL_LEVELS = ['high', 'medium', 'low'] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

export const EXERCISE_VIEWS = ['front', 'side', 'back'] as const;
export type ExerciseView = (typeof EXERCISE_VIEWS)[number];

export interface BodyFile {
  file: string;
  triangles: number;
  bytes: number;
}

export interface EquipmentPlacement {
  node: string;
  as: string;
  position: readonly [number, number, number] | null;
  quaternion: readonly [number, number, number, number] | null;
}

export interface ExerciseCamera {
  azimuth: number;
  elevation: number;
}

export type RestPose = ReadonlyMap<string, readonly [number, number, number, number]>;

export interface ExerciseAsset {
  file: string;
  duration: number;
  isReady: boolean;
  keyPoses: readonly number[];
  view: ExerciseView;
  equipment: readonly EquipmentPlacement[];
  cameras: readonly ExerciseCamera[];
}

export interface BodyManifest {
  body: Readonly<Record<DetailLevel, BodyFile>>;
  restPose: RestPose;
  exercises: ReadonlyMap<string, ExerciseAsset>;
}

export const EQUIPMENT_FILE = 'equipment.glb';
const SUPPORTED_VERSION = 1;

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readFields(value: unknown, name: string): Fields {
  if (!isFields(value)) throw new Error(`El manifiesto 3D no trae «${name}»`);
  return value;
}

function readText(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`El manifiesto 3D tiene un texto inválido en «${name}»`);
  }
  return value;
}

function readPositive(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`El manifiesto 3D tiene un número inválido en «${name}»`);
  }
  return value;
}

const isNumberList = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item));

function readVector(value: unknown, size: number, name: string): number[] | null {
  if (value === undefined || value === null) return null;
  if (!isNumberList(value) || value.length !== size) {
    throw new Error(`El manifiesto 3D tiene un vector inválido en «${name}»`);
  }
  return value;
}

const readBodyFile = (value: unknown, name: string): BodyFile => {
  const fields = readFields(value, name);
  return {
    file: readText(fields.file, `${name}.file`),
    triangles: readPositive(fields.triangles, `${name}.triangles`),
    bytes: readPositive(fields.bytes, `${name}.bytes`),
  };
};

function readPlacement(value: unknown, name: string): EquipmentPlacement {
  const fields = readFields(value, name);
  const node = readText(fields.node, `${name}.node`);
  return {
    node,
    as: fields.as === undefined ? node : readText(fields.as, `${name}.as`),
    position: readVector(fields.position, 3, `${name}.position`) as [number, number, number] | null,
    quaternion: readVector(fields.quaternion, 4, `${name}.quaternion`) as
      | [number, number, number, number]
      | null,
  };
}

const readAngle = (value: unknown, name: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`El manifiesto 3D tiene un ángulo inválido en «${name}»`);
  }
  return (value * Math.PI) / 180;
};

function readCamera(value: unknown, name: string): ExerciseCamera {
  const fields = readFields(value, name);
  return {
    azimuth: readAngle(fields.azimuth, `${name}.azimuth`),
    elevation: readAngle(fields.elevation, `${name}.elevation`),
  };
}

function readRestPose(value: unknown): RestPose {
  return new Map(
    Object.entries(readFields(value ?? {}, 'restPose')).map(([joint, rotation]) => [
      joint,
      readVector(rotation, 4, `restPose.${joint}`) as [number, number, number, number],
    ]),
  );
}

const isView = (value: unknown): value is ExerciseView =>
  EXERCISE_VIEWS.some((view) => view === value);

function readExercise(value: unknown, name: string): ExerciseAsset {
  const fields = readFields(value, name);
  const duration = readPositive(fields.duration, `${name}.duration`);
  const keyPoses = isNumberList(fields.keyPoses) ? fields.keyPoses : [0, duration / 2];
  const equipment = Array.isArray(fields.equipment) ? fields.equipment : [];
  const cameras = Array.isArray(fields.cameras) ? fields.cameras : [];
  return {
    file: readText(fields.file, `${name}.file`),
    duration,
    isReady: fields.ready === true,
    keyPoses: keyPoses.filter((time) => time >= 0 && time <= duration),
    view: isView(fields.view) ? fields.view : 'front',
    equipment: equipment.map((item, index) => readPlacement(item, `${name}.equipment.${index}`)),
    cameras: cameras.map((item, index) => readCamera(item, `${name}.cameras.${index}`)),
  };
}

export function parseManifest(value: unknown): BodyManifest {
  const fields = readFields(value, 'raíz');
  if (fields.version !== SUPPORTED_VERSION) {
    throw new Error('El manifiesto 3D es de una versión que esta app no conoce');
  }
  const body = readFields(fields.body, 'body');
  const exercises = readFields(fields.exercises ?? {}, 'exercises');
  return {
    body: {
      high: readBodyFile(body.high, 'body.high'),
      medium: readBodyFile(body.medium, 'body.medium'),
      low: readBodyFile(body.low, 'body.low'),
    },
    restPose: readRestPose(fields.restPose),
    exercises: new Map(
      Object.entries(exercises).map(([id, asset]) => [id, readExercise(asset, `exercises.${id}`)]),
    ),
  };
}

export function findReadyExercises(
  manifest: BodyManifest,
  hasFile: (file: string) => boolean,
): string[] {
  return [...manifest.exercises]
    .filter(
      ([id, asset]) =>
        asset.isReady &&
        findExercise(id) !== undefined &&
        hasFile(asset.file) &&
        (asset.equipment.length === 0 || hasFile(EQUIPMENT_FILE)),
    )
    .map(([id]) => id);
}
