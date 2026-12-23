import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, quantize, reorder, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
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
  const levels = [
    { name: 'high', ratio: 1, error: 0, textures: 'high' },
    { name: 'medium', ratio: 0.32, error: 0.02, textures: 'medium' },
    { name: 'low', ratio: 0.1, error: 0.08, textures: 'low' },
  ];
  mkdirSync(output, { recursive: true });
  for (const level of levels) {
    const document = await io.read(join(build, `body-${level.textures}-source.glb`));
    if (level.ratio < 1) {
      await document.transform(
        weld(),
        simplify({ simplifier: MeshoptSimplifier, ratio: level.ratio, error: level.error, lockBorder: false }),
      );
    }
    await compress(document);
    const file = resolve(output, `body-${level.name}.glb`);
    await io.write(file, document);
    console.log(level.name, triangles(document), `${(statSync(file).size / 1e6).toFixed(2)} MB`);
  }
}
export { compress, pack };
