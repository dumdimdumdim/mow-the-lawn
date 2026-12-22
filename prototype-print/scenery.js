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
  const uTime = { value: 0 };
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
  // листва: тень кроны собрана из пятен с просветами и чуть дышит
  const matLeafShadow = matPropShadow.clone();
  matLeafShadow.uniforms = { uTint: matPropShadow.uniforms.uTint, uAlpha: matPropShadow.uniforms.uAlpha, uTime, ...ctx.shadowUniforms };
  matLeafShadow.vertexShader = /* glsl */`
    attribute vec3 aSway; uniform float uTime; varying float vRag; varying vec2 vP;
    void main() { vec3 p = position; vRag = aSway.z < 0.0 ? 0.0 : 0.62; vP = p.xz;
      float a = uTime * 0.55 + aSway.x;
      float am = abs(aSway.z); p.x += am * (0.055 * sin(a) + 0.022 * sin(a * 2.7 + aSway.y));
      p.z += am * (0.040 * cos(a * 0.83 + aSway.y));
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); }`;
  let leafPos = [], leafSway = [];
  let flecks = [];
  function dapple(cx, cz, rx, rz, h, n, tree, main) {
    // rx — вдоль тени, rz — поперёк; решётка Фогеля: плотно внутри, рвано к краю.
    // просветы общие для всех шаров одной кроны, иначе соседний шар их закроет
    const sl = Math.hypot(shOff.x, shOff.y), dx = shOff.x / sl, dz = shOff.y / sl;
    if (main) {
      flecks = [];
      for (let i = 0; i < 15; i++) {
        const t = 0.25 + 0.72 * Math.sqrt((i + 0.5) / 15), a = i * 2.39996 + tree * 1.3;
        const u = Math.cos(a) * t * rx, v = Math.sin(a) * t * rz;
        flecks.push([cx + u * dx - v * dz, cz + u * dz + v * dx, 0.10 + 0.16 * rnd() + 0.08 * t]);
      }
    }
    for (let i = 0; i < n; i++) {
      const t = Math.sqrt((i + 0.5) / n), a = i * 2.39996 + tree;
      const u = Math.cos(a) * t * rx, v = Math.sin(a) * t * rz;
      const r = (1.75 - 0.75 * t) * Math.sqrt(rx * rz / n) * (0.75 + rnd() * 0.5);
      const x = cx + u * dx - v * dz, z = cz + u * dz + v * dx, ph = rnd() * 6.28;
      const cut = flecks.some(([fx, fz, fr]) => Math.hypot(x - fx, z - fz) < fr + r * 0.8);
      const k = 13, e = 0.72 + rnd() * 0.28, rot = rnd() * 3, q = r * (cut ? 0.45 : 1);
      if (cut && rnd() < 0.6) continue;
      const pt = A => [x + Math.cos(A) * q * (1 + 0.10 * Math.sin(A * 3 + ph) + 0.09 * Math.sin(A * 7 + ph * 2)), 0.045, z + Math.sin(A) * q * e * (1 + 0.13 * Math.sin(A * 3 + ph))];
      for (let j = 0; j < k; j++) {
        leafPos.push(x, 0.045, z, ...pt(rot + j / k * 6.2832), ...pt(rot + (j + 1) / k * 6.2832));
        for (let m = 0; m < 3; m++) leafSway.push(tree + ph * 0.25, ph, (m ? 1 : -1) * h / 3);
      }
    }
  }
  const _v = new THREE.Vector3();
  function crownShadow(crown) {            // вместо сплошной оболочки кроны
    crown.updateWorldMatrix(true, false);
    crown.getWorldPosition(_v);
    crown.geometry.computeBoundingSphere();
    // короче и меньше честной проекции: дерево даёт тень у забора, газон остаётся на солнце
    const r = crown.geometry.boundingSphere.radius * 0.74, y = _v.y * 0.60;
    dapple(_v.x + shOff.x * y, _v.z + shOff.y * y, r * 1.3, r, y, Math.round(120 * r), Math.round(_v.x) * 0.7, crown.position.x === 0);
  }

  // ---------- ткань: бельё и флажки ----------
  const matCloth = new THREE.ShaderMaterial({
    uniforms: { uTime, uSun: { value: SUN } }, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec3 color; attribute vec4 aCloth; uniform float uTime; varying vec3 vC; varying vec2 vUv; varying float vS; varying vec2 vSz;
      void main() { vC = color; vUv = uv; vSz = aCloth.zw;
        float k = 1.0 - uv.y;                                   // верх закреплён
        float s = sin(uTime * 1.1 + aCloth.x + uv.x * 2.4) + 0.4 * sin(uTime * 2.3 + aCloth.x * 1.7 + uv.x * 5.0);
        vec3 p = position + normal * (0.05 + 0.10 * s) * k * aCloth.y;
        vS = s * k;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying vec2 vUv; varying float vS; varying vec2 vSz;
      void main() { vec2 d = min(vUv, 1.0 - vUv) * vSz;
        vec3 c = pow(vC, vec3(1.0 / 2.2)) * (vS > 0.25 ? 1.0 : 0.90);
        if (vSz.x > 0.0) c = mix(vec3(0.10, 0.11, 0.05), c, smoothstep(0.010, 0.024, min(d.x, d.y)));
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  let cloth = [];
  function addCloth(geo, color, phase, amp, w, h, m) {
    const n = geo.attributes.position.count, c = new THREE.Color(color), a = [], b = [];
    for (let i = 0; i < n; i++) { a.push(c.r, c.g, c.b); b.push(phase, amp, w, h); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(a, 3));
    geo.setAttribute('aCloth', new THREE.Float32BufferAttribute(b, 4));
    geo.applyMatrix4(m); cloth.push(geo);
  }
  const mat4 = (x, y, z, ry = 0, rx = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z);

  // ---------- дождеватель соседа: три вращающихся уса из капель ----------
  const matWater = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime },
    vertexShader: /* glsl */`
      attribute vec4 aDrop; uniform float uTime; varying float vA;
      void main() {
        float t = fract(aDrop.y + uTime * 0.55), a = aDrop.x * 2.0944 + uTime * 0.7 - t * 0.55;
        a += aDrop.z * 0.16 * (0.3 + t); float r = 0.15 + (2.7 + 0.5 * aDrop.w) * t, y = 0.28 + 4.4 * t * (1.0 - t);
        float s = (0.016 + 0.026 * t) * (1.0 + 0.5 * aDrop.w); vA = (1.0 - smoothstep(0.75, 1.0, t)) * 0.85;
        vec4 c = viewMatrix * modelMatrix * vec4(cos(a) * r, y * 0.42, sin(a) * r, 1.0);
        c.xy += position.xy * s; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying float vA; void main() { gl_FragColor = vec4(1.0, 0.995, 0.93, vA); }`,
  });
  function sprinkler(g, x, z) {
    const P = [], D = [], N = 34;
    for (let a = 0; a < 3; a++) for (let i = 0; i < N; i++) {
      const j = rnd() * 2 - 1, w = rnd() * 2 - 1;
      for (const [u, v] of [[-1, 0], [0, -1], [1, 0], [-1, 0], [1, 0], [0, 1]]) { P.push(u, v, 0); D.push(a, i / N, j, w); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('aDrop', new THREE.Float32BufferAttribute(D, 4));
    const m = new THREE.Mesh(geo, matWater);
    m.position.set(x, 0, z); m.frustumCulled = false; m.renderOrder = 6; g.add(m);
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

  // ---------- цветущая полоса: зелень + соцветия ----------
  const BLOOM = { warm: [C.red, C.yellow, C.cream], cool: [C.cream, 0xb9a7cf, C.white], pink: [C.pink, C.cream, C.red], sun: [C.yellow, C.yellow, C.cream] };
  // соцветие — плоская печатная точка лицом к камере
  const dot = r => new THREE.CircleGeometry(r, 7).rotateX(-0.985).rotateY(Math.PI / 4);
  function flowers(k, x0, z0, x1, z1, { step = 0.3, h = 0.34, pal = 'warm', jit = 0.09, r = 0.17, ghost = false } = {}) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.2 + rnd() * 0.6) / n;
      const x = x0 + (x1 - x0) * t + (rnd() - 0.5) * jit * 2, z = z0 + (z1 - z0) * t + (rnd() - 0.5) * jit * 2;
      const s = 0.65 + rnd() * 0.7, group = Math.floor(i / 4 + (x0 + z0)) & 1;
      // тёмный низ чуть шире светлой шапки — мягкий контур без чёрной обводки
      k.at(x, 0, z).clump(r * s * 1.12, h * 0.42 * s, r * s * 1.05, C.dark, { y: h * 0.28 * s, seed: i, fine: true }, 1);
      k.clump(r * s * 0.92, h * 0.5 * s, r * s * 0.86, i % 3 ? C.leaf : C.green, { y: h * 0.5 * s, seed: i + 3, fine: true }, 1);
      const pl = BLOOM[pal], col = pl[(group + (rnd() < 0.2 ? 1 : 0)) % pl.length], m = i % 5 === 2 ? 1 : 3 + (i % 3);
      for (let j = 0; j < m; j++) {
        const a = j * 2.4 + i, q = r * s * (0.2 + 0.75 * Math.sqrt(j / m));
        k.add(dot(0.062 * (0.8 + rnd() * 0.5)), col, { x: Math.cos(a) * q, y: h * s * (1.1 - 0.3 * (j / m)), z: Math.sin(a) * q, fine: true });
      }
    }
    k.at(0, 0, 0);
  }
  function tallFlowers(k, sink, x0, z0, x1, z1, { step = 0.75, h = 1.35, pal = 'pink' } = {}) {  // мальвы у забора
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.15 + rnd() * 0.7) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, H = h * (0.75 + rnd() * 0.4);
      k.at(x, 0, z).cyl(0.018, 0.026, H, C.green, { y: H / 2, rz: (rnd() - 0.5) * 0.12, fine: true }, 5);
      k.clump(0.2, 0.2, 0.2, C.dark, { y: 0.2, seed: i, fine: true }, 1);
      const pl = BLOOM[pal], c = pl[i % pl.length];
      for (let j = 0; j < 6; j++) {
        const a = j * 2.4, y = H * (0.45 + 0.1 * j);
        k.add(dot(0.095 - j * 0.008), c, { x: Math.cos(a) * 0.075, y, z: Math.sin(a) * 0.075, fine: true });
      }
      ctx.shBox(sink, x, z, 0.12, 0.12, H);
    }
    k.at(0, 0, 0);
  }
  function pot(k, sink, x, z, y = 0, s = 1, pal = 'warm') {
    k.at(x, y, z, 0, s).cyl(0.17, 0.12, 0.26, C.terra, { y: 0.13 }, 12).cyl(0.19, 0.19, 0.05, C.terra, { y: 0.26 }, 12);
    k.clump(0.2, 0.17, 0.2, C.leaf, { y: 0.38, seed: x }, 2);
    for (let j = 0; j < 7; j++) k.add(dot(0.05), BLOOM[pal][j % 2], { x: Math.cos(j * 2.4) * 0.05 * j ** 0.6, y: 0.60 - j * 0.012, z: Math.sin(j * 2.4) * 0.05 * j ** 0.6, fine: true });
    k.at(0, 0, 0); ctx.shDisc(sink, x, z, 0.2 * s, 0.3 * s + y);
  }
  function car(k, sink, x, z, yaw, color) {                      // старый универсал у бордюра
    k.at(x, 0, z, yaw);
    k.box(4.5, 0.5, 1.74, color, { y: 0.56 }).box(4.42, 0.12, 1.8, C.wood, { y: 0.52 });
    k.box(2.75, 0.5, 1.5, C.ink, { x: -0.55, y: 1.05 });
    k.box(2.55, 0.08, 1.46, color, { x: -0.55, y: 1.33 });
    for (const px of [-1.88, -0.95, 0.05, 0.8]) k.box(0.09, 0.5, 1.53, color, { x: px, y: 1.05, fine: true });
    for (const sz of [-1, 1]) k.box(2.1, 0.04, 0.05, C.steel, { x: -0.6, y: 1.44, z: sz * 0.58 });
    k.box(1.0, 0.1, 0.62, C.terra, { x: -0.65, y: 1.52 });         // чемодан на багажнике
    k.box(0.1, 0.14, 1.72, C.steel, { x: 2.28, y: 0.42 }).box(0.1, 0.14, 1.72, C.steel, { x: -2.28, y: 0.42 });
    for (const sz of [-0.62, 0.62]) k.cyl(0.11, 0.11, 0.05, C.cream, { x: 2.26, y: 0.62, z: sz, rz: Math.PI / 2 });
    for (const wx of [-1.45, 1.45]) for (const sz of [-0.8, 0.8]) k.cyl(0.32, 0.32, 0.2, C.ink, { x: wx, y: 0.32, z: sz, rx: Math.PI / 2 }, 14);
    k.at(0, 0, 0); ctx.shBox(sink, x, z, 4.5, 1.8, 0.8, yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw); ctx.shBox(sink, x - 0.55 * c, z + 0.55 * s, 2.75, 1.5, 1.36, yaw);
  }
  function lostBall(k, sink, x, z, r = 0.13, color = C.red) {
    k.at(x, 0, z).ball(r, color, { y: r - 0.04 }, 14).ball(r * 0.4, C.cream, { x: r * 0.35, y: r * 1.6 - 0.04, z: r * 0.35, fine: true }, 8);
    k.at(0, 0, 0); ctx.shDisc(sink, x, z, r, r);
  }
  function soilRow(k, w, d, x, z) { k.box(w, 0.08, d, C.soil, { x, y: 0.03, z }); }
  function bed(k, P) {                                          // земля под цветами у штакетника
    const F = P.front_fence, z = P.lines.property + 0.24, cuts = (F.gates || []).map(q => [q.x - q.w / 2 - 0.1, q.x + q.w / 2 + 0.1]);
    let x0 = F.from_x + 0.05; for (const [a, b] of [...cuts, [F.to_x - 0.05, 0]]) { k.flat(a - x0, 0.4, 0xb6cf34, (a + x0) / 2, 0.014, z); x0 = b; }
  }
  function bins(k, sink, x, z) {
    for (const [dx, c] of [[0, C.green], [0.72, C.teal]]) {
      k.at(x + dx, 0, z, dx * 0.2).box(0.54, 0.86, 0.56, c, { y: 0.46 }).box(0.6, 0.09, 0.64, c, { y: 0.93 }).box(0.5, 0.05, 0.06, C.ink, { y: 0.88, z: -0.34 });
      ctx.shBox(sink, x + dx, z, 0.55, 0.58, 0.95);
    }
    k.at(0, 0, 0);
  }
  function chalkLine(k, x0, z0, x1, z1, c = 0xf9f4df, w = 0.07) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    k.flat(l, w, c, (x0 + x1) / 2, 0.017, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0));
  }
  function hopscotch(k, x, z, n = 4) {                           // классики мелом
    const s = 0.52; let y = z;
    const cell = (cx, cz, c) => { const h = s / 2 - 0.02; chalkLine(k, cx - h, cz - h, cx + h, cz - h, c); chalkLine(k, cx - h, cz + h, cx + h, cz + h, c); chalkLine(k, cx - h, cz - h, cx - h, cz + h, c); chalkLine(k, cx + h, cz - h, cx + h, cz + h, c); };
    for (let i = 0; i < n; i++) {
      const c = [0xffffff, 0xe58f74, 0x7fb3ac][i % 3];
      if (i % 2) { cell(x - s / 2, y, c); cell(x + s / 2, y, c); } else cell(x, y, c);
      y -= s;
    }
    const m = 14, r = 0.5;                                       // «солнце» наверху
    for (let i = 0; i < m; i++) { const a = Math.PI * i / m, b = Math.PI * (i + 1) / m; chalkLine(k, x + Math.cos(a) * r, y + 0.26 - Math.sin(a) * r, x + Math.cos(b) * r, y + 0.26 - Math.sin(b) * r, 0xf2b93a); }
  }

  let cat = null;
  // кот — плоский чёрный оттиск, развёрнутый к (неподвижной) камере; хвост отдельно
  function addCat(g, x, y, z) {
    const grp = new THREE.Group(); grp.position.set(x, y, z);
    grp.rotation.set(-0.848, Math.PI / 4, 0, 'YXZ');
    const b = new THREE.Shape();
    b.moveTo(-0.30, 0); b.bezierCurveTo(-0.40, 0.20, -0.22, 0.30, -0.04, 0.27); b.quadraticCurveTo(0.06, 0.25, 0.10, 0.28);
    b.lineTo(0.095, 0.43); b.lineTo(0.165, 0.365); b.lineTo(0.225, 0.37); b.lineTo(0.295, 0.43); b.lineTo(0.30, 0.29);
    b.bezierCurveTo(0.33, 0.20, 0.27, 0.15, 0.25, 0.13); b.quadraticCurveTo(0.30, 0.05, 0.30, 0); b.closePath();
    const t = new THREE.Shape();
    t.moveTo(0.02, 0.035); t.bezierCurveTo(-0.14, 0.06, -0.20, -0.02, -0.24, -0.13); t.quadraticCurveTo(-0.255, -0.18, -0.21, -0.17);
    t.bezierCurveTo(-0.16, -0.07, -0.11, -0.03, 0.02, -0.03); t.closePath();
    const k = new Kit(), q = new Kit();
    k.add(new THREE.ShapeGeometry(b, 10), C.ink, { z: 0.03, fine: true });
    for (const ex of [0.155, 0.245]) k.add(new THREE.PlaneGeometry(0.04, 0.012), C.yellow, { x: ex, y: 0.275, z: 0.034, fine: true });
    q.add(new THREE.ShapeGeometry(t, 8), C.ink, { fine: true });
    emit(grp, k, matProp); const tail = new THREE.Group(); tail.position.set(-0.27, 0.04, 0.03); emit(tail, q, matProp); grp.add(tail);
    const sh = new Kit(); sh.at(x + 0.05, y - 0.03, z - 0.03, Math.PI / 4); sh.disc(0.3, 0x9c2f22, 0.12, 0.05, -0.12); emit(g, sh, matProp);
    g.add(grp); cat = tail;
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
    // Small — «суббота, все дома»: мальвы, мел на дорожке, бельё, кот на навесе
    const hw = P.w / 2, zp = P.lines.property;
    tallFlowers(k, sink, -hw - 0.22, 0.4, -hw - 0.22, 7.8, { pal: 'pink', step: 0.72 });
    flowers(k, -hw - 0.2, 0, -hw - 0.2, 8.6, { pal: 'pink', h: 0.42, step: 0.34, r: 0.2 });
    bed(k, P, sink);
    flowers(k, -2.3, zp + 0.2, -1.55, zp + 0.2, { pal: 'warm', h: 0.36, jit: 0.05 });
    flowers(k, 0.35, zp + 0.2, 1.1, zp + 0.2, { pal: 'warm', h: 0.36, jit: 0.05 });
    pot(k, sink, -1.12, 1.86, 0.34, 0.8); pot(k, sink, -0.08, 1.86, 0.34, 0.8);
    hopscotch(k, 5.75, 7.6, 5);
    // сад справа от дома, за закрытым заборчиком
    ctx.propFlat(g, 3.45, 11.7, 5.72, -6.5, ctx.matGarden, 0.007);
    for (const [z, pal] of [[-2.1, 'sun'], [-8.6, 'warm']]) {
      soilRow(k, 2.7, 0.95, 5.75, z);
      flowers(k, 4.55, z, 6.95, z, { pal, h: 0.5, jit: 0.24, step: 0.2, r: 0.2 });
    }
    // бельё
    const lz = -4.9, x0 = 4.25, x1 = 7.2;
    for (const px of [x0, x1]) k.box(0.09, 1.95, 0.09, C.white, { x: px, y: 0.97, z: lz });
    for (const dz of [0, 0.75]) k.box(x1 - x0, 0.018, 0.018, C.ink, { x: (x0 + x1) / 2, y: 1.86, z: lz + dz, fine: true });
    for (const px of [x0, x1]) k.box(0.07, 0.07, 0.95, C.white, { x: px, y: 1.86, z: lz + 0.37 });
    const sheet = (w, h, col, x, z, ph) => { addCloth(new THREE.PlaneGeometry(w, h, 7, 5), col, ph, 1, w, h, mat4(x, 1.86 - h / 2, z)); ctx.shBox(sink, x, z, w, 0.05, 1.86, 0, 1.86 - h); };
    sheet(1.35, 1.15, C.white, 5.05, lz + 0.75, 0); sheet(1.0, 0.95, C.yellow, 6.4, lz + 0.75, 1.3);
    sheet(0.7, 0.7, C.red, 4.75, lz, 2.2); sheet(1.5, 1.1, C.cream, 6.1, lz, 3);
    addCat(g, -3.1, 2.80, 0.95);
    car(k, sink, 0.6, P.lines.curb + 1.35, 0, 0xfdf1b4);
    // сосед слева: клён с тенью через забор, дождеватель; мяч, который к нему улетел
    ghostTree(gh, gsh, -11.4, 1.6, 1.8, 2.2, 5); sprinkler(g, -10.9, 5.9);
    gh.at(-10.9, 0, 5.9).cyl(0.05, 0.1, 0.22, G.wood, { y: 0.1 }); gh.at(0, 0, 0);
    lostBall(k, sink, -8.75, 4.3);
    // сосед справа: детский бассейн и пара низких кустов
    gh.at(10.3, 0, 4.6).cyl(1.05, 1.0, 0.3, G.white, { y: 0.12 }, 24).disc(0.95, G.water, 0, 0.275, 0, 24); gh.at(0, 0, 0);
    ctx.shDisc(gsh, 10.3, 4.6, 1.05, 0.25, 24);
    ghostHedge(gh, gsh, 8.3, 0.6, 8.3, 2.6, 0.8);
    flowers(k, hw + 0.3, 1.6, hw + 0.3, 3.0, { pal: 'warm', h: 0.36, jit: 0.06, step: 0.36 });
  }
  function yardMedium(g, P, k, gh, gsh, sink) {
    // Medium — «после школы»: кольцо у гаража, контейнеры к вывозу, ухоженная клумба
    const hw = P.w / 2, zp = P.lines.property;
    flowers(k, -9.2, 0.86, -3.0, 0.86, { pal: 'cool', h: 0.34, jit: 0.13, step: 0.24 });
    flowers(k, -0.05, -0.2, 4.55, -0.2, { pal: 'warm', h: 0.4, jit: 0.1, step: 0.26 });
    bed(k, P, sink);
    flowers(k, -hw + 0.3, zp + 0.24, 5.1, zp + 0.24, { pal: 'sun', h: 0.34, jit: 0.07, step: 0.42 });
    flowers(k, -hw - 0.2, -0.2, -hw - 0.2, 9.1, { pal: 'cool', h: 0.42, step: 0.42, r: 0.2 });
    // кольцо стоит за забором, щит нависает; тень щита ложится на дорожку
    const X = hw + 0.35, Z = 5.4;
    k.at(X, 0, Z).cyl(0.06, 0.08, 3.1, C.steel, { y: 1.55 }).box(0.7, 0.07, 0.07, C.steel, { x: -0.35, y: 2.85 });
    k.box(0.06, 0.9, 1.35, C.white, { x: -0.72, y: 2.95 }).box(0.02, 0.36, 0.48, C.red, { x: -0.755, y: 2.84 }).box(0.03, 0.30, 0.42, C.white, { x: -0.76, y: 2.84, fine: true });
    k.add(new THREE.TorusGeometry(0.23, 0.02, 6, 20), C.red, { x: -1.02, y: 2.62, rx: Math.PI / 2 }); k.at(0, 0, 0);
    ctx.shBox(sink, X, Z, 0.12, 0.12, 3.1); ctx.shBox(sink, X - 0.72, Z, 0.06, 1.35, 3.4, 0, 2.5);
    bins(k, sink, -0.6, 12.3);
    lostBall(k, sink, 11.9, 3.2, 0.13, 0xd9772c);
    ghostTree(gh, gsh, -14.1, 2.2, 2.0, 2.3, 3); sprinkler(g, -13.6, 6.4);
    gh.at(-13.6, 0, 6.4).cyl(0.05, 0.1, 0.22, G.wood, { y: 0.1 }); gh.at(0, 0, 0);
    ghostHedge(gh, gsh, 11.0, -0.5, 14.5, -0.5, 0.9);
    flowers(k, hw + 0.22, 0, hw + 0.22, 9.2, { pal: 'sun', h: 0.34, jit: 0.06, step: 0.5 });
    car(k, sink, -7.5, P.lines.curb + 1.35, 0, 0xf0dfae);
  }
  function yardBig(g, P, k, gh, gsh, sink) {
    // Big — «вечером гости»: полный остров цветов с купальней, флажки на крыльце
    const hw = P.w / 2, zp = P.lines.property, B = P.beds.find(b => b.r);
    for (const [r, n, pal] of [[0.72, 12, 'warm'], [1.05, 17, 'sun'], [1.95, 30, 'cool']]) for (let i = 0; i < n; i++) {
      const a = i / n * 6.2832 + r;
      if (r > 1.5 && r < 1.9 && i % 5 === 0) continue;
      const x = B.x + Math.cos(a) * r, z = B.z + Math.sin(a) * r;
      flowers(k, x - 0.05, z, x + 0.05, z, { pal, h: r > 1.5 ? 0.24 : 0.4, jit: 0.05, r: r > 1.5 ? 0.15 : 0.18, step: 0.1 });
    }
    k.at(B.x, 0, B.z).cyl(0.12, 0.2, 0.7, C.white, { y: 0.35 }, 12).cyl(0.44, 0.26, 0.14, C.white, { y: 0.76 }, 20).disc(0.38, 0x9cc4b8, 0, 0.835, 0);
    for (const [a, c] of [[0.6, 0x7a5a3a], [2.4, 0x6b6f5a]]) k.clump(0.1, 0.075, 0.07, c, { x: Math.cos(a) * 0.4, y: 0.9, z: Math.sin(a) * 0.4, ry: -a, seed: a }, 1).ball(0.045, c, { x: Math.cos(a) * 0.48, y: 0.98, z: Math.sin(a) * 0.48 }, 7);
    k.at(0, 0, 0); ctx.shDisc(sink, B.x, B.z, 0.42, 0.8, 20); ctx.shBox(sink, B.x, B.z, 0.25, 0.25, 0.75);
    flowers(k, -14.9, 0.2, -3.5, 0.2, { pal: 'pink', h: 0.34, jit: 0.15, step: 0.26 });
    flowers(k, 2.6, -1.2, 8.2, -1.2, { pal: 'warm', h: 0.42, jit: 0.2, step: 0.18 });
    bed(k, P, sink);
    flowers(k, -hw + 0.3, zp + 0.24, 8.2, zp + 0.24, { pal: 'cool', h: 0.34, jit: 0.07, step: 0.5 });
    tallFlowers(k, sink, -hw - 0.24, 1, -hw - 0.24, 11.5, { pal: 'sun', step: 1.1, h: 1.25 });
    flowers(k, -hw - 0.2, -1.5, -hw - 0.2, 12, { pal: 'sun', h: 0.42, step: 0.42, r: 0.2 });
    // флажки вдоль навеса крыльца
    const px0 = P.porch.x - P.porch.w / 2 - 0.1, px1 = P.porch.x + P.porch.w / 2 + 0.1, pz = P.porch.z + P.porch.d / 2 + 0.24, n = 12;
    const cols = [C.red, C.yellow, C.cream, C.teal];
    for (let i = 0; i < n; i++) {
      const w = (px1 - px0) / n, x = px0 + (i + 0.5) * w, sag = 0.09 * Math.cos(((i % 6) + 0.5) / 6 * 6.2832);
      const t = new THREE.BufferGeometry();
      t.setAttribute('position', new THREE.Float32BufferAttribute([-w * 0.42, 0, 0, 0, -0.34, 0, w * 0.42, 0, 0], 3));
      t.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      t.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0.5, 0, 1, 1], 2));
      addCloth(t.toNonIndexed(), cols[i % 4], i * 0.8, 0.8, 0, 0, mat4(x, 2.36 + sag, pz, 0, -0.35));
    }
    ghostTree(gh, gsh, -20.0, 3.2, 2.1, 2.3, 3); ghostTree(gh, gsh, -21.5, 8.4, 1.6, 2.0, 7);
    sprinkler(g, -19.6, 6.8); gh.at(-19.6, 0, 6.8).cyl(0.05, 0.1, 0.22, G.wood, { y: 0.1 }); gh.at(0, 0, 0);
    // бумажный самолётик, перелетевший к соседу
    k.at(-17.6, 0.02, 5.4, 0.7).add(new THREE.ConeGeometry(0.16, 0.42, 3), C.white, { rx: Math.PI / 2, y: 0.06 }); k.at(0, 0, 0);
    ctx.shDisc(sink, -17.6, 5.4, 0.12, 0.1);
    // бревенчатый стол соседа справа
    gh.at(19.5, 0, 5).box(1.9, 0.08, 0.9, G.wood, { y: 0.74 }).box(1.9, 0.07, 0.3, G.wood, { y: 0.44, z: 0.75 }).box(1.9, 0.07, 0.3, G.wood, { y: 0.44, z: -0.75 }).box(0.1, 0.7, 1.4, G.wood, { x: -0.7, y: 0.36 }).box(0.1, 0.7, 1.4, G.wood, { x: 0.7, y: 0.36 }); gh.at(0, 0, 0);
    ctx.shBox(gsh, 19.5, 5, 1.9, 1.7, 0.7);
    flowers(k, hw + 0.22, -1.5, hw + 0.22, 12, { pal: 'cool', h: 0.36, jit: 0.06, step: 0.5 });
    car(k, sink, -5.5, P.lines.curb + 1.35, 0, 0xfdf1b4);
  }

  // ---------- стадион: пустая чаша после матча ----------
  const flags = [];
  function buildArena(g, P, k, sink) {
    fadeUniforms.uFadeRect.value.set(0, 0, 1e4, 1e4);
    const pw = P.pitch.w / 2, pd = P.pitch.d / 2;
    // мачты: видна в основном их тень — длинная стрелка поперёк поля
    for (const [x, z] of [[-61.5, 43], [-20, 48.5], [27, 48.5], [61.5, 43], [-61.5, -43.5]]) {
      const H = 26;
      k.at(x, 0, z).cyl(0.28, 0.5, H, C.steel, { y: H / 2 }, 10).box(1.6, 0.5, 1.6, C.steel, { y: 0.25 }); k.at(0, 0, 0);
      const a = Math.PI / 4, T = H - 1.5, ex = x + shOff.x * H, ez = z + shOff.y * H;
      ctx.shBox(sink, x, z, 0.4, 0.4, T, a);
      // решётка ламп: 4×3 пятна
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        const u = (i - 1.5) * 1.25, v = (j - 1) * 1.25;
        ctx.shBox(sink, ex + u * Math.cos(a) + v * Math.sin(a), ez + u * Math.sin(a) - v * Math.cos(a), 0.95, 0.95, 0.01, a);
      }
      for (const u of [-1.25, 0, 1.25]) ctx.shBox(sink, ex + u * Math.sin(a), ez - u * Math.cos(a), 5.0, 0.16, 0.01, -a);
    }
    // угловые флаги на гибкой стойке: отклоняются от косилки, не мешают ехать
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const f = new THREE.Group(); f.position.set(sx * pw, 0, sz * pd);
      const q = new Kit(); q.cyl(0.022, 0.026, 1.5, C.cream, { y: 0.75 }, 7); emit(f, q, matProp, matOutline);
      const keep = cloth; cloth = [];
      addCloth(new THREE.PlaneGeometry(0.44, 0.32, 6, 4).rotateZ(0), C.red, sx + sz, 0.7, 0.44, 0.32, mat4(0.23, 1.32, 0));
      f.add(new THREE.Mesh(cloth[0], matCloth)); cloth = keep;
      f.rotation.y = Math.PI / 4; g.add(f); flags.push(f);
      ctx.shBox(sink, f.position.x, f.position.z, 0.05, 0.05, 1.5);
      ctx.shBox(sink, f.position.x + 0.2, f.position.z - 0.2, 0.44, 0.03, 1.48, Math.PI / 4, 1.16);
    }
    // орнамент на пустых щитах: полукруг-солнце и полосы, без надписей
    const inks = [C.red, C.cream, C.red, C.yellow];
    P._boards.forEach((b, i) => {
      if (b.w < 1) return;
      const n = 3, c = inks[i % 4];
      for (let j = 0; j < n; j++) {
        const x = b.x + (j - 1) * 1.75;
        if (i % 2) k.add(new THREE.CircleGeometry(0.62, 28, 0, Math.PI), c, { x, y: 0.1, z: b.z + 0.082, fine: true });
        else for (const o of [-0.5, 0, 0.5]) k.add(new THREE.PlaneGeometry(0.24, 0.74), c, { x: x + o, y: 0.45, z: b.z + 0.082, rz: -0.5, fine: true });
      }
    });
    // за щитами: скамейки запасных, мячи, конусы — всё, что осталось после матча
    for (const sz of [-1, 1]) for (const x of [-34, -13, 13, 34]) {
      const z = sz * 39.7;
      k.at(x, 0, z).box(4.6, 0.09, 0.42, C.wood, { y: 0.45 }).box(0.1, 0.45, 0.4, C.steel, { x: -1.9, y: 0.22 }).box(0.1, 0.45, 0.4, C.steel, { x: 1.9, y: 0.22 });
      k.box(0.5, 0.05, 0.3, C.white, { x: -1.1, y: 0.52 }).box(0.42, 0.26, 0.3, C.red, { x: 2.7, y: 0.13 });
      for (let i = 0; i < 4; i++) k.cyl(0.045, 0.045, 0.22, C.cream, { x: 0.9 + i * 0.15, y: 0.6 }, 7);
      ctx.shBox(sink, x, z, 4.6, 0.42, 0.5);
      for (const [dx, dz] of [[-3.4, 0.2], [-3.75, -0.12], [-3.2, -0.25]]) { k.at(x + dx, 0, z + dz).ball(0.15, C.white, { y: 0.15 }, 12).ball(0.05, C.ink, { x: 0.09, y: 0.24, z: 0.02, fine: true }, 6).ball(0.045, C.ink, { x: -0.05, y: 0.25, z: -0.05, fine: true }, 6).ball(0.045, C.ink, { x: -0.02, y: 0.2, z: 0.11, fine: true }, 6); ctx.shDisc(sink, x + dx, z + dz, 0.15, 0.15); }
      k.at(0, 0, 0);
    }
    for (const sx of [-1, 1]) for (const z of [-22, -10, 10, 22]) {
      for (let i = 0; i < 4; i++) { k.at(sx * 59.9 + (i % 2) * 0.3, 0, z + i * 0.5).add(new THREE.ConeGeometry(0.15, 0.36, 10), i % 2 ? C.yellow : C.red, { y: 0.18 }); ctx.shDisc(sink, sx * 59.9 + (i % 2) * 0.3, z + i * 0.5, 0.13, 0.12); }
    }
    k.at(0, 0, 0);
    // на трибунах: забытые шарфы, газеты и пара подушек
    for (const st of P.stands) {
      const along = st.faces === '+z' || st.faces === '-z', len = along ? st.w : st.d;
      const s = st.faces === '+z' || st.faces === '+x' ? -1 : 1, dep = along ? st.d : st.w;
      for (let i = 0; i < Math.round(len / 2.6); i++) {
        const r = Math.floor(rnd() * Math.min(st.rows, 7)), u = (rnd() - 0.5) * (len - 3), v = s * (-dep / 2 + r * 0.8 + 0.3), y = 1.0 + r * 0.4 + 0.165;
        const x = along ? st.x + u : st.x + v, z = along ? st.z + v : st.z + u, t = i % 4;
        k.at(x, y, z, rnd() * 0.8 + (along ? 0 : Math.PI / 2));
        if (t === 0) k.box(0.95, 0.03, 0.17, C.cream, { fine: true }).box(0.2, 0.034, 0.175, C.teal, { x: 0.2, fine: true }).box(0.2, 0.034, 0.175, C.teal, { x: -0.22, fine: true });
        else if (t === 1) k.box(0.4, 0.02, 0.3, C.white, { fine: true });
        else if (t === 2) k.box(0.38, 0.08, 0.36, C.teal, {});
        else k.cyl(0.05, 0.04, 0.13, C.white, { y: 0.05 }, 8);
      }
    }
    k.at(0, 0, 0);
  }

  // ---------- сборка ----------
  function begin() { leafPos = []; leafSway = []; cloth = []; cat = null; flags.length = 0; seed = 4211; }
  function build(g, P, sink) {
    const k = new Kit(), gh = new Kit(), gsh = [];
    if (P.kind === 'suburb') {
      buildStreet(g, P, k, gh, gsh, sink);
      ({ small: yardSmall, medium: yardMedium, big: yardBig })[P.key](g, P, k, gh, gsh, sink);
    } else if (P.kind === 'stadium') { P._boards = ctx.stadiumBoardPanels(P); buildArena(g, P, k, sink); }
    emit(g, gh, matGhost, matGhostInk); emit(g, k, matProp, matOutline);
    shadowMesh(g, gsh, matGhostShadow, 5);
    if (leafPos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(leafPos, 3));
      geo.setAttribute('aSway', new THREE.Float32BufferAttribute(leafSway, 3));
      const m = new THREE.Mesh(geo, matLeafShadow); m.renderOrder = 4; m.frustumCulled = false; g.add(m);
    }
    if (cloth.length) { const cg = mergeGeometries(cloth.map(c => c.index ? c.toNonIndexed() : c), false); g.add(new THREE.Mesh(cg, matCloth)); }
  }

  function update(dt, target, mower, crowns, still) {
    if (!still) uTime.value += dt;
    const t = uTime.value;
    if (cat) cat.rotation.z = 0.22 * Math.sin(t * 0.7) * Math.max(0, Math.sin(t * 0.23));
    if (!still) for (const c of crowns) if (c.tree.parallax) {        // кроны дышат вместе с тенью
      const h = c.rest.y / 3, a = t * 0.55 + c.tree.x * 0.7;
      c.mesh.position.x += 0.035 * h * Math.sin(a + c.r); c.mesh.position.z += 0.025 * h * Math.cos(a * 0.83 + c.r);
    }
    for (const f of flags) {                                           // гибкая стойка
      const dx = f.position.x - mower.x, dz = f.position.z - mower.z, d = Math.hypot(dx, dz);
      const b = d < 1.5 ? 1.25 * (1 - THREE.MathUtils.smoothstep(d, 0.45, 1.5)) : 0, n = d || 1;
      const ax = new THREE.Vector3(dz / n, 0, -dx / n);
      f.quaternion.setFromAxisAngle(ax, b).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4));
    }
  }
  return { begin, build, update, crownShadow, fadeUniforms, fadeGLSL, uTime };
}
// ==== /F22 DESIGN ====
