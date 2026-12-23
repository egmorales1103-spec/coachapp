import {
  CircleGeometry,
  Color,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshDepthMaterial,
  type Object3D,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

const REACH = 1.7;
const CONTACT_HEIGHT = 0.42;
const CONTACT_SIZE = 256;
const BLUR_STEPS = [2.6, 1.1];
const HIDDEN_LAYER = 1;

const QUAD_VERTEX = `
varying vec2 vPoint;
void main() {
  vPoint = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

const BLUR_FRAGMENT = `
uniform sampler2D uSource;
uniform vec2 uStep;
varying vec2 vPoint;
void main() {
  float sum = texture2D( uSource, vPoint ).a * 0.1964;
  sum += ( texture2D( uSource, vPoint + uStep * 1.41 ).a + texture2D( uSource, vPoint - uStep * 1.41 ).a ) * 0.2969;
  sum += ( texture2D( uSource, vPoint + uStep * 3.29 ).a + texture2D( uSource, vPoint - uStep * 3.29 ).a ) * 0.0945;
  sum += ( texture2D( uSource, vPoint + uStep * 5.18 ).a + texture2D( uSource, vPoint - uStep * 5.18 ).a ) * 0.0104;
  gl_FragColor = vec4( 0.0, 0.0, 0.0, sum );
}
`;

const POOL_VERTEX = `
varying vec2 vFloor;
void main() {
  vFloor = ( modelMatrix * vec4( position, 1.0 ) ).xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const POOL_FRAGMENT = `
uniform sampler2D uContact;
uniform vec3 uTint;
uniform vec2 uCenter;
varying vec2 vFloor;
void main() {
  vec2 local = vFloor - uCenter;
  float fade = smoothstep( ${REACH.toFixed(2)}, 0.05, length( local ) );
  vec2 point = vec2( 0.5 - local.x / ${(REACH * 2).toFixed(2)}, 0.5 + local.y / ${(REACH * 2).toFixed(2)} );
  float contact = min( texture2D( uContact, point ).a * 1.7, 0.96 );
  float light = fade * fade * 0.62;
  float grain = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5;
  float alpha = max( light + grain / 255.0, contact * fade );
  gl_FragColor = vec4( uTint * ( 1.0 - contact ), alpha );
  #include <colorspace_fragment>
}
`;

const createTarget = (): WebGLRenderTarget =>
  new WebGLRenderTarget(CONTACT_SIZE, CONTACT_SIZE, {
    type: HalfFloatType,
    depthBuffer: true,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
  });

function createHeightMaterial(): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
      'gl_FragColor = vec4( 0.0, 0.0, 0.0, pow( 1.0 - fragCoordZ, 2.2 ) );',
    );
  };
  return material;
}

function createShadeMaterial(): ShadowMaterial {
  const material = new ShadowMaterial({ opacity: 0.3, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;')
      .replace(
        '#include <tonemapping_fragment>',
        'gl_FragColor.a *= smoothstep( 1.15, 0.1, length( vFloor ) );\n#include <tonemapping_fragment>',
      );
  };
  return material;
}

export class Ground {
  readonly group = new Group();
  readonly #front = createTarget();
  readonly #back = createTarget();
  readonly #height = createHeightMaterial();
  readonly #camera = new OrthographicCamera(-REACH, REACH, REACH, -REACH, 0, CONTACT_HEIGHT);
  readonly #blur = new ShaderMaterial({
    uniforms: { uSource: { value: null as Texture | null }, uStep: { value: new Vector2() } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: BLUR_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  readonly #quad = new Mesh(new PlaneGeometry(2, 2), this.#blur);
  readonly #quadScene = new Scene();
  readonly #disc = new CircleGeometry(REACH, 72);
  readonly #pool = new ShaderMaterial({
    uniforms: {
      uContact: { value: this.#front.texture },
      uTint: { value: new Color('#34343a') },
      uCenter: { value: new Vector2() },
    },
    vertexShader: POOL_VERTEX,
    fragmentShader: POOL_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  readonly #shade = createShadeMaterial();
  readonly #hidden: Object3D[];

  constructor() {
    const pool = new Mesh(this.#disc, this.#pool);
    const shade = new Mesh(this.#disc, this.#shade);
    pool.renderOrder = -2;
    shade.renderOrder = -1;
    shade.position.y = 0.0005;
    shade.receiveShadow = true;
    for (const mesh of [pool, shade]) mesh.rotation.x = -Math.PI / 2;
    this.group.add(pool, shade);
    this.#hidden = [pool, shade];
    this.#quad.frustumCulled = false;
    this.#quadScene.add(this.#quad);
    this.#camera.rotation.x = Math.PI / 2;
    this.#camera.layers.enable(HIDDEN_LAYER);
  }

  center(x: number, z: number): void {
    this.group.position.set(x, 0, z);
    this.#camera.position.set(x, 0, z);
    this.#pool.uniforms.uCenter?.value.set(x, z);
  }

  renderContact(renderer: WebGLRenderer, scene: Scene): void {
    const target = renderer.getRenderTarget();
    const { environment, background } = scene;
    const needsShadow = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    for (const item of this.#hidden) item.visible = false;
    scene.environment = null;
    scene.background = null;
    scene.overrideMaterial = this.#height;
    renderer.setRenderTarget(this.#front);
    renderer.render(scene, this.#camera);
    scene.overrideMaterial = null;
    scene.environment = environment;
    scene.background = background;
    for (const item of this.#hidden) item.visible = true;
    for (const spread of BLUR_STEPS) {
      this.#blurInto(renderer, this.#front, this.#back, spread / CONTACT_SIZE, 0);
      this.#blurInto(renderer, this.#back, this.#front, 0, spread / CONTACT_SIZE);
    }
    renderer.setRenderTarget(target);
    renderer.shadowMap.needsUpdate = needsShadow;
  }

  dispose(): void {
    this.#front.dispose();
    this.#back.dispose();
    this.#height.dispose();
    this.#blur.dispose();
    this.#quad.geometry.dispose();
    this.#disc.dispose();
    this.#pool.dispose();
    this.#shade.dispose();
  }

  #blurInto(
    renderer: WebGLRenderer,
    source: WebGLRenderTarget,
    target: WebGLRenderTarget,
    stepX: number,
    stepY: number,
  ): void {
    const { uSource, uStep } = this.#blur.uniforms;
    if (!uSource || !uStep) throw new Error('El desenfoque de la sombra no está listo');
    uSource.value = source.texture;
    uStep.value.set(stepX, stepY);
    renderer.setRenderTarget(target);
    renderer.render(this.#quadScene, this.#camera);
  }
}
