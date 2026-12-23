import { animatedExerciseIds, assetUrl, bodyManifest } from './assets';
import { deviceQuality } from './engine/device';
import { EQUIPMENT_FILE } from './logic/manifest';

export function offlineFileUrls(): string[] {
  if (!bodyManifest) return [];
  const { body, exercises } = bodyManifest;
  const movements = animatedExerciseIds.flatMap((id) => exercises.get(id)?.file ?? []);
  const equipment = movements.length > 0 ? [EQUIPMENT_FILE] : [];
  return [body[deviceQuality().detail].file, ...equipment, ...movements].map(assetUrl);
}
