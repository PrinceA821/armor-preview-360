import * as THREE from 'three';
import { GLTFLoader } from './vendor/loaders/GLTFLoader.js';
import { OrbitControls } from './vendor/controls/OrbitControls.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';
import { MeshoptDecoder } from './vendor/libs/meshopt_decoder.module.js';

const stage = document.querySelector('#stage');
const slot = document.querySelector('#canvas-slot');
const status = document.querySelector('#status');
const spin = document.querySelector('#spin');
const reset = document.querySelector('#reset');
const target = new THREE.Vector3(0.038, 0.512, 0.016);
const camera = new THREE.PerspectiveCamera(31, 1, 0.03, 30);
const scene = new THREE.Scene();
const clock = new THREE.Clock();
let renderer;
let frame;
let modelReady = false;
let homeDistance = 2.24;

function reportFailure(message) {
  modelReady = false;
  cancelAnimationFrame(frame);
  stage.classList.remove('ready');
  slot.hidden = true;
  spin.disabled = true;
  reset.disabled = true;
  status.textContent = message;
  status.hidden = false;
}

function start() {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setClearColor(0, 0);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '拖动或使用方向键旋转。双指或滚轮缩放。');
  slot.append(canvas);
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    reportFailure('3D 画面已中断，请刷新页面。');
  });

  const environment = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(environment, 0.075).texture;
  scene.environmentIntensity = 0.7;
  environment.dispose();
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xfff0df, 2.05);
  key.position.set(-2.2, 3, 3.6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdceaff, 0.8);
  fill.position.set(2, 1.4, -2);
  scene.add(fill);

  const shade = document.createElement('canvas');
  shade.width = shade.height = 128;
  const ink = shade.getContext('2d');
  const blur = ink.createRadialGradient(64, 64, 11, 64, 64, 62);
  blur.addColorStop(0, 'rgba(43,38,32,0.31)');
  blur.addColorStop(0.55, 'rgba(47,43,36,0.19)');
  blur.addColorStop(1, 'rgba(47,43,36,0)');
  ink.fillStyle = blur;
  ink.fillRect(0, 0, 128, 128);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(0.77, 0.67),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), transparent: true, depthWrite: false })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0.022, -0.012, -0.025);
  scene.add(floor);

  const orbit = new OrbitControls(camera, canvas);
  orbit.enablePan = false;
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.12;
  orbit.minDistance = 0.77;
  orbit.maxDistance = 6;
  orbit.minPolarAngle = 0.14;
  orbit.maxPolarAngle = 2.20;
  orbit.autoRotateSpeed = 1.35;
  orbit.target.copy(target);

  function setSpin(active) {
    spin.setAttribute('aria-pressed', String(active));
    orbit.autoRotate = active;
  }

  function home() {
    setSpin(false);
    orbit.reset();
  }

  function resize() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) return;
    const oldDistance = homeDistance;
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    homeDistance = Math.max(2.27, 1.98 / aspect);
    const previous = camera.position.clone();
    camera.position.copy(target).addScaledVector(new THREE.Vector3(0.023, 0.088, 1).normalize(), homeDistance);
    orbit.target.copy(target);
    orbit.update();
    orbit.saveState();
    if (modelReady) {
      camera.position.copy(previous.sub(target).multiplyScalar(homeDistance / oldDistance).add(target));
      orbit.update();
    }
    renderer.setSize(width, height, false);
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    orbit.update(Math.min(clock.getDelta(), 0.04));
    renderer.render(scene, camera);
  }

  orbit.addEventListener('start', () => setSpin(false));
  spin.addEventListener('click', () => setSpin(!orbit.autoRotate));
  reset.addEventListener('click', home);
  canvas.addEventListener('keydown', (event) => {
    const keys = { ArrowLeft:[-.13,0], ArrowRight:[.13,0], ArrowUp:[0,-.12], ArrowDown:[0,.12] };
    const directions = keys[event.key];
    if (!directions || !modelReady) return;
    event.preventDefault();
    setSpin(false);
    const position = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
    position.theta += directions[0];
    position.phi = THREE.MathUtils.clamp(position.phi + directions[1], orbit.minPolarAngle, orbit.maxPolarAngle);
    camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(position));
    orbit.update();
  });
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let loaded = 0;
  const partNames = ["part-00.bin", "part-01.bin", "part-02.bin", "part-03.bin", "part-04.bin", "part-05.bin", "part-06.bin", "part-07.bin", "part-08.bin", "part-09.bin", "part-10.bin", "part-11.bin", "part-12.bin"];
  const model = Promise.all(partNames.map(async (name) => {
    const response = await fetch('./model-v3/' + name);
    if (!response.ok) throw new Error('Model part unavailable');
    const data = await response.arrayBuffer();
    loaded += 1;
    status.textContent = '正在加载模型… ' + Math.round(loaded / partNames.length * 100) + '%';
    return data;
  }));
  model.then((parts) => {
    const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const glb = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
      glb.set(new Uint8Array(part), offset);
      offset += part.byteLength;
    }
    return loader.parseAsync(glb.buffer, './');
  }).then((gltf) => {
    scene.add(gltf.scene);
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      for (const key of ['map','normalMap','roughnessMap','metalnessMap','emissiveMap']) {
        if (object.material[key]) object.material[key].anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      }
    });
    modelReady = true;
    status.hidden = true;
    spin.disabled = false;
    reset.disabled = false;
    stage.classList.add('ready');
    draw();
  }).catch(() => reportFailure('模型加载失败，请刷新页面。'));
}

try {
  start();
} catch {
  reportFailure('当前浏览器无法开启 3D，可用 Safari 或 Chrome 打开。');
}

