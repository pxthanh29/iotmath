import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.158.0/build/three.module.js";
import { GLTFLoader } from "https://cdn.jsdelivr.net/npm/three@0.158.0/examples/jsm/loaders/GLTFLoader.js";

// ====== SCENE ======
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x222222);

// ====== CAMERA ======
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
camera.position.set(0, 0, 5);

// ====== RENDERER ======
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

// ====== LIGHT ======
const light = new THREE.DirectionalLight(0xffffff, 1);
light.position.set(5, 5, 5);
scene.add(light);

const ambient = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambient);

// ====== MODEL ======
let model;
let baseScale = 1;

// ====== CREATE TEXT LABEL ======
function createTextSprite(text) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  canvas.width = 256;
  canvas.height = 256;

  ctx.fillStyle = "white";
  ctx.font = "bold 80px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture });
  const sprite = new THREE.Sprite(material);

  sprite.scale.set(0.5, 0.5, 0.5);
  return sprite;
}

// ====== CREATE CUSTOM AXIS ======
function createCustomAxes() {
  const group = new THREE.Group();

  const length = 2; // ngắn hơn
  const thickness = 0.03; // dày hơn

  const createAxis = (dir, color) => {
    const geometry = new THREE.CylinderGeometry(thickness, thickness, length);
    const material = new THREE.MeshBasicMaterial({ color });

    const mesh = new THREE.Mesh(geometry, material);

    if (dir === "x") mesh.rotation.z = Math.PI / 2;
    if (dir === "z") mesh.rotation.x = Math.PI / 2;

    mesh.position[dir] = length / 2;

    return mesh;
  };

  // X - đỏ
  const xAxis = createAxis("x", 0xff0000);
  const xLabel = createTextSprite("X");
  xLabel.position.set(length + 0.2, 0, 0);

  // Y - xanh lá
  const yAxis = createAxis("y", 0x00ff00);
  const yLabel = createTextSprite("Y");
  yLabel.position.set(0, length + 0.2, 0);

  // Z - xanh dương
  const zAxis = createAxis("z", 0x0000ff);
  const zLabel = createTextSprite("Z");
  zLabel.position.set(0, 0, length + 0.2);

  group.add(xAxis, yAxis, zAxis);
  group.add(xLabel, yLabel, zLabel);

  return group;
}

// ====== LOAD MODEL ======
const loader = new GLTFLoader();
loader.load("./heart.glb", (gltf) => {
  model = gltf.scene;

  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  model.position.sub(center);

  const maxDim = Math.max(size.x, size.y, size.z);
  baseScale = 3 / maxDim;
  model.scale.setScalar(baseScale);

  // 👉 ADD CUSTOM AXIS (chỉ 1 cái duy nhất)
  const axes = createCustomAxes();

  // fix scale để trục không bị co giãn theo tim
  axes.scale.set(1 / baseScale, 1 / baseScale, 1 / baseScale);

  model.add(axes);

  scene.add(model);
});

// ====== UI ======
const yawEl = document.getElementById("yaw");
const pitchEl = document.getElementById("pitch");
const rollEl = document.getElementById("roll");

// ====== HEARTBEAT ======
let heartbeatTime = 0;

// ====== SSE ======
const source = new EventSource("/events");

source.addEventListener("data", function (event) {
  if (!model) return;

  const d = JSON.parse(event.data);

  const q = new THREE.Quaternion(d.y, d.z, d.x, d.w);
  q.normalize();

  model.quaternion.copy(q);

  const euler = new THREE.Euler().setFromQuaternion(q, "YXZ");

  const yaw = THREE.MathUtils.radToDeg(euler.y).toFixed(1);
  const pitch = THREE.MathUtils.radToDeg(euler.x).toFixed(1);
  const roll = THREE.MathUtils.radToDeg(euler.z).toFixed(1);

  yawEl.textContent = yaw;
  pitchEl.textContent = pitch;
  rollEl.textContent = roll;
});

// ====== LOOP ======
function animate() {
  requestAnimationFrame(animate);

  if (model) {
    heartbeatTime += 0.02;

    const scale = baseScale * (1 + 0.05 * Math.sin(heartbeatTime * 4));
    model.scale.setScalar(scale);
  }

  renderer.render(scene, camera);
}
animate();

// ====== RESIZE ======
window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});