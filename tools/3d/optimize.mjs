import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const triangles = (document) =>
  document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .reduce((total, primitive) => total + primitive.getIndices().getCount() / 3, 0);

const pack = (document) =>
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

const CLIP_STEP = 2 ** -16;

const packClip = (document) => {
  for (const accessor of document.getRoot().listAccessors())
    accessor.setArray(accessor.getArray().map((value) => Math.round(value / CLIP_STEP) * CLIP_STEP));
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
};

const compress = async (document) => {
  await document.transform(
    prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 13, quantizeWeight: 8, quantizationVolume: 'scene' }),
  );
  pack(document);
};

const [, , build, output] = process.argv;
if (import.meta.main) {
  mkdirSync(output, { recursive: true });
  for (const level of ['high', 'medium', 'low']) {
    const document = await io.read(join(build, `body-${level}-source.glb`));
    await compress(document);
    const file = resolve(output, `body-${level}.glb`);
    await io.write(file, document);
    console.log(level, triangles(document), `${(statSync(file).size / 1e6).toFixed(2)} MB`);
  }
}

export { compress, packClip };
