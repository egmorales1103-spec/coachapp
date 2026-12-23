import {
  type Bone,
  Box3,
  Group,
  type Material,
  Matrix4,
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
import { type Box, joinBoxes } from '../logic/framing';
import { easeHighlight, type Highlight, RESTING } from '../logic/highlight';
import type { BodyHalf } from '../logic/muscle-views';
import { createDepthMaterial, createPartMaterial, type PartMaterial } from './materials';

const DEPTH_PASS_ORDER = 1;
const GHOST_ORDER = 2;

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

export class BodyModel {
  readonly root = new Group();
  readonly meshes: Mesh[] = [];
  readonly bones: readonly Bone[];
  readonly #parts = new Map<string, Part>();
  readonly #identities = new Map<Object3D, PartIdentity>();
  readonly #skeleton: Skeleton | null;
  #isEasing = false;

  constructor(source: Object3D, options: { isPosable: boolean; isPhysical: boolean }) {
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
    this.#skeleton = options.isPosable ? new Skeleton(bones, boneInverses) : null;
    if (options.isPosable) this.root.add(copy);
    const rest = this.#restMatrix(first);
    for (const mesh of skinned) {
      mesh.skeleton.dispose();
      const identity = identify(mesh);
      const shown = this.#skeleton ? this.#bind(mesh, this.#skeleton) : this.#freeze(mesh, rest);
      this.#addToPart(shown, identity, mesh.material, options.isPhysical);
    }
    this.root.updateMatrixWorld(true);
  }

  identityOf(mesh: Object3D): PartIdentity | undefined {
    return this.#identities.get(mesh);
  }

  get bounds(): Box {
    return toBox(new Box3().setFromObject(this.root));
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

  isGhost(mesh: Object3D): boolean {
    const id = this.#identities.get(mesh)?.id;
    return id ? (this.#parts.get(id)?.goal.ghost ?? 0) > 0 : false;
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
    for (const { surface, depthPass } of this.#parts.values()) {
      surface.material.dispose();
      for (const { material } of depthPass) (material as Material).dispose();
    }
    this.root.clear();
  }

  #restMatrix({ skeleton }: SkinnedMesh): Matrix4 {
    const [bone] = skeleton.bones;
    const [inverse] = skeleton.boneInverses;
    if (!bone || !inverse) throw new Error('El cuerpo 3D no trae esqueleto');
    return new Matrix4().multiplyMatrices(bone.matrixWorld, inverse);
  }

  #bind(mesh: SkinnedMesh, skeleton: Skeleton): Mesh {
    mesh.bind(skeleton, mesh.bindMatrix);
    mesh.frustumCulled = false;
    this.#skeleton?.update();
    return mesh;
  }

  #freeze(mesh: SkinnedMesh, rest: Matrix4): Mesh {
    const still = new Mesh(mesh.geometry, mesh.material);
    still.name = mesh.name;
    still.matrixAutoUpdate = false;
    still.matrix.copy(rest);
    this.root.add(still);
    return still;
  }

  #addToPart(
    mesh: Mesh,
    identity: PartIdentity,
    source: Material | Material[],
    isPhysical: boolean,
  ): void {
    if (!(source instanceof MeshStandardMaterial)) {
      throw new Error('El cuerpo 3D trae un material que el visor no conoce');
    }
    const part = this.#parts.get(identity.id) ?? {
      id: identity.id,
      muscle: identity.muscle,
      surface: createPartMaterial(source, isPhysical),
      meshes: [],
      depthPass: [],
      current: RESTING,
      goal: RESTING,
    };
    this.#parts.set(identity.id, part);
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

export function boneBox(bones: readonly Bone[], padding: number): Box {
  const box = new Box3();
  const position = new Vector3();
  for (const bone of bones) box.expandByPoint(bone.getWorldPosition(position));
  return toBox(box.expandByScalar(padding));
}

export { toBox };
