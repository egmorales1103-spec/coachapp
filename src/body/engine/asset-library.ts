import { Material, Mesh, type Object3D, Texture } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl, bodyManifest } from '../assets';
import { type DetailLevel, EQUIPMENT_FILE, type ExerciseAsset } from '../logic/manifest';

export type ProgressListener = (share: number) => void;

function disposeTree(root: Object3D): void {
  root.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    item.geometry.dispose();
    const materials: unknown[] = Array.isArray(item.material) ? item.material : [item.material];
    for (const material of materials) {
      if (!(material instanceof Material)) continue;
      for (const value of Object.values(material)) {
        if (!(value instanceof Texture)) continue;
        value.dispose();
        if (value.image instanceof ImageBitmap) value.image.close();
      }
      material.dispose();
    }
  });
}

export class AssetLibrary {
  readonly #loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  readonly #files = new Map<string, Promise<GLTF>>();
  #isDisposed = false;

  loadBody(level: DetailLevel, onProgress: ProgressListener): Promise<GLTF> {
    if (!bodyManifest) throw new Error('El cuerpo 3D no está en esta versión de la app');
    const { file, bytes } = bodyManifest.body[level];
    return this.#load(file, ({ loaded }) => onProgress(Math.min(loaded / bytes, 1)));
  }

  loadExercise({ file }: ExerciseAsset): Promise<GLTF> {
    return this.#load(file);
  }

  loadEquipment(): Promise<GLTF> {
    return this.#load(EQUIPMENT_FILE);
  }

  dispose(): void {
    this.#isDisposed = true;
    for (const [file, pending] of this.#files) {
      pending.then(
        (gltf) => disposeTree(gltf.scene),
        () => this.#files.delete(file),
      );
    }
    this.#files.clear();
  }

  #load(file: string, onProgress?: (event: ProgressEvent) => void): Promise<GLTF> {
    if (this.#isDisposed) throw new Error('La vista 3D ya se cerró');
    const ready = this.#files.get(file);
    if (ready) return ready;
    const loading = this.#loader.loadAsync(assetUrl(file), onProgress).catch((error: unknown) => {
      this.#files.delete(file);
      throw new Error(`No se pudo cargar ${file}`, { cause: error });
    });
    this.#files.set(file, loading);
    return loading;
  }
}
