// Avatars low-poly des bots connus. Le mode démo ne les utilise pas.

export const AVATAR_NAMES = new Set([
  'BOBY', 'Prometheus', 'POLA', 'Riri', 'Aria', 'APEX', 'JARVIS', 'Famille',
]);

export function createAvatar(THREE, name) {
  const build = BUILDERS[name];
  if (!build) return null;
  const group = build(THREE);
  group.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = true;
  });
  return group;
}

const BUILDERS = {
  BOBY: (THREE) => sittingPerson(THREE, {
    skin: 0xf2c9a8,
    hair: 0x6b442c,
    outfit: 0x1b2d4f,
    hairStyle: 'swept',
    goldCollar: true,
  }),
  POLA: (THREE) => sittingPerson(THREE, {
    skin: 0xf3cbb0,
    hair: 0x4a3428,
    outfit: 0xf7f1e8,
    hairStyle: 'long',
    glasses: true,
  }),
  Aria: (THREE) => sittingPerson(THREE, {
    skin: 0xf0c7a8,
    hair: 0x1a1a1a,
    outfit: 0x1d3557,
    shirt: 0xf7f7f5,
    hairStyle: 'undercut',
    glasses: true,
    tie: true,
  }),
  JARVIS: (THREE) => sittingPerson(THREE, {
    skin: 0xe8b892,
    hair: 0x4a3428,
    outfit: 0x16181d,
    hairStyle: 'short',
    beard: true,
    blueLight: true,
  }),
  Prometheus: buildPrometheus,
  APEX: buildApex,
  Riri: buildRiri,
  Famille: buildFamille,
};

function sittingPerson(THREE, options) {
  const group = new THREE.Group();
  const skin = std(THREE, options.skin);
  const cloth = std(THREE, options.outfit);
  const hair = std(THREE, options.hair);
  mesh(THREE, group, new THREE.BoxGeometry(0.32, 0.14, 0.26), cloth, 0, 0.1, 0);
  if (options.shirt) {
    mesh(THREE, group, new THREE.BoxGeometry(0.36, 0.32, 0.16), std(THREE, options.shirt), 0, 0.32, -0.02);
    mesh(THREE, group, new THREE.BoxGeometry(0.3, 0.26, 0.12), cloth, 0, 0.33, 0.05);
  } else {
    mesh(THREE, group, new THREE.BoxGeometry(0.34, 0.3, 0.2), cloth, 0, 0.32, 0);
  }
  mesh(THREE, group, new THREE.CylinderGeometry(0.05, 0.06, 0.07, 8), skin, 0, 0.49, 0);
  mesh(THREE, group, new THREE.SphereGeometry(0.15, 18, 14), skin, 0, 0.66, 0);
  face(THREE, group);
  if (options.beard) {
    mesh(THREE, group, new THREE.SphereGeometry(0.055, 10, 8), hair, 0, 0.56, 0.1);
  }
  if (options.hairStyle === 'short' || options.hairStyle === 'swept') {
    mesh(THREE, group, new THREE.SphereGeometry(0.152, 16, 12), hair, 0, 0.73, -0.03);
    mesh(THREE, group, new THREE.SphereGeometry(0.07, 10, 8), hair, 0, 0.8, options.hairStyle === 'swept' ? 0.06 : 0.01);
  }
  if (options.hairStyle === 'long') {
    mesh(THREE, group, new THREE.SphereGeometry(0.155, 16, 12), hair, 0, 0.7, -0.04);
    mesh(THREE, group, new THREE.CapsuleGeometry(0.045, 0.32, 3, 8), hair, -0.13, 0.46, 0.02);
    mesh(THREE, group, new THREE.CapsuleGeometry(0.045, 0.34, 3, 8), hair, 0.13, 0.44, 0);
    mesh(THREE, group, new THREE.CapsuleGeometry(0.05, 0.2, 3, 8), hair, 0, 0.5, -0.12);
  }
  if (options.hairStyle === 'undercut') {
    mesh(THREE, group, new THREE.SphereGeometry(0.12, 14, 10), hair, -0.05, 0.74, -0.02);
    mesh(THREE, group, new THREE.BoxGeometry(0.05, 0.035, 0.07), std(THREE, 0xe6c88a, { metalness: 0.4, roughness: 0.35 }), -0.12, 0.72, 0.06);
  }
  if (options.glasses) addGlasses(THREE, group);
  if (options.tie) addTie(THREE, group);
  if (options.goldCollar) {
    const collar = mesh(THREE, group, new THREE.TorusGeometry(0.075, 0.012, 6, 18), std(THREE, 0xe6c88a, { metalness: 0.65, roughness: 0.28 }), 0, 0.5, 0);
    collar.rotation.x = Math.PI / 2;
  }
  if (options.blueLight) {
    mesh(THREE, group, new THREE.BoxGeometry(0.045, 0.028, 0.02), new THREE.MeshStandardMaterial({
      color: 0x9ad7ff,
      emissive: 0x3aa0ff,
      emissiveIntensity: 1.7,
      roughness: 0.3,
    }), 0.08, 0.38, 0.11);
  }
  return group;
}

function buildPrometheus(THREE) {
  const group = new THREE.Group();
  const bronze = std(THREE, 0xc4844a, { metalness: 0.62, roughness: 0.32 });
  mesh(THREE, group, new THREE.BoxGeometry(0.32, 0.16, 0.24), bronze, 0, 0.1, 0);
  mesh(THREE, group, new THREE.BoxGeometry(0.34, 0.36, 0.2), bronze, 0, 0.36, 0);
  mesh(THREE, group, new THREE.SphereGeometry(0.14, 16, 12), bronze, 0, 0.68, 0);
  const arm = mesh(THREE, group, new THREE.CapsuleGeometry(0.04, 0.26, 3, 8), bronze, 0.2, 0.58, 0.04);
  arm.rotation.z = -1;
  mesh(THREE, group, new THREE.CylinderGeometry(0.028, 0.034, 0.22, 8), std(THREE, 0x5c3b22), 0.34, 0.78, 0.06);
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffb15a,
    emissive: 0xff6a1a,
    emissiveIntensity: 1.5,
    roughness: 0.45,
  });
  const flame = mesh(THREE, group, new THREE.SphereGeometry(0.07, 10, 8), flameMat, 0.34, 0.96, 0.06);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xfff1c4,
    emissive: 0xffe28a,
    emissiveIntensity: 2,
    roughness: 0.3,
  });
  const core = mesh(THREE, group, new THREE.SphereGeometry(0.035, 8, 6), coreMat, 0.34, 0.98, 0.08);
  group.userData.tick = (time, reduced) => {
    const scale = reduced ? 1 : 0.9 + Math.sin(time * 7) * 0.16;
    flame.scale.setScalar(scale);
    core.scale.setScalar(reduced ? 1 : 0.85 + Math.sin(time * 9 + 1) * 0.2);
  };
  return group;
}

function buildApex(THREE) {
  const group = new THREE.Group();
  const gold = std(THREE, 0xf2d48a, { metalness: 0.75, roughness: 0.22, emissive: 0x6a4e16, emissiveIntensity: 0.2 });
  const pyramid = mesh(THREE, group, new THREE.ConeGeometry(0.3, 0.5, 4), gold, 0, 0.3, 0);
  pyramid.rotation.y = Math.PI / 4;
  const plane = textPlane(THREE, 'A', '#2a2116', 0.22, 0.22);
  plane.position.set(0, 0.28, 0.2);
  group.add(plane);
  return group;
}

function buildRiri(THREE) {
  const group = new THREE.Group();
  const cover = std(THREE, 0xd7b3ea);
  const page = std(THREE, 0xf7f0fc);
  const left = mesh(THREE, group, new THREE.BoxGeometry(0.28, 0.025, 0.34), page, -0.14, 0.09, 0);
  left.rotation.z = 0.12;
  const right = mesh(THREE, group, new THREE.BoxGeometry(0.28, 0.025, 0.34), page, 0.14, 0.09, 0);
  right.rotation.z = -0.12;
  mesh(THREE, group, new THREE.BoxGeometry(0.3, 0.02, 0.36), cover, -0.15, 0.05, 0);
  mesh(THREE, group, new THREE.BoxGeometry(0.3, 0.02, 0.36), cover, 0.15, 0.05, 0);
  mesh(THREE, group, starGeometry(THREE, 5, 0.16, 0.07), std(THREE, 0xffd56a, { emissive: 0xffb703, emissiveIntensity: 0.35 }), 0, 0.36, 0);
  mesh(THREE, group, starGeometry(THREE, 5, 0.08, 0.035), std(THREE, 0xf3a6c8, { emissive: 0xe56aa0, emissiveIntensity: 0.25 }), 0.01, 0.38, 0.04);
  return group;
}

function buildFamille(THREE) {
  const group = new THREE.Group();
  const parent = sittingPerson(THREE, { skin: 0xf0c7a4, hair: 0x5a3828, outfit: 0x2f7d55, hairStyle: 'short' });
  parent.scale.setScalar(0.78);
  parent.position.x = -0.26;
  const parentB = sittingPerson(THREE, { skin: 0xe7b896, hair: 0x4a2c28, outfit: 0x3f9a62, hairStyle: 'long' });
  parentB.scale.setScalar(0.74);
  parentB.position.x = 0.02;
  const teen = sittingPerson(THREE, { skin: 0xf6d3b0, hair: 0xf0d48a, outfit: 0x8fd0a8, hairStyle: 'short' });
  teen.scale.setScalar(0.6);
  teen.position.x = 0.28;
  group.add(parent, parentB, teen);
  return group;
}

function face(THREE, group) {
  const eye = std(THREE, 0x2a241c, { roughness: 0.4 });
  mesh(THREE, group, new THREE.SphereGeometry(0.018, 8, 8), eye, -0.05, 0.67, 0.13);
  mesh(THREE, group, new THREE.SphereGeometry(0.018, 8, 8), eye, 0.05, 0.67, 0.13);
  const smile = mesh(THREE, group, new THREE.TorusGeometry(0.028, 0.006, 6, 8, Math.PI), std(THREE, 0xc47a6a), 0, 0.6, 0.135);
  smile.rotation.z = Math.PI;
  smile.rotation.x = 0.2;
}

function addGlasses(THREE, group) {
  const frame = std(THREE, 0x1a1a1a, { roughness: 0.35 });
  const ring = new THREE.TorusGeometry(0.042, 0.007, 6, 14);
  mesh(THREE, group, ring, frame, -0.055, 0.67, 0.14);
  mesh(THREE, group, ring, frame, 0.055, 0.67, 0.14);
  mesh(THREE, group, new THREE.BoxGeometry(0.03, 0.01, 0.01), frame, 0, 0.67, 0.145);
}

function addTie(THREE, group) {
  const purple = std(THREE, 0x6d4aff);
  const gold = std(THREE, 0xe6c88a, { metalness: 0.4, roughness: 0.35 });
  mesh(THREE, group, new THREE.BoxGeometry(0.055, 0.045, 0.02), purple, 0, 0.44, 0.12);
  mesh(THREE, group, new THREE.BoxGeometry(0.048, 0.04, 0.024), gold, 0, 0.39, 0.125);
  mesh(THREE, group, new THREE.BoxGeometry(0.04, 0.09, 0.02), purple, 0, 0.31, 0.12);
}

function textPlane(THREE, text, color, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  ctx.font = '700 92px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 72);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
}

function starGeometry(THREE, points, outer, inner) {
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
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });
  geometry.center();
  return geometry;
}

function std(THREE, color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.58,
    metalness: 0.05,
    ...extra,
  });
}

function mesh(THREE, group, geometry, material, x, y, z) {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(x, y, z);
  group.add(item);
  return item;
}
