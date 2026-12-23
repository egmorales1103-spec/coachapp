import {
  AnimationMixer,
  Box3,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  SkinnedMesh,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl, bodyManifest } from '../../src/body/assets';
import { placeEquipment } from '../../src/body/engine/equipment';
import { cameraAxes } from '../../src/body/logic/framing';
import { EQUIPMENT_FILE } from '../../src/body/logic/manifest';
import { findExercise } from '../../src/shared/platform/exercises';

export interface ViewAngle {
  azimuth: number;
  elevation: number;
}

export type VisibleArea = Readonly<Record<string, number>>;

const SIZE = 220;
const HALF_WIDTH = 1.25;
const POSES = [0, 0.25, 0.5, 0.75];
const EYE_DISTANCE = 6;

export async function measureVisibility(
  exerciseId: string,
  angles: readonly ViewAngle[],
): Promise<VisibleArea[]> {
  const exercise = findExercise(exerciseId);
  const asset = bodyManifest?.exercises.get(exerciseId);
  if (!bodyManifest || !exercise || !asset) throw new Error(`Falta el ejercicio ${exerciseId}`);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [body, movement, equipment] = await Promise.all([
    loader.loadAsync(assetUrl(bodyManifest.body.low.file)),
    loader.loadAsync(assetUrl(asset.file)),
    loader.loadAsync(assetUrl(EQUIPMENT_FILE)),
  ]);
  const [clip] = movement.animations;
  if (!clip) throw new Error(`${exerciseId} no trae movimiento`);
  const root = new Group();
  root.add(body.scene, ...placeEquipment(equipment.scene, asset.equipment));
  const { primary } = exercise;
  root.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const mark = primary.indexOf(item.userData.muscle) + 1;
    item.material = new MeshBasicMaterial({
      color: new Color(mark / 255, 0, 0),
      side: DoubleSide,
    });
    if (item instanceof SkinnedMesh) item.frustumCulled = false;
  });
  const scene = new Scene().add(root);
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip).play();
  const renderer = new WebGLRenderer({ antialias: false });
  const target = new WebGLRenderTarget(SIZE, SIZE);
  const camera = new OrthographicCamera(
    -HALF_WIDTH,
    HALF_WIDTH,
    HALF_WIDTH,
    -HALF_WIDTH,
    0.1,
    EYE_DISTANCE * 2,
  );
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const counts = angles.map(() => primary.map(() => 0));
  for (const pose of POSES) {
    action.time = clip.duration * pose;
    mixer.update(0);
    root.updateMatrixWorld(true);
    const center = new Box3().setFromObject(body.scene, true).getCenter(new Vector3());
    for (const [index, { azimuth, elevation }] of angles.entries()) {
      camera.position
        .set(...cameraAxes(azimuth, elevation).back)
        .multiplyScalar(EYE_DISTANCE)
        .add(center);
      camera.lookAt(center);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
      const count = counts[index] ?? [];
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const mark = pixels[offset] ?? 0;
        if (mark > 0) count[mark - 1] = (count[mark - 1] ?? 0) + 1;
      }
    }
  }
  target.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return counts.map((count) =>
    Object.fromEntries(primary.map((muscle, index) => [muscle, count[index] ?? 0])),
  );
}
