import * as THREE from 'three';

const MAX_CLIPPINGS = 24;
const EMIT_PER_METER = 12;
const GRAVITY = 5.2;

export function createCuttings(scene) {
  const positions = new Float32Array(MAX_CLIPPINGS * 9);
  const colors = new Float32Array(MAX_CLIPPINGS * 9);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    opacity: 0.92,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  const particles = [];
  let emission = 0;
  let randomState = 0x6d2b79f5;
  function random() {
    randomState += 0x6d2b79f5;
    let t = randomState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function spawn(x, z, heading, distance, groundY) {
    const forwardX = Math.sin(heading), forwardZ = Math.cos(heading);
    const travelSign = Math.sign(distance) || 1;
    const travelX = forwardX * travelSign, travelZ = forwardZ * travelSign;
    const sideX = forwardZ, sideZ = -forwardX;
    const side = (random() < 0.5 ? -1 : 1) * (0.48 + random() * 0.52);
    const back = 0.2 + random() * 0.55;
    const spreadAlong = random() * Math.abs(distance);
    const initialSide = Math.sign(side) * (0.19 + random() * 0.06);
    const palette = random();
    const green = palette < 0.55 ? [0.12, 0.24, 0.018] : palette < 0.9 ? [0.24, 0.38, 0.025] : [0.65, 0.75, 0.11];
    const particle = {
      x: x - travelX * spreadAlong + sideX * initialSide,
      y: groundY + 0.018,
      groundY,
      z: z - travelZ * spreadAlong + sideZ * initialSide,
      vx: sideX * side - travelX * back,
      vy: 0.85 + random() * 0.75,
      vz: sideZ * side - travelZ * back,
      age: 0,
      life: 0.38 + random() * 0.28,
      length: 0.065 + random() * 0.045,
      width: 0.018 + random() * 0.01,
      green,
    };
    if (particles.length === MAX_CLIPPINGS) particles.shift();
    particles.push(particle);
  }

  function writeGeometry() {
    let vertex = 0;
    for (const p of particles) {
      const t = p.age;
      const cx = p.x + p.vx * t;
      const cy = Math.max(p.groundY, p.y + p.vy * t - 0.5 * GRAVITY * t * t);
      const cz = p.z + p.vz * t;
      const speed = Math.hypot(p.vx, p.vz) || 1;
      const sideX = -p.vz / speed, sideZ = p.vx / speed;
      const scale = 1 - 0.55 * Math.min(1, t / p.life);
      const width = p.width * scale, length = p.length * scale;
      const tipX = cx + p.vx / speed * length;
      const tipY = cy + length * 0.22;
      const tipZ = cz + p.vz / speed * length;
      const base = [
        cx - sideX * width, cy, cz - sideZ * width,
        cx + sideX * width, cy, cz + sideZ * width,
        tipX, tipY, tipZ,
      ];
      positions.set(base, vertex * 3);
      for (let i = 0; i < 3; i++) {
        const shade = i === 1 ? 0.82 : i === 2 ? 1.12 : 1;
        colors[(vertex + i) * 3] = p.green[0] * shade;
        colors[(vertex + i) * 3 + 1] = p.green[1] * shade;
        colors[(vertex + i) * 3 + 2] = p.green[2] * shade;
      }
      vertex += 3;
    }
    geometry.setDrawRange(0, vertex);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    mesh.visible = particles.length > 0;
  }

  function step(dt, x, z, heading, signedDistance, fresh, groundY = 0) {
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
    for (let i = particles.length - 1; i >= 0; i--) {
      particles[i].age += safeDt;
      if (particles[i].age >= particles[i].life) particles.splice(i, 1);
    }

    const distance = Number.isFinite(signedDistance) ? signedDistance : 0;
    if (fresh && Math.abs(distance) > 0) {
      emission += Math.abs(distance) * fresh * EMIT_PER_METER;
      const count = Math.floor(emission);
      emission -= count;
      for (let i = 0; i < count; i++) spawn(x, z, heading, distance, groundY);
    }
    if (particles.length || mesh.visible) writeGeometry();
  }

  function clear() {
    particles.length = 0;
    emission = 0;
    geometry.setDrawRange(0, 0);
    mesh.visible = false;
  }

  return {
    step,
    clear,
    get count() { return particles.length; },
  };
}
