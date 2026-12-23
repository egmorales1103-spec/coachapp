import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0b0c');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

const addLight = (color, intensity, x, y, z, shadow) => {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.set(x, y, z);
  light.target.position.set(0, 0.85, 0);
  if (shadow) {
    light.castShadow = true;
    light.shadow.mapSize.set(4096, 4096);
    Object.assign(light.shadow.camera, { left: -1.4, right: 1.4, top: 1.5, bottom: -1.3, near: 0.5, far: 9 });
    light.shadow.radius = 5;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.004;
  }
  scene.add(light, light.target);
  return light;
};
const lights = new THREE.Group();
scene.add(lights);
const key = addLight('#fff1e2', 2.1, 2.2, 3.4, 3.0, true);
const rimLeft = addLight('#a9c4ff', 2.3, -2.6, 2.4, -2.8, false);
const rimRight = addLight('#ffd9bd', 1.6, 2.8, 1.8, -2.4, false);
lights.add(key, rimLeft, rimRight, key.target, rimLeft.target, rimRight.target);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(3, 96),
  new THREE.MeshStandardMaterial({ color: '#08080a', roughness: 0.9, metalness: 0 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 30);
const controls = new OrbitControls(camera, renderer.domElement);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
const load = (url) => {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  return cache.get(url);
};

const physical = (source) => {
  const material = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(material, source);
  material.defines = { STANDARD: '', PHYSICAL: '' };
  material.sheen = 0.35;
  material.sheenRoughness = 0.45;
  material.sheenColor = new THREE.Color('#ff9d86');
  material.specularIntensity = 0.75;
  return material;
};

const state = { body: null, mixers: [], equipment: null };

const showBody = async (url) => {
  if (state.url === url) return;
  if (state.body) state.body.removeFromParent();
  const gltf = await load(url);
  state.url = url;
  state.body = gltf.scene;
  const replaced = new Map();
  state.body.traverse((item) => {
    if (!item.isMesh) return;
    item.castShadow = true;
    item.receiveShadow = true;
    item.frustumCulled = false;
    item.material.map.anisotropy = 8;
    item.material.normalMap.anisotropy = 8;
    if (item.material.name === 'muscle' && !item.material.isMeshPhysicalMaterial) {
      if (!replaced.has(item.material)) replaced.set(item.material, physical(item.material));
      item.material = replaced.get(item.material);
    }
  });
  state.rest = new Map();
  state.body.traverse((item) => {
    if (item.isBone) state.rest.set(item, { position: item.position.clone(), quaternion: item.quaternion.clone() });
  });
  scene.add(state.body);
};

const equipmentRoots = async (names) => {
  state.equipment?.removeFromParent();
  state.equipment = null;
  if (names.length === 0) return;
  const gltf = await load('/src/body-assets/equipment.glb');
  const group = new THREE.Group();
  for (const { node, as, position, quaternion } of names) {
    const source = gltf.scene.children.find((item) => item.userData.name === node || item.name === node);
    const copy = source.clone();
    copy.name = THREE.PropertyBinding.sanitizeNodeName(as);
    if (position) copy.position.fromArray(position);
    if (quaternion) copy.quaternion.fromArray(quaternion);
    copy.traverse((item) => {
      if (item.isMesh) {
        item.castShadow = true;
        item.receiveShadow = true;
      }
    });
    group.add(copy);
  }
  state.equipment = group;
  scene.add(group);
};

const restoreRest = () => {
  for (const [joint, rest] of state.rest) {
    joint.position.copy(rest.position);
    joint.quaternion.copy(rest.quaternion);
  }
};

const applyClip = async (url, seconds) => {
  for (const mixer of state.mixers) mixer.stopAllAction();
  state.mixers = [];
  restoreRest();
  if (!url) return;
  const gltf = await load(url);
  const container = new THREE.Group();
  scene.add(container);
  container.add(state.body);
  if (state.equipment) container.add(state.equipment);
  const mixer = new THREE.AnimationMixer(container);
  for (const clip of gltf.animations) mixer.clipAction(clip).play();
  mixer.setTime(seconds);
  state.mixers.push(mixer);
};

const applyPose = (pose) => {
  for (const [name, quaternion] of Object.entries(pose)) {
    const joint = state.body.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
    if (!joint) throw new Error(`unknown joint ${name}`);
    joint.quaternion.fromArray(quaternion);
  }
};

window.shoot = async (shot) => {
  const [width, height] = shot.size ?? [900, 1200];
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  await showBody(shot.body);
  await equipmentRoots(shot.equipment ?? []);
  await applyClip(shot.clip, shot.time ?? 0);
  if (shot.pose) applyPose(shot.pose);
  state.body.traverse((item) => {
    if (!item.isMesh) return;
    const original = item.userData.name;
    item.visible = !(shot.hide ?? []).includes(original);
    if (shot.active) {
      item.userData.base ??= item.material;
      const active = shot.active.some((id) => original.startsWith(`${id}.`));
      item.material = item.userData.base;
      if (active) {
        item.material = item.userData.base.clone();
        item.material.color = new THREE.Color(1.7, 1.25, 1.1);
        item.material.emissive = new THREE.Color('#ff3b1f');
        item.material.emissiveMap = item.material.map;
        item.material.emissiveIntensity = 0.9;
      }
    }
  });
  const azimuth = THREE.MathUtils.degToRad(shot.azimuth ?? 0);
  const elevation = THREE.MathUtils.degToRad(shot.elevation ?? 4);
  const target = new THREE.Vector3(...(shot.target ?? [0, 0.84, 0.05]));
  const reach = shot.distance ?? 3.9;
  camera.fov = shot.fov ?? 28;
  camera.aspect = width / height;
  camera.position.set(
    target.x + reach * Math.sin(azimuth) * Math.cos(elevation),
    target.y + reach * Math.sin(elevation),
    target.z + reach * Math.cos(azimuth) * Math.cos(elevation),
  );
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  controls.target.copy(target);
  lights.rotation.y = azimuth;
  scene.updateMatrixWorld(true);
  renderer.render(scene, camera);
  return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
};

window.play = (rate = 1) => {
  let last = performance.now();
  const tick = (now) => {
    for (const mixer of state.mixers) mixer.update(((now - last) / 1000) * rate);
    last = now;
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
window.studioReady = true;
