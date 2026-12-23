// ==== F22 DESIGN: print.js — язык шелкографии: плоские краски, тень второй краской, сухая кисть по краям ====
// Правило шума: большие плоскости чистые (только бумажное зерно). Непропечатка и
// «волос» кисти живут на КРАЯХ теней, крон и там, где печать обрывается в бумагу.
import * as THREE from 'three';

// сдвиг тени забора на метр высоты: солнце из main.js, пики короче на 20%
const SH_OFF = { x: 0.36 / 0.52 * 0.8, y: -0.66 / 0.52 * 0.8 };
export const INK = {
  paper: 0xfdf1b4, teal: 0x5aa298, deep: 0x2c7a34, mid: 0x5b9a2f, lime: 0xb6cf34,
  red: 0xdb4527, redDark: 0x9c2f22, yellow: 0xfbb613, yellowDark: 0xc98312, black: 0x17190c,
};
// тень поверх бумаги даёт бирюзу, поверх травы — густую зелень
export const PRINT_TINT = [0.34, 0.67, 0.86];

// Одна бесшовная текстура на все материалы (512², 4 м): R — волос кисти, G — зерно
// бумаги, B — крупные пятна. Каждый пиксель берёт из неё одну выборку.
export function makeBrushTexture() {
  const N = 512, out = new Uint8Array(N * N * 4), acc = [0, 1, 2].map(() => new Float32Array(N * N));
  let seed = 70921;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  const layer = (dst, cx, cy, amp) => {                     // бесшовный value noise
    const g = new Float32Array(cx * cy); for (let i = 0; i < g.length; i++) g[i] = rnd();
    const xi = new Int32Array(N), xf = new Float32Array(N);
    for (let x = 0; x < N; x++) { const u = x / N * cx, f = u - Math.floor(u); xi[x] = Math.floor(u); xf[x] = f * f * (3 - 2 * f); }
    for (let y = 0; y < N; y++) {
      const v = y / N * cy, j = Math.floor(v), f = v - j, w = f * f * (3 - 2 * f), a = j * cx, b = (j + 1) % cy * cx;
      for (let x = 0; x < N; x++) {
        const i = xi[x], k = (i + 1) % cx, t = xf[x];
        const p = g[a + i] + (g[a + k] - g[a + i]) * t, q = g[b + i] + (g[b + k] - g[b + i]) * t;
        dst[y * N + x] += amp * (p + (q - p) * w);
      }
    }
  };
  layer(acc[0], 104, 20, 0.55); layer(acc[0], 184, 184, 0.45);
  layer(acc[1], 250, 250, 0.62); layer(acc[1], 36, 36, 0.38);
  layer(acc[2], 7, 7, 1);
  for (let i = 0; i < N * N; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round((acc[c][i] + 0.5) * 255)));
    out[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
const brushGLSL = /* glsl */`
  uniform sampler2D uSurfaceNoise;
  vec3 brush(vec2 p) { return texture2D(uSurfaceNoise, vec2(p.x + p.y, p.x - p.y) * 0.17678).rgb - 0.5; }
  vec3 grain(vec3 c, vec3 t) { return c + 0.062 * t.g; }
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
export const printSurfaceGLSL = brushGLSL + /* glsl */`
  // гравий: редкие плоские камешки двух тонов; издали растворяются в плашке
  vec3 pebbles(vec3 c, vec2 p) {
    vec2 g = p / 0.105, id = floor(g), f = fract(g) - 0.5;
    float a = h21(id), b = h21(id + 17.3), px = max(fwidth(p.x), fwidth(p.y)) / 0.105;
    vec2 o = f - 0.36 * (vec2(b, h21(id + 41.7)) - 0.5), e = vec2(o.x * cos(a * 6.3) + o.y * sin(a * 6.3), (o.y * cos(a * 6.3) - o.x * sin(a * 6.3)) * 1.45);
    float m = (1.0 - smoothstep(-0.6 * px, 0.6 * px, length(e) - 0.17 - 0.12 * b)) * step(0.42, a) * (1.0 - smoothstep(0.35, 0.8, px));
    return mix(c, a > 0.78 ? vec3(0.992, 0.945, 0.706) : vec3(0.79, 0.71, 0.47), m * 0.85);
  }
  vec3 concreteAt(vec2 p, float shadow) {
    // мощение = бумага; швы — ровная редкая сетка: рваные линии складывались в лабиринт
    vec3 t = brush(p);
    vec2 grid = (p + vec2(0.35, 0.6)) / 2.2, id = floor(grid + 0.5);
    vec2 d = abs(grid - id) * 2.2 + 0.018 * t.b;
    float w = 0.0085 + 0.012 * t.r, aa = max(0.004, 0.55 * (fwidth(p.x) + fwidth(p.y)));
    vec2 j = (1.0 - smoothstep(vec2(w), vec2(w + aa), d));
    vec3 c = grain(vec3(0.992, 0.945, 0.706), t);
    c = mix(c, vec3(0.89, 0.84, 0.60), max(j.x, j.y));
    return c * mix(vec3(1.0), vec3(${PRINT_TINT.join(',')}), shadow);
  }`;
// Пузырь: капсула от косилки до человека. Забор ниже STUB остаётся всегда.
export const bubbleGLSL = /* glsl */`
  uniform vec3 uBubA; uniform vec3 uBubB;
  float capsule(vec3 p, vec3 a, vec3 b) { vec3 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / max(dot(d, d), 1e-4), 0.0, 1.0)); }
  bool cutFence(vec3 p) {      // срез чашей: у косилки остаётся низ досок, к краям высота плавно возвращается
    vec3 s = vec3(0.35, 0.0, 0.35);
    float e = max(0.0, capsule(vec3(p.x, 0.0, p.z), vec3(uBubA.x, 0.0, uBubA.z) + s, vec3(uBubB.x, 0.0, uBubB.z) + s) - 1.15);
    return p.y > 0.16 + 1.5 * e * e;
  }
  // окно в кроне: сравниваем по лучу зрения, всё сводим к высоте косилки
  bool cutCrown(vec3 p) {
    if (p.y < 1.9) return false;
    vec2 k = vec2(0.4406); vec2 q = p.xz - k * (p.y - 0.2), b = uBubB.xz - k * (uBubB.y - 0.2);
    return capsule(vec3(q.x, 0.0, q.y), vec3(uBubA.x, 0.0, uBubA.z), vec3(b.x, 0.0, b.y)) < 1.2;
  }`;
export const printShVert = /* glsl */`
  attribute float aRag; attribute float aUnit; varying float vUnit; varying float vRag; varying vec2 vP;
  void main() { vUnit = aUnit; vRag = aRag; vP = (modelMatrix * vec4(position, 1.0)).xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
// На газоне краска тени разная для скошенной и нескошенной травы: в простом
// умножении разница почти пропадала, а это главный сигнал игры.
export const printShFrag = /* glsl */`
  uniform vec3 uTint; uniform float uAlpha; varying float vUnit; varying float vRag; varying vec2 vP; uniform vec2 uLine; ${brushGLSL} ${bubbleGLSL}
  uniform sampler2D uMask; uniform vec4 uMaskRect; uniform vec4 uLawn[4]; uniform int uLawnCount;
  void main() {
    if (vUnit > 0.5) {      // срезанные доски не отбрасывают тень: точка тени → точка забора
      vec2 o = vec2(${SH_OFF.x.toFixed(4)}, ${SH_OFF.y.toFixed(4)});
      float h = vUnit < 1.5 ? (vP.y - uLine.x) / o.y : (vP.x - uLine.y) / o.x;
      vec2 b = vP - o * h;
      if (cutFence(vec3(b.x, h, b.y))) discard;
    }
    if (vRag > 0.0 && vRag + 0.8 * brush(vP).r > 0.88) discard;
    vec3 t = uTint;
    float on = 0.0;
    for (int i = 0; i < 4; i++) { if (i >= uLawnCount) break; vec2 q = abs(vP - uLawn[i].xy) - uLawn[i].zw; on = max(on, step(max(q.x, q.y), 0.0)); }
    if (on > 0.5) {
      float m = texture2D(uMask, vec2((vP.x - uMaskRect.x) / uMaskRect.z, (uMaskRect.y - vP.y) / uMaskRect.w)).r;
      t = mix(vec3(0.25, 0.58, 0.80), vec3(0.50, 0.765, 0.84), smoothstep(0.40, 0.60, m));
    }
    gl_FragColor = vec4(t * uAlpha, uAlpha); }`;

// выпуклый силуэт тени → сердцевина + рваная кайма (aRag = 1 на краю)
export function inkHull(sink, hull) {
  const n = hull.length; if (n < 3) return;
  let cx = 0, cz = 0, A = 0, L = 0;
  hull.forEach(([x, z], i) => { const [a, b] = hull[(i + 1) % n]; cx += x / n; cz += z / n; A += x * b - a * z; L += Math.hypot(a - x, b - z); });
  const w = Math.min(0.06, 0.40 * Math.abs(A) / L);
  const inn = hull.map(([x, z]) => { const d = Math.hypot(cx - x, cz - z) || 1, k = Math.min(0.6, w * 1.3 / d); return [x + (cx - x) * k, z + (cz - z) * k, 0]; });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = [hull[i][0], hull[i][1], 1], b = [hull[j][0], hull[j][1], 1];
    sink.push(a, b, inn[j], a, inn[j], inn[i]);
    if (i > 0 && i < n - 1) sink.push(inn[0], inn[i], inn[i + 1]);
  }
}
// тень предмета, который умеет исчезать: четвёртое число вершины — его номер
export const unitAttr = v => new THREE.Float32BufferAttribute(v.map(p => p[3] || 0), 1);
export function tagUnit(sink, from, unit) { for (let i = from; i < sink.length; i++) sink[i] = [sink[i][0], sink[i][1], sink[i][2] || 0, unit]; }
export const ragAttr = v => new THREE.Float32BufferAttribute(v.map(p => p[2] || 0), 1);

// контур: линия гуляет по толщине и чуть сдвинута относительно заливки. Рисунок
// закреплён в координатах предмета, поэтому на идущей фигуре не «кипит».
const lineVert = (w, k) => /* glsl */`
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      float k = sin(position.x * 23.0 + position.y * 17.0 + 1.0) * sin(position.z * 21.0 - position.y * 13.0 + 2.0);
      wp.xyz += normalize(mat3(modelMatrix) * normal) * (${w.toFixed(4)} + ${k.toFixed(4)} * k) + vec3(0.005, 0.0, -0.003);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`;
export const looseOutline = { vertexShader: lineVert(0.013, 0.006) };

export function createPrint({ SUN, noise }) {
  // Пузырь срезает только ближние к камере заборы: 1 передний, 2 правый. lineU — где стоят линии заборов (z переднего, x правого).
  const bubA = { value: new THREE.Vector3(1e4, 0, 1e4) }, bubB = { value: new THREE.Vector3(1e4, 0, 1e4) }, lineU = { value: new THREE.Vector2(1e4, 1e4) };
  // краска: свет/тень двумя плашками. mode: 0 плоско, 1 черепица, 2 листва
  function ink(light, shade, { mode = 0, vc = false, th = 0.42, inst = false, local = false, soft = 0, see = 0 } = {}) {
    const c = new THREE.Color(light).convertLinearToSRGB(), s = new THREE.Color(shade).convertLinearToSRGB();
    return new THREE.ShaderMaterial({
      uniforms: { uBubA: bubA, uBubB: bubB, uLine: lineU, uSurfaceNoise: noise, uSun: { value: SUN }, uC: { value: new THREE.Vector3(c.r, c.g, c.b) }, uS: { value: new THREE.Vector3(s.r, s.g, s.b) }, uOp: { value: 1 } },
      vertexShader: /* glsl */`
        ${vc ? 'attribute vec3 color; attribute float aLeaf; varying vec3 vC; varying float vL;' : ''}
        varying vec3 vN; varying vec3 vW; ${inst ? 'varying float vSide;' : ''} varying vec2 vP; ${see ? 'varying float vCut; uniform vec2 uLine;' : ''}
        void main() { mat4 mm = modelMatrix ${inst ? '* instanceMatrix' : ''};
          ${vc ? 'vC = pow(color, vec3(1.0 / 2.2)); vL = aLeaf;' : ''}
          ${inst ? 'vSide = abs(normal.x) > 0.95 ? 1.0 : 0.0;' : ''}
          vN = normalize(mat3(mm) * normal); vec4 wp = mm * vec4(position, 1.0); vW = wp.xyz; ${inst && see ? 'vCut = (abs(mm[0].x) > 0.5 ? abs(mm[3].z - uLine.x) : abs(mm[3].x - uLine.y)) < 0.1 ? 1.0 : 0.0;' : see ? 'vCut = 1.0;' : ''}
          vP = ${local ? 'position.xz + position.y * vec2(0.62, -0.41)' : 'wp.xz + wp.y * vec2(0.62, -0.41)'};
          gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: /* glsl */`
        varying vec3 vN; varying vec3 vW; varying vec2 vP; uniform vec3 uSun; uniform vec3 uC; uniform vec3 uS; uniform float uOp; ${see ? 'varying float vCut;' : ''}
        ${inst ? 'varying float vSide;' : ''} ${vc ? 'varying vec3 vC; varying float vL;' : ''}
        ${brushGLSL} ${see || mode === 2 ? bubbleGLSL : ''}
        void main() {
          ${see ? 'if (vCut > 0.5 && cutFence(vW)) discard;' : mode === 2 ? 'if (cutCrown(vW)) discard;' : ''}
          vec3 n = normalize(vN), t = brush(vP);
          float l = dot(n, uSun);
          vec3 hi = ${vc ? 'vC' : 'uC'}, lo = ${vc ? 'vC * vec3(0.52, 0.72, 0.80)' : 'uS'};
          vec3 c = l ${soft ? `+ ${soft.toFixed(2)} * t.r` : ''} > ${th.toFixed(2)} ? hi : lo;
          ${inst ? 'if (vSide > 0.5) c = vec3(0.17, 0.48, 0.20);   // щель между штакетинами' : ''}
          ${mode === 2 || vc ? `${vc ? 'if (vL > 0.5)' : ''} {
            if (dot(n, vec3(0.4406, 0.7071, 0.4406)) < 0.14 + 0.36 * t.r) discard;      // рваный край кроны
            float q = l + 0.42 * sin(vW.x * 2.3 + vW.y * 1.7) * cos(vW.z * 2.1 - vW.y * 1.9);
            c = q + 0.55 * t.r > 0.52 ? hi : lo;
            ${vc ? '' : 'if (q + 0.65 * t.r > 1.02) c = vec3(0.60, 0.72, 0.19);'} }` : ''}
          ${mode === 1 ? `
            // спокойные ряды кровли: длинные тонкие линии вдоль карниза с ровными паузами
            float sl = max(length(n.xz), 0.05), al = abs(n.x) > abs(n.z) ? vW.z : vW.x;
            vec2 g = vec2(al / 2.3, vW.y / (sl * 0.64)); float row = floor(g.y); g.x += 0.5 * mod(row, 2.0);
            vec2 f = fract(g) - 0.5;
            float hw = 0.022 * (1.0 - smoothstep(0.36, 0.44, abs(f.x)));
            float aa = fwidth(g.y) * 0.6;
            c = mix(c, c * vec3(0.80, 0.68, 0.72), (1.0 - smoothstep(hw - aa, hw + aa, abs(f.y))) * step(0.004, hw));` : ''}
          float op = uOp;
          gl_FragColor = vec4(pow(max(grain(c, t), 0.0), vec3(2.2)), op);
          #include <colorspace_fragment>
        }`,
    });
  }
  const P = INK;
  const M = {
    wall: ink(P.paper, 0xd8d39a), roof: ink(P.red, P.redDark, { mode: 1 }), roofDark: ink(P.redDark, P.redDark),
    wood: ink(0xe3b566, 0xb98a45), woodDark: ink(0xb98a45, 0x7a4a12), white: ink(P.paper, 0x8fc0a2),
    door: ink(P.red, P.redDark), leaf: ink(P.mid, P.deep, { mode: 2 }), trunk: ink(0x80551f, 0x4d3213), soil: ink(0xa9874c, 0xa9874c), plinth: ink(0xc4a768, 0x93804f), entry: ink(0x2c7a72, 0x1f4f47),
    glass: ink(0x1f4f47, 0x1f4f47), garage: ink(0xcf3f24, P.redDark), picket: ink(0xfff4bd, 0xa3ccaa, { inst: true, th: 0.30, see: 1 }), board: ink(P.paper, 0xe4dba0, { see: 1 }), boardR: ink(P.paper, 0xe4dba0, { see: 2 }), boardFar: ink(P.paper, 0xe4dba0), post: ink(0xe3b566, 0xb98a45, { see: 1 }),
    prop: ink(P.paper, P.teal, { vc: true }),
  };
  // подмена материалов готового участка: код построек в main.js не меняется
  function reink(g, ctx, crowns) {
    const map = new Map([[ctx.matWall, M.wall], [ctx.matRoof, M.roof], [ctx.matRoofDark, M.roofDark], [ctx.matWood, M.wood], [ctx.matWoodDark, M.woodDark],
      [ctx.matFence, M.white], [ctx.matPants, M.white], [ctx.matDoor, M.entry], [ctx.matLeaf, M.leaf], [ctx.matTrunk, M.trunk], [ctx.matSoil, M.soil],
      [ctx.matGlass, M.glass], [ctx.matRoofOut, M.garage], [ctx.matRidgeOut, M.garage], [ctx.matStoop, M.wood]]);
    for (const c of crowns) {                       // у каждой кроны своя прозрачность
      const m = M.leaf.clone(); m.uniforms.uSurfaceNoise = noise; m.uniforms.uBubA = bubA; m.uniforms.uBubB = bubB;
      for (const k of ['transparent', 'depthWrite', 'stencilWrite', 'stencilRef', 'stencilFunc', 'stencilFail', 'stencilZFail', 'stencilZPass']) m[k] = c.mat[k];
      c.mat.dispose(); c.mat = m; c.mesh.material = m; if (c.edge) c.edge.visible = false;
      c.mesh.onBeforeRender = () => { m.uniforms.uOp.value = m.opacity; m.uniformsNeedUpdate = true; };
    }
    g.traverse(o => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh && o.material === ctx.matFence) { o.material = M.picket; return; }
      if (map.has(o.material)) {
        const small = o.geometry.type === 'BoxGeometry' && o.material === ctx.matRoof && o.geometry.parameters.width < 0.5;   // ящик — ключевой предмет
        const bp = o.geometry.type === 'BoxGeometry' && o.material === ctx.matFence ? o.geometry.parameters : null;
        const post = bp && ((bp.width === 0.16 && bp.height === 1.12) || (bp.width === 0.24 && bp.height === 0.08));   // столбы калитки: на бумаге кремовые терялись
        o.material = small ? M.door : post ? M.post : map.get(o.material);
        // земля, дом, забор — форма к форме, без чёрной обводки
        if (!small) for (const ch of o.children) if (ch.material === ctx.matOutline) ch.visible = false;
      }
    });
  }
  // человек и косилка: те же краски двумя плашками и живая линия; форма не меняется
  function reinkFigure(root, ctx) {
    const f = (a, b, th = 0.02) => ink(a, b, { th, local: true, soft: 0.10 });
    const shirt = f(P.yellow, 0xd98a10), red = f(P.red, P.redDark, 0.42), black = f(0x23251a, P.black, 0.3);
    const engine = new THREE.MeshBasicMaterial({ map: ctx.engineMetal.map, color: 0x3a3b2e });
    const map = new Map([[ctx.matShirt, shirt], [ctx.avatarShirt, shirt], [ctx.matPants, f(P.paper, 0xc9c98a)], [ctx.matSkin, f(0xf0bd8b, 0xcf8657)],
      [ctx.matInk, black], [ctx.matRed, red], [ctx.matRedDark, f(0xc93a20, 0x8a281d, 0.42)], [ctx.matWhite, f(P.paper, 0xc9c98a, 0.3)], [ctx.engineMetal, engine]]);
    map.set(ctx.avatarPants, map.get(ctx.matPants));
    const line = ctx.matOutline.clone(); line.vertexShader = lineVert(0.0165, 0.0075);
    root.traverse(o => { if (!o.isMesh) return; if (map.has(o.material)) o.material = map.get(o.material); else if (o.material === ctx.matOutline) o.material = line; });
  }
  return { M, reink, reinkFigure, ink, bubA, bubB, lineU };
}
// ==== /F22 DESIGN ====
