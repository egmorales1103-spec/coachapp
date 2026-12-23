import {
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';

interface Panel {
  size: readonly [width: number, height: number];
  position: readonly [x: number, y: number, z: number];
  color: string;
  strength: number;
}

const PANELS: readonly Panel[] = [
  { size: [3.4, 4.2], position: [4.2, 3.4, 3.6], color: '#fff3e6', strength: 9 },
  { size: [2.6, 5], position: [-5, 1.8, 2.6], color: '#dfe8ff', strength: 2.6 },
  { size: [1.1, 6], position: [-4, 2.2, -4.2], color: '#cfdcff', strength: 13 },
  { size: [1.1, 6], position: [4.4, 2.2, -4], color: '#ffe4cc', strength: 10 },
  { size: [5, 2.2], position: [0, 5.6, 0.4], color: '#ffffff', strength: 4.5 },
  { size: [7, 1.2], position: [0, -3.4, 4], color: '#8d8f99', strength: 0.7 },
];
const ROOM_SIZE = 12;
const ENVIRONMENT_BLUR = 0.035;
const SHADOW_REACH = 1.25;
const BODY_MIDDLE = 0.82;

export function createStudioEnvironment(renderer: WebGLRenderer): {
  texture: Texture;
  dispose: () => void;
} {
  const room = new Scene();
  const walls = new Mesh(
    new BoxGeometry(ROOM_SIZE, ROOM_SIZE, ROOM_SIZE),
    new MeshBasicMaterial({ color: '#17171a', side: BackSide }),
  );
  room.add(walls);
  const panels = PANELS.map(({ size, position, color, strength }) => {
    const panel = new Mesh(
      new PlaneGeometry(...size),
      new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength) }),
    );
    panel.position.set(...position);
    panel.lookAt(0, 0, 0);
    room.add(panel);
    return panel;
  });
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room, ENVIRONMENT_BLUR);
  generator.dispose();
  for (const { geometry, material } of [walls, ...panels]) {
    geometry.dispose();
    material.dispose();
  }
  return { texture: target.texture, dispose: () => target.dispose() };
}

export class StudioLights {
  readonly group = new Group();
  readonly #key: DirectionalLight;

  constructor(shadowSize: number) {
    this.#key = this.#add('#fff0e0', 2.5, [1.9, 3.3, 2.7]);
    this.#add('#b4caff', 1.7, [-2.6, 2.2, -2.6]);
    this.#add('#ffdcc2', 1.25, [2.8, 1.7, -2.3]);
    this.#key.castShadow = true;
    const { shadow } = this.#key;
    shadow.mapSize.set(shadowSize, shadowSize);
    shadow.camera.near = 1;
    shadow.camera.far = 8;
    shadow.radius = 4;
    shadow.bias = -0.0005;
    shadow.normalBias = 0.006;
    this.cover(SHADOW_REACH, BODY_MIDDLE);
  }

  cover(reach: number, middle: number): void {
    const { camera } = this.#key.shadow;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    camera.updateProjectionMatrix();
    this.group.position.y = middle - BODY_MIDDLE;
  }

  turn(azimuth: number): void {
    this.group.rotation.y = azimuth;
  }

  dispose(): void {
    this.#key.dispose();
  }

  #add(
    color: string,
    intensity: number,
    position: readonly [number, number, number],
  ): DirectionalLight {
    const light = new DirectionalLight(color, intensity);
    light.position.set(...position);
    light.target.position.set(0, BODY_MIDDLE, 0);
    this.group.add(light, light.target);
    return light;
  }
}

export const STUDIO_SHADOW_TYPE = PCFShadowMap;
