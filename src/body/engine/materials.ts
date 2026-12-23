import {
  Color,
  type IUniform,
  type Material,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Highlight } from '../logic/highlight';

const ACCENT = new Color('#c3d686');
const RICHNESS = 0.86;
const MUSCLE_DEPTH = 0.62;
const PASSIVE_DEPTH = 0.72;
const SHEEN = new Color('#ff9a80');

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
uniform vec3 uAccent;
uniform float uRichness;
uniform float uDepth;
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
float partGrain = clamp( ( partLuma - 0.045 ) * 6.5, 0.0, 1.0 );
vec3 lit = uAccent * mix( 0.2, 0.86, partGrain ) * mix( 0.5, 1.0, partOcclusion ) * mix( 0.24, 1.0, partStripe );
diffuseColor.rgb = mix( diffuseColor.rgb, lit, partGlow * 0.92 );
diffuseColor.rgb *= 1.0 + uHover * 0.55;
`;

const EMIT = `
float partRim = pow( 1.0 - saturate( dot( normalize( vViewPosition ), normal ) ), 2.4 );
totalEmissiveRadiance += uAccent * partGlow * partStripe * ( 0.02 + partLuma * 0.22 + partRim * 0.2 );
totalEmissiveRadiance += vec3( 0.95, 0.9, 0.82 ) * uHover * ( 0.012 + partRim * 0.2 );
`;

const OCCLUDE = `
reflectedLight.indirectDiffuse *= partOcclusion;
reflectedLight.indirectSpecular *= partOcclusion * partOcclusion;
reflectedLight.directSpecular *= mix( 1.0, partOcclusion, 0.7 );
`;

const FADE = `
diffuseColor.a = mix( 1.0, mix( 0.05, 0.42, partRim ), uGhost );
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
): PartMaterial {
  const material = baseMaterial(source, isPhysical);
  const uniforms = {
    uGlow: { value: 0 },
    uStripes: { value: 0 },
    uHover: { value: 0 },
    uDim: { value: 0 },
    uGhost: { value: 0 },
    uAccent: { value: ACCENT },
    uRichness: { value: RICHNESS },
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
