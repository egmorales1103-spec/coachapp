import {
  Color,
  type IUniform,
  type Material,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { CLEARING_FADE, type Clearing, OPEN_CLEARING } from '../logic/clearing';
import type { Highlight } from '../logic/highlight';

const ACCENT = new Color('#92ad68');
const RICHNESS = 1.12;
const MUSCLE_DEPTH = 1.3;
const PASSIVE_DEPTH = 1.12;
const MUSCLE_FIBER = 0.06;
const PASSIVE_FIBER = 0.2;
const SHEEN = new Color('#ff9a80');

export class ClearingUniforms {
  readonly center = { value: new Vector3() };
  readonly half = { value: new Vector3() };

  constructor() {
    this.set(OPEN_CLEARING);
  }

  set({ center, half }: Clearing): void {
    this.center.value.set(...center);
    this.half.value.set(...half);
  }
}

export interface PartMaterial {
  material: MeshStandardMaterial;
  apply: (highlight: Highlight) => void;
}

const DECLARATIONS = `
uniform float uGlow;
uniform float uStripes;
uniform float uHover;
uniform float uDim;
uniform float uGhost;
uniform vec3 uClearCenter;
uniform vec3 uClearHalf;
uniform vec3 uAccent;
uniform float uRichness;
uniform float uDepth;
uniform float uFiber;
float partGrain;
varying vec3 vPartPosition;
float partLuma;
float partStripe;
`;

const TINT = `
float partOcclusion = vColor.r;
partLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
diffuseColor.rgb = max( mix( vec3( partLuma ), diffuseColor.rgb, uRichness ), 0.0 ) * uDepth;
diffuseColor.rgb *= mix( 0.62, 1.0, partOcclusion );
float stripeWave = ( vPartPosition.y + vPartPosition.x * 0.55 ) * 52.0;
float stripeWidth = max( fwidth( stripeWave ), 0.0001 );
float stripeEdge = abs( fract( stripeWave ) - 0.5 );
partStripe = mix( 1.0, smoothstep( 0.27 - stripeWidth, 0.27 + stripeWidth, stripeEdge ), uStripes );
float partGlow = uGlow;
vec3 quiet = mix( diffuseColor.rgb, vec3( partLuma ), 0.55 ) * 0.42;
diffuseColor.rgb = mix( diffuseColor.rgb, quiet, uDim );
partGrain = clamp( partLuma / uFiber, 0.0, 1.12 );
vec3 fiber = uAccent * 0.36 * pow( partGrain, 1.7 ) * mix( 0.3, 1.0, partOcclusion );
vec3 warmth = diffuseColor.rgb * vec3( 0.34, 0.42, 0.42 );
vec3 lit = ( fiber + warmth ) * mix( 0.2, 1.0, partStripe );
diffuseColor.rgb = mix( diffuseColor.rgb, lit, partGlow );
diffuseColor.rgb *= 1.0 + uHover * 0.55;
`;

const EMIT = `
float partRim = pow( 1.0 - saturate( dot( normalize( vViewPosition ), normal ) ), 2.4 );
totalEmissiveRadiance += uAccent * partGlow * partStripe * ( 0.012 + partGrain * 0.022 + partRim * 0.12 ) * partOcclusion;
totalEmissiveRadiance += vec3( 0.95, 0.9, 0.82 ) * uHover * ( 0.012 + partRim * 0.2 );
`;

const OCCLUDE = `
reflectedLight.indirectDiffuse *= partOcclusion;
reflectedLight.indirectSpecular *= partOcclusion * partOcclusion;
reflectedLight.directSpecular *= mix( 1.0, partOcclusion, 0.7 );
`;

const FADE = `
vec3 mirrored = vec3( abs( vPartPosition.x ), vPartPosition.yz );
float beyondClearing = length( max( abs( mirrored - uClearCenter ) - uClearHalf, 0.0 ) );
float cleared = uGhost * ( 1.0 - smoothstep( 0.0, ${CLEARING_FADE}, beyondClearing ) );
diffuseColor.a = mix( 1.0, mix( 0.05, 0.42, partRim ), cleared );
`;

function patch(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: Readonly<Record<string, IUniform>>,
): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPartPosition;')
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvPartPosition = ( modelMatrix * vec4( position, 1.0 ) ).xyz;',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${DECLARATIONS}`)
    .replace('#include <color_fragment>', TINT)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${EMIT}`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${OCCLUDE}`)
    .replace('#include <opaque_fragment>', `${FADE}\n#include <opaque_fragment>`);
}

function baseMaterial(source: MeshStandardMaterial, isPhysical: boolean): MeshStandardMaterial {
  const shared = {
    name: source.name,
    map: source.map,
    normalMap: source.normalMap,
    normalScale: source.normalScale.clone(),
    roughness: source.roughness,
    metalness: 0,
    vertexColors: true,
  };
  if (!isPhysical || source.name !== 'muscle') return new MeshStandardMaterial(shared);
  return new MeshPhysicalMaterial({
    ...shared,
    sheen: 0.3,
    sheenRoughness: 0.42,
    sheenColor: SHEEN,
    clearcoat: 0.16,
    clearcoatRoughness: 0.46,
    specularIntensity: 0.8,
  });
}

export function createPartMaterial(
  source: MeshStandardMaterial,
  isPhysical: boolean,
  clearing: ClearingUniforms,
): PartMaterial {
  const material = baseMaterial(source, isPhysical);
  const uniforms = {
    uGlow: { value: 0 },
    uStripes: { value: 0 },
    uHover: { value: 0 },
    uDim: { value: 0 },
    uGhost: { value: 0 },
    uClearCenter: clearing.center,
    uClearHalf: clearing.half,
    uAccent: { value: ACCENT },
    uRichness: { value: RICHNESS },
    uFiber: { value: source.name === 'muscle' ? MUSCLE_FIBER : PASSIVE_FIBER },
    uDepth: { value: source.name === 'muscle' ? MUSCLE_DEPTH : PASSIVE_DEPTH },
  };
  material.onBeforeCompile = (shader) => patch(shader, uniforms);
  material.customProgramCacheKey = () => 'coachdesk-part';
  return {
    material,
    apply: ({ glow, stripes, hover, dim, ghost }) => {
      uniforms.uGlow.value = glow;
      uniforms.uStripes.value = stripes;
      uniforms.uHover.value = hover;
      uniforms.uDim.value = dim;
      uniforms.uGhost.value = ghost;
      const isTransparent = ghost > 0;
      if (material.transparent !== isTransparent) {
        material.transparent = isTransparent;
        material.needsUpdate = true;
      }
    },
  };
}

export const createDepthMaterial = (): Material =>
  new MeshBasicMaterial({ colorWrite: false, transparent: true });
