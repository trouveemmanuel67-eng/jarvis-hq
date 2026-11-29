import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { createAvatar } from './avatars.js';

export function supportsWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

export function createOffice(container, hooks) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  camera.position.set(9.2, 7.4, 11.2);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.className = 'labels';
  container.appendChild(labels.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.05, -0.3);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 7.5;
  controls.maxDistance = 22;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.22;
  controls.maxAzimuthAngle = 0.95;
  controls.minAzimuthAngle = -0.55;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.update();

  const hemi = new THREE.HemisphereLight(0xfff8ef, 0xd5deea, 1.15);
  const ambient = new THREE.AmbientLight(0xffffff, 0.55);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(6, 11, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 32;
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.bias = -0.0004;
  const fill = new THREE.DirectionalLight(0xe7f0ff, 0.7);
  fill.position.set(-6, 5, -3);
  const lamp = new THREE.PointLight(0xffc98a, 0, 14, 2);
  lamp.position.set(0, 2.4, -0.4);
  scene.add(hemi, ambient, sun, fill, lamp);

  let theme = 'day';
  let reduced = !!hooks.reducedMotion;
  let room = null;
  let lastKey = '';
  let lastName = '';
  let lift = 0;
  const labelMap = new Map();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const clock = new THREE.Clock();
  let frame = 0;
  let down = null;

  function applyTheme() {
    const night = theme === 'night';
    scene.background = new THREE.Color(night ? 0x121820 : 0xe7eef6);
    scene.fog = new THREE.Fog(night ? 0x121820 : 0xe7eef6, 18, 36);
    hemi.color.set(night ? 0x243044 : 0xfff8ef);
    hemi.groundColor.set(night ? 0x10151c : 0xd5deea);
    hemi.intensity = night ? 0.35 : 1.15;
    ambient.intensity = night ? 0.18 : 0.55;
    sun.intensity = night ? 0.35 : 2.4;
    sun.color.set(night ? 0xb9c7e6 : 0xffffff);
    fill.intensity = night ? 0.15 : 0.7;
    lamp.intensity = night ? 18 : 0;
  }

  function resize() {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    labels.setSize(width, height);
  }

  function pick(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(scene.children, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node) {
        if (node.userData && node.userData.bot) return node.userData.bot;
        node = node.parent;
      }
    }
    return null;
  }

  function seatPlan(count) {
    const seats = [];
    const perRow = 4;
    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const inRow = Math.min(perRow, count - row * perRow);
      seats.push({
        x: (col - (inRow - 1) / 2) * 1.65,
        z: row === 0 ? -1.4 : 1.25,
        row,
      });
    }
    return seats;
  }

  function buildRoom(payload) {
    const night = theme === 'night';
    const root = new THREE.Group();
    const wall = std(night ? 0x3a4558 : 0xf7f8fa, { roughness: 0.92 });
    const floorMat = std(night ? 0x2a3344 : 0xe4eaf1, { roughness: 0.9 });
    const deskMat = std(night ? 0xd5dce6 : 0xfffdfb, { roughness: 0.42 });
    const chairMat = std(0x1c212b, { roughness: 0.55 });
    const glass = new THREE.MeshStandardMaterial({
      color: night ? 0xffe2b5 : 0x1b2330,
      emissive: night ? 0xffb45c : 0x000000,
      emissiveIntensity: night ? 1.05 : 0,
      roughness: 0.28,
    });

    const slab = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.22, 9.2), floorMat);
    slab.position.y = -0.11;
    slab.receiveShadow = true;
    root.add(slab);

    const back = new THREE.Mesh(new THREE.BoxGeometry(13.2, 3.25, 0.16), wall);
    back.position.set(0, 1.62, -4.35);
    back.receiveShadow = true;
    back.castShadow = true;
    root.add(back);

    const left = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.25, 9.2), wall);
    left.position.set(-6.5, 1.62, 0);
    left.castShadow = true;
    root.add(left);

    const right = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.25, 9.2), wall);
    right.position.set(6.5, 1.62, 0);
    right.receiveShadow = true;
    root.add(right);
    for (let i = 0; i < 5; i += 1) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.15, 1.05), glass);
      pane.position.set(6.6, 1.7, -3.2 + i * 1.45);
      root.add(pane);
    }

    root.add(wallTitle(payload.name, night));
    root.add(clockMesh(night));
    root.add(wallScreen());
    addRailing(root, night);
    addPlants(root);
    addPoufs(root);
    addPingPong(root);

    const seats = seatPlan(payload.bots.length);
    const rows = new Set(seats.map((seat) => seat.row));
    for (const row of rows) {
      const z = row === 0 ? -0.55 : 2.1;
      addDesk(root, deskMat, z);
    }
    labelMap.clear();
    payload.bots.forEach((bot, index) => {
      const seat = seats[index];
      addChair(root, chairMat, seat.x, seat.z);
      addMonitor(root, seat.x, seat.z);
      const figure = bot.useAvatar ? createAvatar(THREE, bot.name) : genericFigure(bot);
      if (!figure) return;
      figure.position.set(seat.x, 0.48, seat.z);
      figure.userData.bot = bot.name;
      const tag = makeTag(bot);
      tag.position.set(0, bot.useAvatar ? 1.05 : 0.85, 0);
      figure.add(tag);
      labelMap.set(bot.name, tag.element);
      root.add(figure);
    });
    return root;
  }

  function setFloor(payload, { animate = false } = {}) {
    const key = `${theme}|${payload.name}|${payload.bots.map((bot) => [bot.name, bot.shape, bot.color, bot.accessory, bot.useAvatar ? 1 : 0].join(':')).join(',')}`;
    if (room && key === lastKey) {
      payload.bots.forEach(updateTag);
      return;
    }
    const floorChanged = payload.name !== lastName;
    if (room) {
      clearLabels(room);
      scene.remove(room);
      disposeTree(room);
    }
    room = buildRoom(payload);
    room.position.y = animate && floorChanged && !reduced ? -1.15 : 0;
    lift = room.position.y === 0 ? 0 : 1;
    scene.add(room);
    lastKey = key;
    lastName = payload.name;
    payload.bots.forEach(updateTag);
  }

  function updateTag(bot) {
    const element = labelMap.get(bot.name);
    if (!element) return;
    const plate = element.querySelector('.nameplate');
    const bubble = element.querySelector('.bubble');
    if (plate) plate.textContent = bot.label;
    if (bubble) {
      bubble.className = `bubble bubble-${bot.status || 'idle'}`;
      bubble.textContent = BUBBLE[bot.status] || '';
      bubble.hidden = bot.status === 'idle';
    }
  }

  function showStep(name, text) {
    const element = labelMap.get(name);
    if (!element || !text) return;
    const toast = element.querySelector('.step-toast');
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => { toast.hidden = true; }, 4000);
  }

  function focusBot(name) {
    if (!room) return;
    let found = null;
    room.traverse((node) => {
      if (node.userData && node.userData.bot === name) found = node;
    });
    if (!found) return;
    const point = new THREE.Vector3();
    found.getWorldPosition(point);
    point.y += 0.6;
    controls.target.lerp(point, reduced ? 1 : 0.35);
  }

  function zoom(direction) {
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const next = offset.length() * (direction > 0 ? 0.86 : 1.16);
    if (next < controls.minDistance || next > controls.maxDistance) return;
    offset.setLength(next);
    camera.position.copy(controls.target).add(offset);
  }

  function render() {
    const time = clock.getElapsedTime();
    if (room && lift > 0) {
      lift *= reduced ? 0 : 0.86;
      room.position.y = -1.15 * lift;
      if (lift < 0.01) {
        lift = 0;
        room.position.y = 0;
      }
    }
    if (room) {
      room.traverse((node) => {
        if (typeof node.userData.tick === 'function') node.userData.tick(time, reduced);
      });
    }
    controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
    frame = requestAnimationFrame(render);
  }

  renderer.domElement.addEventListener('pointerdown', (event) => {
    down = { x: event.clientX, y: event.clientY };
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || down) return;
    const name = pick(event);
    hooks.onHover(name ? { name, x: event.clientX, y: event.clientY } : null);
  });
  renderer.domElement.addEventListener('pointerup', (event) => {
    if (!down) return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    down = null;
    if (moved > 8) return;
    const name = pick(event);
    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
      hooks.onTap(name ? { name, x: event.clientX, y: event.clientY } : null);
    }
  });
  renderer.domElement.addEventListener('pointerleave', () => hooks.onHover(null));

  const observer = new ResizeObserver(() => resize());
  observer.observe(container);
  applyTheme();
  resize();
  render();

  return {
    setTheme(next) {
      theme = next === 'night' ? 'night' : 'day';
      lastKey = '';
      applyTheme();
    },
    setFloor,
    showStep,
    focusBot,
    zoom,
    resize,
    setReducedMotion(value) { reduced = !!value; },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      if (room) {
        clearLabels(room);
        disposeTree(room);
      }
      renderer.dispose();
      renderer.domElement.remove();
      labels.domElement.remove();
    },
  };
}

const BUBBLE = { working: '…', done: '✓', waiting_user: '!', error: '×', idle: '' };

function makeTag(bot) {
  const element = document.createElement('div');
  element.className = 'bot-tag';
  const toast = document.createElement('p');
  toast.className = 'step-toast';
  toast.hidden = true;
  const plate = document.createElement('p');
  plate.className = 'nameplate';
  plate.textContent = bot.label;
  const bubble = document.createElement('p');
  bubble.className = `bubble bubble-${bot.status || 'idle'}`;
  bubble.textContent = BUBBLE[bot.status] || '';
  bubble.hidden = bot.status === 'idle';
  element.append(toast, plate, bubble);
  const tag = new CSS2DObject(element);
  return tag;
}

function clearLabels(root) {
  root.traverse((node) => {
    if (node.isCSS2DObject && node.element) node.element.remove();
  });
}

function disposeTree(root) {
  root.traverse((node) => {
    if (node.geometry) node.geometry.dispose();
    if (node.material) {
      const materials = [].concat(node.material);
      materials.forEach((material) => {
        if (material.map) material.map.dispose();
        material.dispose();
      });
    }
  });
}

function genericFigure(bot) {
  const group = new THREE.Group();
  const material = std(new THREE.Color(bot.color));
  const shape = shapeMesh(bot.shape || 'sphere', material);
  group.add(shape);
  addAccessory(group, bot.accessory, shape.position.y + 0.18);
  return group;
}

function shapeMesh(shape, material) {
  let item;
  if (shape === 'pill') {
    item = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.26, 4, 10), material);
    item.position.y = 0.32;
  } else if (shape === 'rounded_square') {
    item = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), material);
    item.position.y = 0.28;
  } else if (shape === 'cloud') {
    item = new THREE.Group();
    [[0, 0.28, 0, 0.18], [-0.16, 0.24, 0, 0.14], [0.16, 0.24, 0, 0.14], [0, 0.4, 0, 0.12]].forEach(([x, y, z, r]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), material);
      puff.position.set(x, y, z);
      item.add(puff);
    });
  } else if (shape === 'clover' || shape === 'flower' || shape === 'trio') {
    item = new THREE.Group();
    const count = shape === 'trio' ? 3 : shape === 'flower' ? 6 : 4;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(shape === 'flower' ? 0.1 : 0.13, 12, 10), material);
      petal.position.set(Math.cos(angle) * 0.16, 0.28 + Math.sin(angle) * 0.04, Math.sin(angle) * 0.16);
      item.add(petal);
    }
  } else if (shape === 'star4' || shape === 'star6') {
    const points = shape === 'star4' ? 4 : 6;
    const geometry = starGeometry(points, 0.28, points === 4 ? 0.1 : 0.14);
    item = new THREE.Mesh(geometry, material);
    item.position.y = 0.28;
  } else if (shape === 'drop') {
    item = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.46, 16), material);
    item.position.y = 0.3;
  } else if (shape === 'triangle') {
    item = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 3), material);
    item.position.y = 0.24;
  } else if (shape === 'pentagon' || shape === 'hexagon') {
    item = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, shape === 'pentagon' ? 5 : 6), material);
    item.position.y = 0.24;
  } else if (shape === 'cone') {
    item = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 16), material);
    item.position.y = 0.28;
  } else if (shape === 'bubble') {
    item = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), material);
    ball.position.y = 0.32;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 8), material);
    tail.position.set(-0.08, 0.08, 0.08);
    tail.rotation.z = 0.8;
    item.add(ball, tail);
  } else {
    item = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), material);
    item.position.y = 0.28;
  }
  return item;
}

function addAccessory(group, kind, y) {
  const ink = std(0x1c1915, { roughness: 0.4 });
  if (kind === 'glasses') {
    const ring = new THREE.TorusGeometry(0.07, 0.012, 6, 12);
    const left = new THREE.Mesh(ring, ink);
    left.position.set(-0.09, y, 0.2);
    const right = new THREE.Mesh(ring, ink);
    right.position.set(0.09, y, 0.2);
    group.add(left, right);
  } else if (kind === 'antenna') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), ink);
    pole.position.set(0, y + 0.22, 0);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), ink);
    tip.position.set(0, y + 0.36, 0);
    group.add(pole, tip);
  } else if (kind === 'stem') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), std(0x2f7d4a));
    pole.position.set(0, y + 0.2, 0);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), std(0x3e9a55));
    leaf.scale.set(1.4, 0.55, 0.8);
    leaf.position.set(0.06, y + 0.32, 0);
    group.add(pole, leaf);
  } else if (kind === 'bow') {
    const bow = std(0xf3a6c8);
    const left = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), bow);
    left.scale.set(1.3, 0.8, 0.6);
    left.position.set(-0.08, y + 0.16, 0);
    const right = left.clone();
    right.position.x = 0.08;
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), std(0xe5484d));
    knot.position.set(0, y + 0.16, 0.02);
    group.add(left, right, knot);
  }
}

function addDesk(root, material, z) {
  const top = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.08, 1.15), material);
  top.position.set(0, 0.74, z);
  top.castShadow = true;
  top.receiveShadow = true;
  root.add(top);
  const legMat = std(0xe7ebf0);
  [-3, 3].forEach((x) => {
    [-0.4, 0.4].forEach((dz) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), legMat);
      leg.position.set(x, 0.35, z + dz);
      leg.castShadow = true;
      root.add(leg);
    });
  });
}

function addChair(root, material, x, z) {
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), material);
  seat.position.set(x, 0.46, z);
  seat.castShadow = true;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), material);
  back.position.set(x, 0.7, z - 0.18);
  back.castShadow = true;
  root.add(seat, back);
}

function addMonitor(root, x, z) {
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.035), std(0x1b2430, { roughness: 0.3, metalness: 0.2 }));
  screen.position.set(x, 0.98, z + 0.48);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), std(0xd5dbe3));
  stand.position.set(x, 0.84, z + 0.48);
  root.add(screen, stand);
}

function addRailing(root, night) {
  const material = std(night ? 0x9aa6ba : 0x2c3340, { metalness: 0.35, roughness: 0.4 });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.05, 0.05), material);
  bar.position.set(-0.4, 0.86, 4.15);
  root.add(bar);
  for (let i = 0; i < 8; i += 1) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.86, 0.045), material);
    post.position.set(-5.6 + i * 1.6, 0.43, 4.15);
    root.add(post);
  }
}

function addPlants(root) {
  const leaf = std(0x3e9a55, { roughness: 0.7 });
  const potMat = std(0xf4f6f8);
  [[-5.4, -3.3], [4.6, 2.8], [-5.2, 2.9]].forEach(([x, z]) => {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.22, 10), potMat);
    pot.position.set(x, 0.14, z);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), leaf);
    ball.position.set(x, 0.48, z);
    ball.castShadow = true;
    root.add(pot, ball);
  });
}

function addPoufs(root) {
  const material = std(0x232833, { roughness: 0.6 });
  [[-1.8, 2.55], [-2.55, 2.15]].forEach(([x, z]) => {
    const pouf = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.32, 16), material);
    pouf.position.set(x, 0.16, z);
    pouf.castShadow = true;
    root.add(pouf);
  });
}

function addPingPong(root) {
  const felt = std(0x2f9d62, { roughness: 0.55 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.95), felt);
  top.position.set(2.3, 0.7, 2.45);
  top.castShadow = true;
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 0.9), std(0xffffff));
  line.position.set(2.3, 0.74, 2.45);
  const net = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.95), std(0xf2f4f7));
  net.position.set(2.3, 0.82, 2.45);
  const leg = std(0x1c212b);
  [[1.7, 2.15], [2.9, 2.15], [1.7, 2.75], [2.9, 2.75]].forEach(([x, z]) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.66, 0.05), leg);
    post.position.set(x, 0.33, z);
    root.add(post);
  });
  root.add(top, line, net);
}

function clockMesh(night) {
  const group = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 24), std(0xfffdfb));
  face.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 24), std(night ? 0xd5dbe3 : 0x2c3340));
  rim.position.z = 0.02;
  const hand = std(0x1c212b);
  const hour = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.02), hand);
  hour.position.set(0.02, 0.04, 0.04);
  const minute = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.2, 0.02), hand);
  minute.position.set(-0.02, 0.06, 0.045);
  minute.rotation.z = 0.7;
  group.add(face, rim, hour, minute);
  group.position.set(-3.4, 2.25, -4.22);
  return group;
}

function wallScreen() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 150;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b2430';
  ctx.fillRect(0, 0, 256, 150);
  ctx.strokeStyle = '#7dcea0';
  ctx.lineWidth = 5;
  ctx.beginPath();
  [110, 86, 96, 60, 74, 48, 66].forEach((y, i) => {
    const x = 24 + i * 34;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.95), new THREE.MeshBasicMaterial({ map: texture }));
  screen.position.set(1.4, 1.85, -4.24);
  return screen;
}

function wallTitle(text, night) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 1024, 220);
  ctx.fillStyle = night ? '#d5deea' : '#8b95a6';
  ctx.font = '600 120px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 110);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.95), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
  plane.position.set(0, 2.55, -4.24);
  return plane;
}

function starGeometry(points, outer, inner) {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false });
  geometry.center();
  return geometry;
}

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.04, ...extra });
}
