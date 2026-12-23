import {
  type BodyManifest,
  DETAIL_LEVELS,
  findReadyExercises,
  parseManifest,
} from './logic/manifest';

const ASSET_FOLDER = '../body-assets/';

const manifests = import.meta.glob<unknown>('../body-assets/manifest.json', {
  eager: true,
  import: 'default',
});
const files = import.meta.glob<string>('../body-assets/**/*.glb', {
  eager: true,
  import: 'default',
  query: '?url',
});

const hasFile = (file: string): boolean => files[`${ASSET_FOLDER}${file}`] !== undefined;

function readManifest(): BodyManifest | null {
  const [content] = Object.values(manifests);
  if (content === undefined) return null;
  try {
    const manifest = parseManifest(content);
    return DETAIL_LEVELS.every((level) => hasFile(manifest.body[level].file)) ? manifest : null;
  } catch (error) {
    console.error('El manifiesto 3D no se pudo leer', error);
    return null;
  }
}

export const bodyManifest = readManifest();

export const animatedExerciseIds: readonly string[] = bodyManifest
  ? findReadyExercises(bodyManifest, hasFile)
  : [];

export function assetUrl(file: string): string {
  const url = files[`${ASSET_FOLDER}${file}`];
  if (!url) throw new Error(`Falta el recurso 3D ${file}`);
  return new URL(url, document.baseURI).href;
}
