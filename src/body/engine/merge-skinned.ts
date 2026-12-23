import {
  BufferAttribute,
  BufferGeometry,
  InterleavedBufferAttribute,
  type SkinnedMesh,
} from 'three';

type AnyAttribute = BufferAttribute | InterleavedBufferAttribute;

function copyRows(source: AnyAttribute, target: BufferAttribute, firstRow: number): void {
  const { itemSize, count } = target;
  const isInterleaved = source instanceof InterleavedBufferAttribute;
  const from = isInterleaved ? source.data.array : source.array;
  const stride = isInterleaved ? source.data.stride : source.itemSize;
  const offset = isInterleaved ? source.offset : 0;
  const rows = Math.min(source.count, count - firstRow);
  for (let row = 0; row < rows; row += 1) {
    for (let part = 0; part < itemSize; part += 1) {
      target.array[(firstRow + row) * itemSize + part] = from[row * stride + offset + part] ?? 0;
    }
  }
}

function emptyLike(source: AnyAttribute, count: number): BufferAttribute {
  const { array } = source instanceof InterleavedBufferAttribute ? source.data : source;
  const TypedArray = array.constructor as new (length: number) => typeof array;
  return new BufferAttribute(
    new TypedArray(count * source.itemSize),
    source.itemSize,
    source.normalized,
  );
}

export function mergeSkinned(meshes: readonly SkinnedMesh[]): BufferGeometry {
  const [first] = meshes;
  if (!first) throw new Error('No hay piezas del cuerpo para unir');
  const merged = new BufferGeometry();
  const vertices = meshes.reduce(
    (total, { geometry }) => total + (geometry.attributes.position?.count ?? 0),
    0,
  );
  for (const [name, sample] of Object.entries(first.geometry.attributes)) {
    const target = emptyLike(sample as AnyAttribute, vertices);
    let row = 0;
    for (const { geometry } of meshes) {
      const source = geometry.attributes[name];
      if (!source) throw new Error(`A una pieza del cuerpo le falta «${name}»`);
      copyRows(source as AnyAttribute, target, row);
      row += source.count;
    }
    merged.setAttribute(name, target);
  }
  const indexes = new Uint32Array(
    meshes.reduce((total, { geometry }) => total + (geometry.index?.count ?? 0), 0),
  );
  let position = 0;
  let base = 0;
  for (const { geometry } of meshes) {
    const { index } = geometry;
    if (!index) throw new Error('Una pieza del cuerpo no trae índice');
    for (let item = 0; item < index.count; item += 1) {
      indexes[position + item] = index.getX(item) + base;
    }
    position += index.count;
    base += geometry.attributes.position?.count ?? 0;
  }
  merged.setIndex(new BufferAttribute(indexes, 1));
  return merged;
}
