// ==== F22 DESIGN: scenery.js — мир за забором и приметы жизни ====
// Принцип: «твой участок напечатан в полную краску, улица — вторым, бледным
// прогоном». Соседи остаются призраками, но у них есть земля, тон и тень; чем
// дальше от забора, тем меньше краски — печать растворяется в бумаге.
// Всё статичное сливается в несколько мешей; движение — в вершинных шейдерах.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/jsm/utils/BufferGeometryUtils.js';

const PAPER = 0xfdefb1;
const G = {                       // соседи: бумага + бледный прогон зелени, контур бирюзой
  wall: 0xfdf1b4, wall2: 0xfdf1b4, roofs: [0xf6d878, 0xf6d878, 0xf6d878, 0xf6d878],
  glass: 0xb9d3ae, door: 0xb9d3ae, leaf: 0xc6d46a, hedge: 0xc6d46a, fence: 0xfff4bd,
  drive: 0xfdf1b4, wood: 0xb9d3ae, soil: 0xb9d3ae, white: 0xfdf1b4, water: 0xb9d3ae,
};
const C = {                       // полная краска
  red: 0xdb4527, yellow: 0xfbb613, cream: 0xfdf1b4, white: 0xfdf1b4, ink: 0x17190c,
  terra: 0xdb4527, green: 0x5b9a2f, leaf: 0x5b9a2f, dark: 0x2c7a34, wood: 0xfbb613,
  teal: 0x5aa298, pink: 0xdb4527, steel: 0x5aa298, soil: 0x2c7a34, straw: 0xfbb613,
};

let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

// ---------- набор: примитивы → один меш с вершинным цветом ----------
class Kit {
  constructor() { this.parts = []; this.fine = []; this.m = new THREE.Matrix4(); this.k = 1; }
  at(x, y, z, yaw = 0, s = 1) {
    this.m.compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(s, s, s));
    return this;
  }
  add(geo, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, leaf = 0, fine = false } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const l = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(l.premultiply(this.m));
    const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.setAttribute('aLeaf', new THREE.BufferAttribute(new Float32Array(n).fill(leaf), 1));
    (fine ? this.fine : this.parts).push(g);
    return this;
  }
  box(w, h, d, color, o) { return this.add(new THREE.BoxGeometry(w, h, d), color, o); }
  cyl(r0, r1, h, color, o, n = 10) { return this.add(new THREE.CylinderGeometry(r0, r1, h, n), color, o); }
  ball(r, color, o, n = 10) { return this.add(new THREE.SphereGeometry(r, n, Math.max(5, n - 3)), color, o); }
  flat(w, d, color, x, y, z, ry = 0) {
    return this.add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), color, { x, y, z, ry, fine: true });
  }
  disc(r, color, x, y, z, n = 20) {
    return this.add(new THREE.CircleGeometry(r, n).rotateX(-Math.PI / 2), color, { x, y, z, fine: true });
  }
  clump(rx, ry, rz, color, o = {}, detail = 4) {       // лопастная крона/куст
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, nn = g.attributes.normal;
    const s = o.seed ?? 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const q = Math.sin(6 * x + 2 * z + s) * Math.cos(5 * z - 3 * y) + 0.55 * Math.cos(8 * y + 3 * x + s) * Math.sin(6 * z - x);
      const r = 1 + 0.075 * q;
      p.setXYZ(i, x * r * rx, y * r * ry, z * r * rz); nn.setXYZ(i, x, y, z);
    }
    return this.add(g, color, { ...o, leaf: 1 });
  }
  geo(list) { if (!list.length) return null; const g = mergeGeometries(list, false); list.forEach(p => p.dispose()); return g; }
}

export function createScenery(ctx) {
  const { scene, SUN, shOff, gradTex, matOutline, shBlend, groundUniforms, surfaceGLSL, matPropShadow, picketGeo } = ctx;
  // ---------- растворение печати за пределами участка ----------
  const fadeUniforms = { uFadeRect: { value: new THREE.Vector4(0, 0, 1e4, 1e4) } };
  const fadeGLSL = /* glsl */`
    uniform vec4 uFadeRect;
    float printFade(vec2 p) {
      vec2 q = max(abs(p - uFadeRect.xy) - uFadeRect.zw, 0.0);
      return smoothstep(0.5, 12.5, length(q));
    }
    vec3 toPaper(vec3 c, vec2 p, vec3 t) {
      float f = printFade(p); if (f <= 0.0) return c;
      // краска обрывается мазком: длинные «волоски» валика, потом чистая бумага
      vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071;
      float hair = 0.75 * (texture2D(uSurfaceNoise, vec2(q.x * 0.16, q.y * 0.034)).r - 0.5) + 0.30 * t.r + 0.18 * t.b;
      return f + hair * smoothstep(0.0, 0.25, f) > 0.50 ? grain(vec3(0.992, 0.945, 0.706), t) : c;
    }`;
  const noiseU = { uSurfaceNoise: groundUniforms.uSurfaceNoise };

  const matGhost = new THREE.ShaderMaterial({
    uniforms: { ...noiseU, ...fadeUniforms, uSun: { value: SUN } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float aLeaf;
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vL;
      void main() { vC = color; vL = aLeaf; vN = normal;
        vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vL; uniform vec3 uSun;
      ${surfaceGLSL} ${fadeGLSL}
      void main() {
        vec3 n = normalize(vN); float l = dot(n, uSun), shade = l > 0.42 ? 0.0 : 1.0;
        vec2 gp = vW.xz + vW.y * vec2(0.62, -0.41); vec3 t = brush(gp), c = pow(vC, vec3(1.0 / 2.2));
        if (vL > 0.5) { shade = 0.0;
          if (dot(n, vec3(0.4406, 0.7071, 0.4406)) < 0.14 + 0.36 * t.r) discard;
          if (l + 0.42 * sin(vW.x * 2.3 + vW.y * 1.7) * cos(vW.z * 2.1 - vW.y * 1.9) + 0.55 * t.r < 0.30) c *= vec3(0.80, 0.90, 0.92); }
        c = toPaper(grain(c * mix(vec3(1.0), vec3(0.74, 0.88, 0.90), shade), t), vW.xz - vW.y * 0.4406, t);   // обрыв считаем по точке под предметом на экране
        gl_FragColor = vec4(pow(max(c, 0.0), vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const matGhostInk = new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { ...fadeUniforms },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() { vec4 wp = modelMatrix * vec4(position, 1.0); wp.xyz += normalize(mat3(modelMatrix) * normal) * 0.017;
        vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      varying vec3 vW;
      void main() { vec3 c = vec3(0.353, 0.635, 0.596);
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // земля соседей: бледная трава с полосами покоса; ритм лотов повторяет улицу
  const landU = { uLot: { value: new THREE.Vector4() }, uAcross: { value: 0 } };
  const matLand = new THREE.ShaderMaterial({
    uniforms: { ...noiseU, ...fadeUniforms, ...landU },
    vertexShader: `varying vec3 vW; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      varying vec3 vW; uniform vec4 uLot; uniform float uAcross;   // ширина лота, линия фасада, граница, —
      ${surfaceGLSL} ${fadeGLSL}
      void main() {
        vec2 p = vW.xz;
        vec3 t = brush(p), c = toPaper(grain(vec3(0.845, 0.865, 0.470), t), p, t);
        gl_FragColor = vec4(pow(max(c, 0.0), vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const matGhostPicket = matGhost.clone();   // инстансы: тот же вид, цвет константой
  Object.assign(matGhostPicket.uniforms, noiseU, fadeUniforms, { uSun: { value: SUN } });
  matGhostPicket.vertexShader = /* glsl */`
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vL;
      void main() { vC = vec3(0.98, 0.905, 0.465); vL = 0.0; vN = mat3(instanceMatrix) * normal;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;

  const matProp = ctx.print.M.prop;

  // ---------- тени ----------
  const matGhostShadow = matPropShadow.clone();
  matGhostShadow.uniforms.uTint.value = new THREE.Vector3(0.70, 0.86, 0.87);
  matGhostShadow.uniforms.uAlpha.value = 1; Object.assign(matGhostShadow.uniforms, ctx.shadowUniforms);
  const _v = new THREE.Vector3();
  // Тень дерева — одно спокойное пятно: без просветов, рваных краёв и движения.
  function crownShadow(sink, crown) {
    if (crown.position.x !== 0) return;      // боковые шары кроны уже внутри пятна
    crown.updateWorldMatrix(true, false);
    crown.getWorldPosition(_v);
    crown.geometry.computeBoundingSphere();
    const r = crown.geometry.boundingSphere.radius * 0.84, y = _v.y * 0.60;
    const cx = _v.x + shOff.x * y, cz = _v.z + shOff.y * y;
    const sl = Math.hypot(shOff.x, shOff.y), dx = shOff.x / sl, dz = shOff.y / sl, n = 72;
    const at = i => {
      const a = i / n * Math.PI * 2, q = r * (1 + 0.035 * Math.sin(a * 5 + 0.6) + 0.02 * Math.sin(a * 3 + 2));
      const u = Math.cos(a) * q * 1.22, v = Math.sin(a) * q;
      return [cx + u * dx - v * dz, cz + u * dz + v * dx, 0];
    };
    for (let i = 0; i < n; i++) sink.push([cx, cz, 0], at(i + 1), at(i));
  }

  // ---------- предметы-призраки ----------
  function ghostTree(k, sh, x, z, r, h, s = 0) {
    k.at(x, 0, z).cyl(0.13, 0.2, h, G.wood, { y: h / 2 }, 8);
    k.clump(r, r * 0.86, r, G.leaf, { y: h + r * 0.45, seed: s }, 5);
    k.clump(r * 0.66, r * 0.6, r * 0.66, G.leaf, { x: -r * 0.55, y: h + r * 0.1, z: r * 0.35, seed: s + 2 }, 4);
    k.at(0, 0, 0);
    ctx.shBox(sh, x, z, 0.3, 0.3, h);
    const H = h + r * 0.45, ox = x + shOff.x * H, oz = z + shOff.y * H, N = 40;
    const q = a => { const R = r * 1.04 * (1 + 0.055 * Math.sin(a * 5 + s) + 0.04 * Math.sin(a * 9 + s * 2)), u = Math.cos(a) * R * 1.3, v = Math.sin(a) * R; return [ox + (u + v) * Math.SQRT1_2, oz + (v - u) * Math.SQRT1_2]; };
    for (let i = 0; i < N; i++) sh.push([ox, oz, 0], [...q(i / N * 6.2832), 0.7], [...q((i + 1) / N * 6.2832), 0.7]);
  }
  function ghostHedge(k, sh, x0, z0, x1, z1, h = 0.95, w = 0.42) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 0.85));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      k.at(0, 0, 0).clump(w * 1.25 + rnd() * 0.08, h * (0.52 + rnd() * 0.08), w * 1.25 + rnd() * 0.08, G.hedge,
        { x: x0 + (x1 - x0) * t, y: h * 0.45, z: z0 + (z1 - z0) * t, seed: i * 1.7 }, 4);
    }
    ctx.shBox(sh, (x0 + x1) / 2, (z0 + z1) / 2, Math.max(0.8, Math.abs(x1 - x0)), Math.max(0.8, Math.abs(z1 - z0)), h);
  }
  function ghostHouse(k, sh, nb, i) {
    const yaw = nb.yaw || 0, roofC = G.roofs[(i * 3 + (nb.type || '').length) % 4];
    const parts = ctx.neighborParts(nb);
    for (const p of parts) {
      const rh = p.name === 'гараж' ? 0.9 : Math.max(1.3, Math.min(2.4, Math.min(nb.w, nb.d) * 0.32));
      k.at(nb.x, 0, nb.z, yaw);
      k.box(p.w, p.h, p.d, p.name === 'гараж' ? G.wall2 : G.wall, { x: p.lx, y: p.h / 2, z: p.lz });
      const rg = p.roof === 'hip' ? ctx.hipRoofGeo(p.w, p.d, rh) : p.roof === 'side-gable' ? ctx.sideGableRoofGeo(p.w, p.d, rh) : ctx.frontGableRoofGeo(p.w, p.d, rh);
      k.add(rg, roofC, { x: p.lx, y: p.h, z: p.lz });
      const c = Math.cos(yaw), s = Math.sin(yaw);
      ctx.shBox(sh, nb.x + p.lx * c + p.lz * s, nb.z - p.lx * s + p.lz * c, p.w + 0.3, p.d + 0.3, p.h + rh * 0.55, yaw);
      if (p.name === 'гараж') {
        k.box(p.w * 0.72, 2.0, 0.08, G.wall2, { x: p.lx, y: 1.0, z: p.lz + p.d / 2 + 0.04 });
        const zf = p.lz + p.d / 2, L = 14 - nb.z - zf;
        if (nb.side !== 'across' && L > 1) k.flat(p.w * 0.6, L, G.drive, p.lx, -0.035, zf + L / 2);
      }
    }
    const nWin = Math.max(2, Math.min(4, Math.round(nb.w / 3))), pf = nb.d / 2;
    const doorX = nb.garage === 'front' ? nb.w * 0.22 : 0;
    const ga = parts.filter(p => p.name === 'гараж');
    const win = (x, y, z, ry) => {
      k.box(1.16, 1.34, 0.05, G.white, { x: x + Math.sin(ry) * 0.02, y, z: z + Math.cos(ry) * 0.02, ry });
      k.box(0.94, 1.12, 0.05, G.glass, { x: x + Math.sin(ry) * 0.045, y, z: z + Math.cos(ry) * 0.045, ry, fine: true });
      k.box(0.94, 0.05, 0.05, G.white, { x: x + Math.sin(ry) * 0.06, y: y + 0.1, z: z + Math.cos(ry) * 0.06, ry, fine: true });
    };
    for (let f = 0; f < (nb.floors || 1); f++) {
      const wy = 2.8 * f + 1.55;
      for (let j = 0; j < nWin; j++) {
        const wx = -nb.w / 2 + (j + 0.5) * nb.w / nWin;
        if (f === 0 && (Math.abs(wx - doorX) < 0.9 || ga.some(a => Math.abs(wx - a.lx) < a.w / 2 + 0.3))) continue;
        win(wx, wy, pf, 0);
      }
      if (!ga.some(a => a.lx > 0 && nb.garage === 'side')) for (const wz of [-nb.d * 0.25, nb.d * 0.22]) win(nb.w / 2, wy, wz, Math.PI / 2);
    }
    k.box(1.0, 2.1, 0.08, G.door, { x: doorX, y: 1.05, z: pf + 0.04 });
    k.box(1.5, 0.16, 0.9, G.drive, { x: doorX, y: 0.08, z: pf + 0.45 });
    if (nb.side !== 'across') k.flat(1.1, 13 - nb.z - pf - 4, G.drive, doorX, -0.034, pf + (13 - nb.z - pf - 4) / 2 + 0.6);
    k.at(0, 0, 0);
  }

  function emit(g, k, mat, ink) {
    const a = k.geo(k.parts), b = k.geo(k.fine);
    if (a) { const m = new THREE.Mesh(a, mat); if (ink) m.add(new THREE.Mesh(a, ink)); g.add(m); }
    if (b) g.add(new THREE.Mesh(b, mat));
  }
  function shadowMesh(g, verts, mat, ro) {
    if (!verts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts.flatMap(([x, z]) => [x, 0.043, z]), 3));
    geo.setAttribute('aRag', ctx.ragAttr(verts));
    const m = new THREE.Mesh(geo, mat); m.renderOrder = ro; m.frustumCulled = false; g.add(m);
  }

  let _path = null; const matPath = () => (_path ||= ctx.flatMat(0xa9834f, 0, 2));

  // ---------- улица ----------
  function buildStreet(g, P, k, gh, gsh, sink) {
    const L = P.lines, hw = P.w / 2, zf = L.house_front, zp = L.property, zb = -P.d / 2;
    fadeUniforms.uFadeRect.value.set(0, (L.curb + zb) / 2, hw, (L.curb - zb) / 2);
    landU.uLot.value.set(P.w, zf, 0, 0);
    // земля соседей по обе стороны и позади: от линии участка в глубину
    const land = (x0, x1, z0, z1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), matLand); m.position.set((x0 + x1) / 2, -0.05, (z0 + z1) / 2); g.add(m); };
    land(-hw - 60, -hw, zb - 40, zp); land(hw, hw + 60, zb - 40, zp); land(-hw, hw, zb - 40, zb);
    const zAcross = L.curb + P.street.width + (L.curb - L.property);
    land(-hw - 60, hw + 60, zAcross, zAcross + 40);
    // дома
    P.neighbors.forEach((nb, i) => {
      if (nb.side === 'across' || Math.abs(nb.x) - nb.w / 2 > hw + 14) return;      // камера туда не достаёт
      ghostHouse(gh, gsh, nb, i);
      if (nb.tree) ghostTree(gh, gsh, nb.tree.x, nb.tree.z, 1.9, 2.2, i);
    });
    // штакетник соседей вдоль тротуара и задние границы — одним InstancedMesh
    const run = [];
    const pickets = (x0, z0, x1, z1) => { const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / 0.285), ry = Math.atan2(-(z1 - z0), x1 - x0); for (let i = 0; i < n; i++) run.push([x0 + (x1 - x0) * (i + 0.5) / n, z0 + (z1 - z0) * (i + 0.5) / n, ry]);
      for (const [t0, t1] of [[0.0, 0.84]]) { const q = [[x0, z0, t0], [x1, z1, t0], [x1, z1, t1], [x0, z0, t1]].map(([x, z, t]) => [x + shOff.x * t, z + shOff.y * t]); gsh.push(q[0], q[1], q[2], q[0], q[2], q[3]); } };
    const near = P.neighbors.filter(n => n.side !== 'across').sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).slice(0, 2);
    const left = near.find(n => n.x < 0), right = near.find(n => n.x > 0);
    const gate = nb => (nb.garage === 'front' ? nb.w * 0.22 : 0) + nb.x;
    if (left) { const c = gate(left); pickets(-hw - P.w + 1, zp, c - 0.7, zp); pickets(c + 0.7, zp, -hw - 0.35, zp); }
    // справа — низкая живая изгородь: другой сосед, другой характер
    if (right) { const c = gate(right); ghostHedge(gh, gsh, hw + 0.7, zp - 0.35, c - 0.9, zp - 0.35, 0.8, 0.36); ghostHedge(gh, gsh, c + 0.9, zp - 0.35, hw + P.w - 1, zp - 0.35, 0.8, 0.36); }
    const im = new THREE.InstancedMesh(picketGeo, matGhostPicket, run.length), o = new THREE.Object3D();
    run.forEach(([x, z, ry], i) => { o.position.set(x, -0.03, z); o.rotation.y = ry; o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.frustumCulled = false; g.add(im);
    // задний план за глухим забором: сплошная бледная зелень, чтобы дом не висел в пустоте
    for (let x = -hw + 1; x < hw; x += 5.2) ghostTree(gh, gsh, x + rnd() * 1.5, zb - 2.8 - rnd() * 1.5, 1.5 + rnd() * 0.5, 1.9, x);
    // мульча вместо холодной бетонной щели между газоном и забором
    const lx = Math.min(...P.lawns.map(l => l.x - l.w / 2));
    const lz1 = Math.max(...P.lawns.map(l => l.z + l.d / 2));
    // задний проход вдоль забора: не бетонный двор, а садик с плитами
    const sx = P.house.x - P.house.w / 2;
    ctx.propFlat(g, sx + hw, zf - zb - 0.1, (sx - hw) / 2, (zf + zb) / 2, ctx.matGarden, 0.0075);
    for (let z = zf - 0.7, i = 0; z > zb + 0.6; z -= 0.95, i++) k.flat(0.72, 0.6, 0xfdf1b4, (sx - hw) / 2 + 0.12 * Math.sin(i * 2.1), 0.014, z, 0.12 * Math.sin(i * 1.3));
    void lz1;
  }

  // ---------- участки: у каждого своё настроение ----------
  function yardSmall(g, P, k, gh, gsh, sink) {
    // Small — тишина: газон, дом, дерево. Ничего мелкого и ничего, что движется само.
    // Сад за закрытым заборчиком — просто ровная зелень.
    void k; void sink;
    ctx.propFlat(g, 3.45, 11.7, 5.72, -6.5, ctx.matGarden, 0.007);
    ghostTree(gh, gsh, -11.4, 1.6, 1.8, 2.2, 5);
  }
  // за домом зелень, а не бетон: тень дома ложится на траву и не сливается со стеной
  function backGarden(g, P) {
    const A = P.garages[0], H = P.house, z0 = -P.d / 2, za = A.z - A.d / 2 + 0.1, xr = A.x + A.w / 2 - 0.1, hw = P.w / 2;
    const lay = (x0, x1, a, b) => { if (x1 - x0 > 0.05 && b - a > 0.05) ctx.propFlat(g, x1 - x0, b - a, (x0 + x1) / 2, (a + b) / 2, ctx.matGarden, 0.0072); };
    lay(H.x - H.w / 2, hw, z0, za); lay(xr, hw, za, A.z + A.d / 2);      // пол гаража остаётся полом
  }
  function yardMedium(g, P, k, gh, gsh, sink) {
    void k; void sink; backGarden(g, P);
    ghostTree(gh, gsh, -14.1, 2.2, 2.0, 2.3, 3);
    ghostHedge(gh, gsh, 11.0, -0.5, 14.5, -0.5, 0.9);
  }
  function yardBig(g, P, k, gh, gsh, sink) {
    void k; void sink; backGarden(g, P);
    ghostTree(gh, gsh, -20.0, 3.2, 2.1, 2.3, 3); ghostTree(gh, gsh, -21.5, 8.4, 1.6, 2.0, 7);
  }

  // ---------- стадион: пустая чаша, только поле, щиты и трибуны ----------
  const flags = [];
  function buildArena(g, P, k, sink) {
    void k;
    fadeUniforms.uFadeRect.value.set(0, 0, 1e4, 1e4);
    const pw = P.pitch.w / 2, pd = P.pitch.d / 2;
    // угловые флаги: сами не шевелятся, отклоняются только от косилки
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const f = new THREE.Group(); f.position.set(sx * pw, 0, sz * pd);
      const q = new Kit(); q.cyl(0.022, 0.026, 1.5, C.cream, { y: 0.75 }, 7).box(0.44, 0.32, 0.02, C.red, { x: 0.23, y: 1.32 });
      emit(f, q, matProp, matOutline);
      f.rotation.y = Math.PI / 4; g.add(f); flags.push(f);
      ctx.shBox(sink, f.position.x, f.position.z, 0.05, 0.05, 1.5);
    }
  }

  // ---------- сборка ----------
  function begin() { flags.length = 0; seed = 4211; }
  function build(g, P, sink) {
    const k = new Kit(), gh = new Kit(), gsh = [];
    if (P.kind === 'suburb') {
      buildStreet(g, P, k, gh, gsh, sink);
      ({ small: yardSmall, medium: yardMedium, big: yardBig })[P.key](g, P, k, gh, gsh, sink);
    } else if (P.kind === 'stadium') { P._boards = ctx.stadiumBoardPanels(P); buildArena(g, P, k, sink); }
    emit(g, gh, matGhost, matGhostInk); emit(g, k, matProp, matOutline);
    shadowMesh(g, gsh, matGhostShadow, 5);
  }

  function update(dt, target, mower, crowns, still) {
    void dt; void target; void crowns; void still;
    for (const f of flags) {                                           // гибкая стойка
      const dx = f.position.x - mower.x, dz = f.position.z - mower.z, d = Math.hypot(dx, dz);
      const b = d < 1.5 ? 1.25 * (1 - THREE.MathUtils.smoothstep(d, 0.45, 1.5)) : 0, n = d || 1;
      const ax = new THREE.Vector3(dz / n, 0, -dx / n);
      f.quaternion.setFromAxisAngle(ax, b).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4));
    }
  }
  return { begin, build, update, crownShadow, fadeUniforms, fadeGLSL };
}
// ==== /F22 DESIGN ====
