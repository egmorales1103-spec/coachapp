import {
  type Bone,
  Box3,
  type BufferGeometry,
  Group,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { MuscleId } from '../../shared/platform/muscles';
import { findMuscle } from '../../shared/platform/muscles';
import { type Clearing, isCleared, OPEN_CLEARING } from '../logic/clearing';
import { type Box, joinBoxes } from '../logic/framing';
import { easeHighlight, type Highlight, RESTING } from '../logic/highlight';
import type { RestPose } from '../logic/manifest';
import type { BodyHalf } from '../logic/muscle-views';
import { spreadDirections, type Vector } from '../logic/orbit';
import {
  ClearingUniforms,
  createDepthMaterial,
  createPartMaterial,
  type PartMaterial,
} from './materials';
import { mergeSkinned } from './merge-skinned';
import { standingGeometries } from './rest-body';

const DEPTH_PASS_ORDER = 1;
const GHOST_ORDER = 2;

const OUTLINE_SAMPLES = 700;
const OUTLINE_DIRECTIONS = spreadDirections(48);
const NOWHERE: Vector = [0, 0, 0];

interface Part {
  id: string;
  muscle: MuscleId | null;
  surface: PartMaterial;
  meshes: Mesh[];
  depthPass: Mesh[];
  current: Highlight;
  goal: Highlight;
}

export interface PartIdentity {
  id: string;
  muscle: MuscleId | null;
  half: BodyHalf | null;
}

const readText = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function identify(mesh: Object3D): PartIdentity {
  const name = readText(mesh.userData.name) ?? mesh.name;
  const muscle = findMuscle(readText(mesh.userData.muscle) ?? '')?.id ?? null;
  const side = mesh.userData.side;
  return {
    id: muscle ?? name,
    muscle,
    half: side === 'L' || side === 'R' ? side : null,
  };
}

const toBox = ({ min, max }: Box3): Box => ({
  min: [min.x, min.y, min.z],
  max: [max.x, max.y, max.z],
});

export interface BodyModelOptions {
  isPhysical: boolean;
  groupOf?: (part: string) => string;
  restPose?: RestPose;
}

export class BodyModel {
  readonly root = new Group();
  readonly meshes: Mesh[] = [];
  readonly bones: readonly Bone[];
  readonly #parts = new Map<string, Part>();
  readonly #identities = new Map<Object3D, PartIdentity>();
  readonly #ownGeometries: BufferGeometry[] = [];
  readonly #skeleton: Skeleton | null;
  readonly #clearingUniforms = new ClearingUniforms();
  #clearing: Clearing = OPEN_CLEARING;
  #isEasing = false;

  constructor(source: Object3D, options: BodyModelOptions) {
    const copy = SkeletonUtils.clone(source);
    copy.updateMatrixWorld(true);
    const skinned: SkinnedMesh[] = [];
    copy.traverse((item) => {
      if (item instanceof SkinnedMesh) skinned.push(item);
    });
    const [first] = skinned;
    if (!first) throw new Error('El cuerpo 3D no trae músculos');
    const { bones, boneInverses } = first.skeleton;
    this.bones = bones;
    for (const { skeleton } of skinned) skeleton.dispose();
    if (options.groupOf) {
      this.#skeleton = new Skeleton(bones, boneInverses);
      this.root.add(copy);
      this.#addPosable(skinned, this.#skeleton, options.groupOf, options.isPhysical);
    } else {
      this.#skeleton = null;
      const geometries = standingGeometries(source, options.restPose ?? new Map());
      for (const mesh of skinned) {
        this.#addToPart(
          this.#freeze(mesh, geometries.get(mesh.name)),
          identify(mesh),
          mesh.material,
          options.isPhysical,
        );
      }
    }
    this.root.updateMatrixWorld(true);
  }

  identityOf(mesh: Object3D): PartIdentity | undefined {
    return this.#identities.get(mesh);
  }

  get bounds(): Box {
    return toBox(new Box3().setFromObject(this.root));
  }

  outline(): Vector[] {
    const point = new Vector3();
    const outermost = OUTLINE_DIRECTIONS.map(() => ({
      reach: Number.NEGATIVE_INFINITY,
      at: NOWHERE,
    }));
    for (const mesh of this.meshes) {
      const { count } = mesh.geometry.getAttribute('position');
      const stride = Math.max(1, Math.floor(count / OUTLINE_SAMPLES));
      for (let index = 0; index < count; index += stride) {
        mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld);
        const { x, y, z } = point;
        for (const [turn, [toX, toY, toZ]] of OUTLINE_DIRECTIONS.entries()) {
          const farthest = outermost[turn];
          const reach = x * toX + y * toY + z * toZ;
          if (farthest && reach > farthest.reach) outermost[turn] = { reach, at: [x, y, z] };
        }
      }
    }
    return outermost.map(({ at }) => at);
  }

  muscleBox(muscle: MuscleId, halves: readonly BodyHalf[]): Box | null {
    const boxes = (this.#parts.get(muscle)?.meshes ?? [])
      .filter((mesh) => {
        const half = this.#identities.get(mesh)?.half;
        return half ? halves.includes(half) : false;
      })
      .map((mesh) => toBox(new Box3().setFromObject(mesh)));
    const [first, ...rest] = boxes;
    return first ? rest.reduce(joinBoxes, first) : null;
  }

  highlight(goalFor: (part: string) => Highlight, isImmediate: boolean): void {
    for (const part of this.#parts.values()) {
      part.goal = goalFor(part.id);
      if (isImmediate) this.#show(part, part.goal);
    }
    this.#isEasing = !isImmediate;
  }

  clearAround(clearing: Clearing): void {
    this.#clearing = clearing;
    this.#clearingUniforms.set(clearing);
  }

  isSeenThrough(mesh: Object3D, { x, y, z }: Vector3): boolean {
    const id = this.#identities.get(mesh)?.id;
    const isGhost = id ? (this.#parts.get(id)?.goal.ghost ?? 0) > 0 : false;
    return isGhost && isCleared([x, y, z], this.#clearing);
  }

  step(seconds: number): boolean {
    if (!this.#isEasing) return false;
    let isMoving = false;
    for (const part of this.#parts.values()) {
      const eased = easeHighlight(part.current, part.goal, seconds);
      if (eased.isMoving) isMoving = true;
      this.#show(part, eased.value);
    }
    this.#isEasing = isMoving;
    return isMoving;
  }

  dispose(): void {
    this.#skeleton?.dispose();
    for (const geometry of this.#ownGeometries) geometry.dispose();
    for (const { surface, depthPass } of this.#parts.values()) {
      surface.material.dispose();
      for (const { material } of depthPass) (material as Material).dispose();
    }
    this.root.clear();
  }

  #addPosable(
    pieces: readonly SkinnedMesh[],
    skeleton: Skeleton,
    groupOf: (part: string) => string,
    isPhysical: boolean,
  ): void {
    const groups = new Map<string, SkinnedMesh[]>();
    for (const piece of pieces) {
      const group = groupOf(identify(piece).id);
      const { name } = piece.material as Material;
      const key = `${group}/${name}`;
      groups.set(key, [...(groups.get(key) ?? []), piece]);
      piece.removeFromParent();
    }
    for (const [id, members] of groups) {
      const [sample] = members;
      if (!sample) continue;
      const geometry = mergeSkinned(members);
      this.#ownGeometries.push(geometry);
      const merged = new SkinnedMesh(geometry, sample.material);
      merged.bind(skeleton, sample.bindMatrix);
      merged.frustumCulled = false;
      this.root.add(merged);
      const [group = id] = id.split('/');
      this.#addToPart(
        merged,
        { id: group, key: id, muscle: null, half: null },
        sample.material,
        isPhysical,
      );
    }
  }

  #freeze(mesh: SkinnedMesh, geometry: BufferGeometry | undefined): Mesh {
    if (!geometry) throw new Error(`Falta la pieza ${mesh.name} en la pose de pie`);
    const still = new Mesh(geometry, mesh.material);
    still.name = mesh.name;
    this.root.add(still);
    return still;
  }

  #addToPart(
    mesh: Mesh,
    identity: PartIdentity & { key?: string },
    source: Material | Material[],
    isPhysical: boolean,
  ): void {
    if (!(source instanceof MeshStandardMaterial)) {
      throw new Error('El cuerpo 3D trae un material que el visor no conoce');
    }
    const key = identity.key ?? identity.id;
    const part = this.#parts.get(key) ?? {
      id: identity.id,
      muscle: identity.muscle,
      surface: createPartMaterial(source, isPhysical, this.#clearingUniforms),
      meshes: [],
      depthPass: [],
      current: RESTING,
      goal: RESTING,
    };
    this.#parts.set(key, part);
    mesh.material = part.surface.material;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    part.meshes.push(mesh);
    this.meshes.push(mesh);
    this.#identities.set(mesh, identity);
  }

  #show(part: Part, highlight: Highlight): void {
    const isGhost = highlight.ghost > 0;
    if (isGhost !== part.current.ghost > 0) this.#setGhost(part, isGhost);
    part.current = highlight;
    part.surface.apply(highlight);
  }

  #setGhost(part: Part, isGhost: boolean): void {
    if (isGhost && part.depthPass.length === 0) {
      const material = createDepthMaterial();
      part.depthPass = part.meshes.map((mesh) => {
        const pass = new Mesh(mesh.geometry, material);
        pass.renderOrder = DEPTH_PASS_ORDER;
        pass.matrixAutoUpdate = false;
        mesh.add(pass);
        return pass;
      });
    }
    for (const pass of part.depthPass) pass.visible = isGhost;
    for (const mesh of part.meshes) {
      mesh.renderOrder = isGhost ? GHOST_ORDER : 0;
      mesh.castShadow = !isGhost;
    }
  }
}

export { toBox };
