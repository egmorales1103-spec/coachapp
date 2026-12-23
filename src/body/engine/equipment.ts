import { Mesh, MeshStandardMaterial, type Object3D, PropertyBinding } from 'three';
import type { EquipmentPlacement } from '../logic/manifest';

const MAT_COLOR = 0.018;

export function placeEquipment(
  source: Object3D,
  placements: readonly EquipmentPlacement[],
): Object3D[] {
  return placements.map(({ node, as, position, quaternion }) => {
    const original = source.children.find(
      ({ name, userData }) => userData.name === node || name === node,
    );
    if (!original) throw new Error(`Falta el equipo ${node}`);
    const copy = original.clone();
    copy.name = PropertyBinding.sanitizeNodeName(as);
    if (position) copy.position.set(...position);
    if (quaternion) copy.quaternion.set(...quaternion);
    copy.traverse((item) => {
      if (!(item instanceof Mesh)) return;
      item.castShadow = true;
      item.receiveShadow = true;
      if (item.material instanceof MeshStandardMaterial && item.material.name === 'mat') {
        item.material.color.setScalar(MAT_COLOR);
        item.material.envMapIntensity = 0.4;
      }
    });
    return copy;
  });
}
