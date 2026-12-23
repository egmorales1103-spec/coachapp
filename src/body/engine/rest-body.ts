import {
  type Bone,
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  type Object3D,
  PropertyBinding,
  SkinnedMesh,
  Vector3,
} from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { RestPose } from '../logic/manifest';

const standing = new WeakMap<Object3D, ReadonlyMap<string, BufferGeometry>>();

function pose(bones: readonly Bone[], restPose: RestPose): void {
  for (const [joint, rotation] of restPose) {
    const name = PropertyBinding.sanitizeNodeName(joint);
    bones.find((bone) => bone.name === name)?.quaternion.set(...rotation);
  }
}

function standUp(mesh: SkinnedMesh, joints: readonly Matrix4[]): BufferGeometry {
  const { attributes, index } = mesh.geometry;
  const { position, normal, skinIndex, skinWeight } = attributes;
  if (!position || !normal || !skinIndex || !skinWeight) {
    throw new Error(`A «${mesh.name}» le faltan datos para tomar la pose`);
  }
  const points = new Float32Array(position.count * 3);
  const normals = new Float32Array(position.count * 3);
  const blend = new Matrix4();
  const point = new Vector3();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const total = blend.elements.fill(0);
    for (let slot = 0; slot < 4; slot += 1) {
      const weight = skinWeight.getComponent(vertex, slot);
      const joint = weight > 0 ? joints[skinIndex.getComponent(vertex, slot)] : undefined;
      if (!joint) continue;
      for (let cell = 0; cell < 16; cell += 1) {
        total[cell] = (total[cell] ?? 0) + (joint.elements[cell] ?? 0) * weight;
      }
    }
    point
      .fromBufferAttribute(position, vertex)
      .applyMatrix4(blend)
      .toArray(points, vertex * 3);
    point
      .fromBufferAttribute(normal, vertex)
      .transformDirection(blend)
      .toArray(normals, vertex * 3);
  }
  const still = new BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes)) {
    if (name !== 'skinIndex' && name !== 'skinWeight') still.setAttribute(name, attribute);
  }
  still.setAttribute('position', new BufferAttribute(points, 3));
  still.setAttribute('normal', new BufferAttribute(normals, 3));
  still.setIndex(index);
  still.computeBoundingBox();
  still.computeBoundingSphere();
  return still;
}

export function standingGeometries(
  source: Object3D,
  restPose: RestPose,
): ReadonlyMap<string, BufferGeometry> {
  const ready = standing.get(source);
  if (ready) return ready;
  const copy = SkeletonUtils.clone(source);
  const pieces: SkinnedMesh[] = [];
  copy.traverse((item) => {
    if (item instanceof SkinnedMesh) pieces.push(item);
  });
  const [first] = pieces;
  if (!first) throw new Error('El cuerpo 3D no trae músculos');
  const { bones, boneInverses } = first.skeleton;
  pose(bones, restPose);
  copy.updateMatrixWorld(true);
  const joints = bones.map((bone, index) => {
    const inverse = boneInverses[index];
    if (!inverse) throw new Error('El esqueleto 3D está incompleto');
    return new Matrix4().multiplyMatrices(bone.matrixWorld, inverse).multiply(first.bindMatrix);
  });
  const geometries = new Map(pieces.map((piece) => [piece.name, standUp(piece, joints)]));
  for (const { skeleton } of pieces) skeleton.dispose();
  standing.set(source, geometries);
  return geometries;
}
