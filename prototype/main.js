// Прототип «срез газона»: общая маска скошенной площади, две поверхности,
// неровный силуэт кромки и боковина среза; тень — карта проекции геометрии.
// three.js r170, ортографическая камера почти сверху.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/jsm/utils/BufferGeometryUtils.js';
import { buildYards } from './data/yards.js';
import { createCuttings } from './cuttings.js';
import { createHUD } from './ui/hud.js';
import { createMenuUI } from './ui/menu.js';

// отладочные клавиши (1/2/3 — переключение участков) только с ?debug в адресе
const DEBUG = new URLSearchParams(location.search).has('debug');
const MOTION_LAB = new URLSearchParams(location.search).has('motionLab');

// GLSL/three ошибки рендера уходили только в console.error и терялись:
// теперь они видны в window.__errs вместе с JS-ошибками
const _consoleError = console.error.bind(console);
console.error = (...a) => {
  (window.__errs ||= []).push(a.map(String).join(' ').slice(0, 300));
  _consoleError(...a);
};

// ---------- константы мира ----------
// Маска среза одна на все участки: фиксированный прямоугольник ±15×±10 м,
// в него влезает самый большой газон (26×18). Меняется только SDF кромки в шейдере.
// Маска среза — своя на каждый участок: прямоугольник вокруг газонов с запасом.
// Плотность до 64 px/м, но не больше MASK_BUDGET пикселей (стадион получает ~20 px/м).
const MASK_PPM_MAX = 64;
const MASK_BUDGET = 4.5e6;
const MASK_MARGIN = 1.6;                 // м вокруг газонов: нож и манекен не выходят за край маски
const mask = { minX: -18, minZ: -16, maxZ: 16, sizeX: 36, sizeZ: 32, ppm: 64, W: 2304, H: 2048 };
const TALL_H = 0.035;                    // высота травы, м
const BLADE_W = 0.56;                    // ширина ножа, м
// вынос ножа: передняя кромка отпечатка (BLADE_OFF + BLADE_W/2) должна оставаться
// под декой (её передний край на +0.37), иначе срез выступает кругом впереди машинки
const BLADE_OFF = 0.07;
let MAX_SPEED = 1.3, REV_SPEED = -0.6;   // спокойный шаг с косилкой (~4.7 км/ч)
const TURN_RATE = 1.3;                   // рад/с на полном ходу
const GUIDE_SPACING = BLADE_W - 0.04;    // соседние проходы перекрываются на 4 см или больше
const GUIDE_ANGLE = Math.PI / 18;        // подхват в пределах 10° от прямого курса
const GUIDE_RELEASE = 0.18;              // короткая пауза после ручного поворота
// Двигатель: пока он заглушён, косилка не едет и нож не режет (только стоит).
// Пуск занимает ENGINE_CRANK секунд — на это время тоже нет тяги и среза.
const ENGINE_STARTS_ON = true;
const ENGINE_CRANK = 0.9;                // с, дергуч и раскрутка (F9b: короче пуск)
// полоса мощения между кромкой газона и штакетником: забор отодвинут,
// чтобы у кромки и в углах косилка не упиралась в него
const YARD_PAD = 0.55;
// сколько можно отъехать по плитке/парковке от кромки газона (два корпуса
// косилки) — дальше открывается меню участка
const OFF_LAWN_M = 2.4;
// Нескошенной полосы вдоль забора нет: нож достаёт до самой кромки газона,
// поэтому знаменатель прогресса — весь газон (углы скруглены вылетом ножа).
const BORDER = 0.0;
const BLADE_REACH = BLADE_OFF + BLADE_W / 2;              // 0.35 м вылет ножа
// кромка газона — скруглённый прямоугольник с этим радиусом: ровно та форма,
// которую описывает нож, поэтому в углах не остаётся недосягаемой травы
const GRASS_R = BLADE_REACH;
const LAWN_DROP = 0.045;   // газон лежит ниже плитки — вырез в мощении
// габариты: манекен в 1.02 м позади центра косилки, радиус фигуры 0.30 м
const CHAR_BACK = 1.02, CHAR_R = 0.30;
// коллизии: препятствия отталкивают деку косилки (круг вокруг центра) и человека
// (круг вокруг манекена); радиусы — по габаритам, а не по точке
const DECK_R = 0.32, PERSON_R = 0.25;
// участок с внутренним забором на линии фасада (Small): за ним — декоративный сад
// (константа выше applyPlotMetrics: та вызывается при загрузке модуля)
const INNER_FENCE_PLOT = 'small';
// калитка пригорода: створка открыта внутрь двора на этот угол
const GATE_ANGLE = 70 * Math.PI / 180;

// ---------- участки ----------
const YARD_CATALOG = window.YARD_CATALOG;
const PLOTS = buildYards(YARD_CATALOG);
let plotIndex = 0;
let plot = PLOTS[0];
// величины, зависящие от размера участка (пересчёт в applyPlot)
let LAWN_W, LAWN_D, MOW_HX, MOW_HZ, CTR_HX, CTR_HZ, BLADE_CTR_HX, BLADE_CTR_HZ,
    CHAR_CTR_HX, CHAR_CTR_HZ, YARD_W, YARD_D, FX, FZ, START;
let LAWNS = PLOTS[0].lawns;      // газоны текущего участка
let BOUNDS = null;               // пределы центра косилки внутри забора (усадьба)
let OBSTACLES = [];              // коробки, куда въезжать нельзя (дом)
function applyPlotMetrics() {
  const estate = plot.kind === 'estate' || plot.kind === 'stadium';   // у стадиона те же пределы по забору
  LAWN_W = plot.w; LAWN_D = plot.d; START = plot.start; LAWNS = plot.lawns;
  BOUNDS = estate ? {
    hx: LAWN_W / 2 - 0.55, hz: LAWN_D / 2 - 0.55,      // корпус косилки от забора
    cx: LAWN_W / 2 - 0.55 - CHAR_R, cz: LAWN_D / 2 - 0.55 - CHAR_R,   // и манекен позади
  } : null;
  OBSTACLES = [];
  if (plot.kind === 'stadium') {
    // стадион: езда по траве и бетонной дорожке (apron), дальше трибуны
    const lawn = plot.lawns[0], aw = plot.apron.width;
    const hx = lawn.w / 2 + aw, hz = lawn.d / 2 + aw;
    BOUNDS = { hx, hz, cx: hx - CHAR_R, cz: hz - CHAR_R };
    addStadiumObstacles();
    MOW_HX = LAWN_W / 2 - BORDER; MOW_HZ = LAWN_D / 2 - BORDER;
    CTR_HX = MOW_HX - BLADE_REACH; CTR_HZ = MOW_HZ - BLADE_REACH;
    BLADE_CTR_HX = MOW_HX - BLADE_W / 2; BLADE_CTR_HZ = MOW_HZ - BLADE_W / 2;
    CHAR_CTR_HX = LAWN_W / 2 + YARD_PAD - 0.03 - CHAR_R;
    CHAR_CTR_HZ = LAWN_D / 2 + YARD_PAD - 0.03 - CHAR_R;
    FX = LAWN_W / 2; FZ = LAWN_D / 2;
    YARD_W = LAWN_W; YARD_D = LAWN_D;
    return;
  }
  if (plot.kind === 'suburb') {
    // пригород: периметр участка и посадки — препятствия, пределы езды свои
    BOUNDS = null;
    addSuburbObstacles();
    MOW_HX = LAWN_W / 2 - BORDER; MOW_HZ = LAWN_D / 2 - BORDER;
    CTR_HX = MOW_HX - BLADE_REACH; CTR_HZ = MOW_HZ - BLADE_REACH;
    BLADE_CTR_HX = MOW_HX - BLADE_W / 2; BLADE_CTR_HZ = MOW_HZ - BLADE_W / 2;
    CHAR_CTR_HX = LAWN_W / 2 + YARD_PAD - 0.03 - CHAR_R;
    CHAR_CTR_HZ = LAWN_D / 2 + YARD_PAD - 0.03 - CHAR_R;
    FX = LAWN_W / 2;          // плоскость бокового забора
    FZ = LAWN_D / 2;          // плоскость заднего забора
    YARD_W = LAWN_W; YARD_D = LAWN_D;
    return;
  }
  if (plot.house) OBSTACLES.push({ ...plot.house, pad: 1.15 });
  for (const ga of (plot.garages || [])) OBSTACLES.push({ ...ga, pad: 0.85 });
  if (plot.bbq) OBSTACLES.push({ ...plot.bbq, w: 0.9, d: 0.8, pad: 0.5 });
  if (plot.table) OBSTACLES.push({ ...plot.table, w: 1.5, d: 1.0, pad: 0.5 });
  if (plot.bench) {
    const odd = Math.abs(Math.sin(plot.bench.yaw || 0)) > 0.5;
    OBSTACLES.push({ x: plot.bench.x, z: plot.bench.z, w: odd ? 0.7 : 2.0, d: odd ? 2.0 : 0.7, pad: 0.5 });
  }
  // стволы деревьев тоже не проезжаемы
  for (const [tx, tz] of (plot.trees || [])) OBSTACLES.push({ x: tx, z: tz, w: 0.4, d: 0.4, pad: 0.3 });
  // у трибуны, повёрнутой на 90°, длина идёт по мировой оси z: меняем габариты
  for (const st of (plot.stands || [])) {
    const odd = Math.abs(Math.sin(st.yaw || 0)) > 0.5;
    OBSTACLES.push({ x: st.x, z: st.z, w: odd ? st.d : st.w, d: odd ? st.w : st.d, pad: 0.4 });
  }
  // ворота: непроезжие только штанги (под перекладину и сквозь сетку косилка проходит),
  // иначе сетка перекрывает кромку поля и полоса у ворот остаётся нескошенной
  // ворота стоят за линией поля и препятствием не считаются: иначе штанги
  // сбивают ряд и кладут нескошенную полосу вдоль ворот
  for (const o of (plot.obstacles || [])) OBSTACLES.push({ ...o, pad: 1.15 });
  MOW_HX = LAWN_W / 2 - BORDER; MOW_HZ = LAWN_D / 2 - BORDER;
  CTR_HX = MOW_HX - BLADE_REACH; CTR_HZ = MOW_HZ - BLADE_REACH;
  // непрерывные пределы центра: минимум из вылета ножа и выноса манекена
  BLADE_CTR_HX = MOW_HX - BLADE_W / 2; BLADE_CTR_HZ = MOW_HZ - BLADE_W / 2;
  CHAR_CTR_HX = LAWN_W / 2 + YARD_PAD - 0.03 - CHAR_R;
  CHAR_CTR_HZ = LAWN_D / 2 + YARD_PAD - 0.03 - CHAR_R;
  // у усадьбы забор стоит по краю двора, у дворов — с полосой мощения
  FX = LAWN_W / 2 + (estate ? 0.05 : YARD_PAD);
  FZ = LAWN_D / 2 + (estate ? 0.05 : YARD_PAD);
  YARD_W = estate ? LAWN_W : LAWN_W + 2 * YARD_PAD;
  YARD_D = estate ? LAWN_D : LAWN_D + 2 * YARD_PAD;
}
applyPlotMetrics();

// ---------- заборы и препятствия пригорода ----------
// Отрезки забора в мировых координатах: штакетник по фасаду и бокам, глухой
// деревянный — за домом. Проёмы калиток уже вычтены, открытые створки отдельно.
// внутренний забор: от боковых стен дома до боковых заборов. Калитка 1.2 м — в левом
// пролёте (проехать деке 0.84 м); подъездная дорожка проходит открытым проёмом
// (столбы есть, створок нет), иначе дорожка к задней части упирается в забор
function innerFenceSpans() {
  const P = plot, zf = P.lines.house_front, dr = P.drive;
  const hw = P.house.w / 2, xl = P.house.x - hw, xr = P.house.x + hw;
  const dx0 = dr.x - dr.w / 2, dx1 = dr.x + dr.w / 2;
  // оба прохода закрыты: сплошной штакетник от боковых заборов до стен дома,
  // справа — поперёк подъездной дорожки (сад за домом только для взгляда)
  void dx0; void dx1;
  return {
    z: zf,
    spans: [[-P.w / 2, xl], [xr, P.w / 2]],
    gates: [],
  };
}

function suburbFences() {
  const P = plot, L = P.lines, ff = P.front_fence;
  const gates = [], picket = [], wood = [];
  if (ff) {
    let spans = [[ff.from_x, ff.to_x]];
    for (const gt of (ff.gates || [])) {
      const a = gt.x - gt.w / 2, b = gt.x + gt.w / 2;
      gates.push({ x0: a, x1: b, z: ff.z, open: !!gt.open });
      spans = spans.flatMap(([a0, b0]) => {
        if (b <= a0 || a >= b0) return [[a0, b0]];
        const out = [];
        if (a > a0) out.push([a0, a]);
        if (b < b0) out.push([b, b0]);
        return out;
      });
    }
    for (const [a, b] of spans) picket.push({ x0: a, z0: ff.z, x1: b, z1: ff.z });
  }
  if (P.key === INNER_FENCE_PLOT) {
    const inner = innerFenceSpans();
    for (const [a, b] of inner.spans) picket.push({ x0: a, z0: inner.z, x1: b, z1: inner.z });
    for (const g of inner.gates) gates.push({ x0: g.x0, x1: g.x1, z: inner.z, open: g.open });
  }
  for (const sx of [-P.w / 2, P.w / 2]) {
    picket.push({ x0: sx, z0: L.property, x1: sx, z1: L.house_front });
    wood.push({ x0: sx, z0: L.house_front, x1: sx, z1: -P.d / 2 });
  }
  wood.push({ x0: -P.w / 2, z0: -P.d / 2, x1: P.w / 2, z1: -P.d / 2 });
  // открытые створки: повёрнуты внутрь двора
  const leaves = gates.filter(gt => gt.open).map(gt => ({
    x0: gt.x0, z0: gt.z,
    x1: gt.x0 + Math.cos(GATE_ANGLE) * (gt.x1 - gt.x0),
    z1: gt.z - Math.sin(GATE_ANGLE) * (gt.x1 - gt.x0),
  }));
  return { picket, wood, gates, leaves };
}

// препятствия: дом, три стены гаража, веранда/крыльцо, стволы, кусты, ящик, заборы
function addSuburbObstacles() {
  const P = plot, L = P.lines;
  if (P.house) OBSTACLES.push({ x: P.house.x, z: P.house.z, w: P.house.w, d: P.house.d, pad: 0.35 });
  for (const ga of (P.garages || [])) {
    const t = ga.wall || 0.2;
    OBSTACLES.push({ x: ga.x, z: ga.z - ga.d / 2 + t / 2, w: ga.w, d: t, pad: 0 });   // задняя стена
    OBSTACLES.push({ x: ga.x - ga.w / 2 + t / 2, z: ga.z, w: t, d: ga.d, pad: 0 });   // левая
    OBSTACLES.push({ x: ga.x + ga.w / 2 - t / 2, z: ga.z, w: t, d: ga.d, pad: 0 });   // правая
    // узкая щель между боковой стеной гаража и забором участка (< 1.5 м) — туда
    // косилка не проходит и застревает; закрываем её целиком
    for (const sg of [-1, 1]) {
      const wallX = ga.x + sg * ga.w / 2, fenceX = sg * P.w / 2, gap = Math.abs(fenceX - wallX);
      if (gap > 0.01 && gap < 1.5) {
        OBSTACLES.push({ x: (wallX + fenceX) / 2, z: ga.z, w: gap, d: ga.d, pad: 0 });
      }
    }
  }
  if (P.porch) {
    // веранда и крыльцо — препятствие целиком
    const fp = porchFootprint(P.porch);
    OBSTACLES.push({ x: fp.x, z: fp.z, w: fp.w, d: fp.d, pad: 0 });   // радиус деки добавляет резолв
    if (P.porch.covered) OBSTACLES.push({ ...stepFootprint(P.porch), pad: 0 });
  }
  for (const t of (P.trees || [])) {
    OBSTACLES.push({ circle: true, x: t.x, z: t.z, r: t.trunk + 0.3, pad: 0 });
  }
  for (const b of (P.bushes || [])) {
    OBSTACLES.push({ circle: true, x: b.x, z: b.z, r: b.r, pad: 0 });
  }
  // кусты по кругу островной клумбы и сама клумба-островок (круг)
  for (const b of (P.beds || [])) {
    if (!isIslandBed(b)) continue;
    OBSTACLES.push({ circle: true, x: b.x, z: b.z, r: b.r, pad: 0 });
    for (const ib of islandBushes(b)) OBSTACLES.push({ circle: true, x: ib.x, z: ib.z, r: 0.72 * ib.s, pad: 0 });
  }
  if (P.mailbox) OBSTACLES.push({ x: P.mailbox.x, z: P.mailbox.z, w: 0.4, d: 0.3, pad: 0 });
  const F = suburbFences();
  // полотна штакетника и глухого забора — по осевой линии, радиус деки добавляет резолв
  for (const s of F.picket) {
    OBSTACLES.push({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2,
      w: Math.max(0.15, Math.abs(s.x1 - s.x0)), d: Math.max(0.15, Math.abs(s.z1 - s.z0)), pad: 0 });
  }
  for (const s of F.wood) {
    OBSTACLES.push({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2,
      w: Math.max(0.15, Math.abs(s.x1 - s.x0)), d: Math.max(0.15, Math.abs(s.z1 - s.z0)), pad: 0 });
  }
  const garden = innerGarden();
  if (garden) {
    for (const b of garden.beds) OBSTACLES.push({ x: b.x, z: b.z, w: b.w, d: b.d, pad: 0 });
    for (const b of garden.bushes) OBSTACLES.push({ circle: true, x: b.x, z: b.z, r: b.r, pad: 0 });
    for (const t of garden.trees) OBSTACLES.push({ circle: true, x: t.x, z: t.z, r: t.trunk + 0.3, pad: 0 });
  }
  // столбы калитки и открытые створки: круги вдоль полотна
  for (const gt of F.gates) {
    for (const px of [gt.x0, gt.x1]) OBSTACLES.push({ circle: true, x: px, z: gt.z, r: 0.1, pad: 0 });
  }
  for (const lf of F.leaves) {
    const len = Math.hypot(lf.x1 - lf.x0, lf.z1 - lf.z0), n = Math.max(1, Math.ceil(len / 0.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      OBSTACLES.push({ circle: true, x: lf.x0 + (lf.x1 - lf.x0) * t, z: lf.z0 + (lf.z1 - lf.z0) * t, r: 0.1, pad: 0 });
    }
  }
}

// декоративный сад за внутренним забором Small: грядки (с бортиком), пара кустов и
// деревце; газона нет, его не стригут. Координаты — в зоне за фасадом.
// Грядки сдвинуты к дому и дерево выведено из заднего угла: иначе косилка, прижатая
// к заднему забору, упиралась в грядку и дерево (проход за грядками ~1.3 м)
function innerGarden() {
  if (plot.key !== INNER_FENCE_PLOT) return null;
  return {
    beds: [{ x: -2.5, z: -10.1, w: 2.4, d: 1.0 }, { x: 1.0, z: -10.1, w: 2.4, d: 1.0 }],
    bushes: [{ x: -6.3, z: -9.0, r: 0.6 }, { x: 3.0, z: -11.2, r: 0.55 }],
    trees: [{ x: -4.9, z: -11.0, canopy: 1.3, trunk: 0.14 }],
  };
}

// островная клумба: круг с кустами по кругу (кусты ставит buildSuburb, препятствия — тут)
function isIslandBed(b) { return !!(b.kind && /^island bed/.test(b.kind) && b.r); }
function islandBushes(b) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    out.push({ x: b.x + Math.cos(a) * (b.r - 0.7), z: b.z + Math.sin(a) * (b.r - 0.7), s: 0.62 });
  }
  return out;
}

// препятствия стадиона: трибуны, штанги и задние стойки ворот, рекламные щиты
function addStadiumObstacles() {
  const P = plot, gs = P.goal_spec;
  for (const st of (P.stands || [])) OBSTACLES.push({ x: st.x, z: st.z, w: st.w, d: st.d, pad: 0.3 });
  for (const gl of (P.goals || [])) {
    const side = gl.side || Math.sign(gl.x) || 1;
    const half = gs.inner_w / 2 + gs.post;
    const px = gl.x - side * gs.post * 0.5;                 // ось штанги: задняя кромка на линии
    const bx = gl.x + side * gs.net_depth_bottom;           // задние стойки у земли
    for (const sz of [-1, 1]) {
      OBSTACLES.push({ circle: true, x: px, z: gl.z + sz * half, r: gs.post / 2 + 0.3, pad: 0 });
      OBSTACLES.push({ circle: true, x: bx, z: gl.z + sz * half, r: 0.1 + 0.3, pad: 0 });
    }
  }
  for (const b of stadiumBoardPanels(P)) {
    OBSTACLES.push({ x: b.x, z: b.z, w: Math.max(b.w, 0.18), d: Math.max(b.d, 0.18), pad: 0.05 });
  }
}

// зона меню пригорода: зашёл в прямоугольник — зовём меню участка
function menuZoneAt(x, z) {
  for (const zn of (plot.menu_zones || [])) {
    if (Math.abs(x - zn.x) <= zn.w / 2 && Math.abs(z - zn.z) <= zn.d / 2) return zn;
  }
  return null;
}

// солнце: единый фиксированный источник, ~48° над горизонтом → тень ≈ рост,
// уходит вбок (-x, +z), в силуэте читаются голова, плечи и наклон к ручке
const SUN = new THREE.Vector3(-0.55, 0.72, 0.55).normalize();

// ---------- рендерер / сцена / камера ----------
// stencil:true — буфер трафарета нужен, чтобы тень фигуры ЗАМЕНЯЛА гребёнку
// в перекрытии (без двойного multiply-затемнения), см. fenceShadow/figureShadow
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
const COARSE = matchMedia('(pointer:coarse)').matches;
renderer.setPixelRatio(Math.min(devicePixelRatio, COARSE ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xfdefb1);

let viewHalfH = 5.6;
let camSide = null;   // хук sideCam: вид сбоку для отладки походки
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
// рыскание 45°: обе пары сторон забора видны под равным углом (иначе боковые
// штакетины сжаты в 3-px пунктир внутри зелёной ленты тени); ромб газона как на постере
const CAM_YAW = 45 * Math.PI / 180;
const CAM_OFF = new THREE.Vector3(Math.sin(CAM_YAW) * 8.1, 13, Math.cos(CAM_YAW) * 8.1); // наклон ~32° от вертикали
const grassPixelWorld = { value: 0 };
// Поправка на укорочение земли по вертикали экрана из-за наклона камеры.
const groundTowardCamera = new THREE.Vector2(Math.sin(CAM_YAW), Math.cos(CAM_YAW))
  .multiplyScalar(CAM_OFF.length() / CAM_OFF.y);
const groundScreenRight = new THREE.Vector2(Math.cos(CAM_YAW), -Math.sin(CAM_YAW));
const camTarget = new THREE.Vector3(START.x, 0, START.z);
let camOverride = null;

function layoutCamera() {
  const a = innerWidth / innerHeight;
  camera.left = -viewHalfH * a; camera.right = viewHalfH * a;
  camera.top = viewHalfH; camera.bottom = -viewHalfH;
  camera.updateProjectionMatrix();
  grassPixelWorld.value = 2 * viewHalfH / innerHeight;
}
layoutCamera();

scene.add(new THREE.HemisphereLight(0xfff3d6, 0x4a7a33, 1.15));
const sunLight = new THREE.DirectionalLight(0xffe6b8, 1.6);
sunLight.position.copy(SUN).multiplyScalar(30);
scene.add(sunLight);

// ---------- маска скошенной площади ----------
const maskCanvas = document.createElement('canvas');
maskCanvas.width = mask.W; maskCanvas.height = mask.H;
const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
const maskTex = new THREE.CanvasTexture(maskCanvas);
maskTex.minFilter = THREE.LinearFilter;
maskTex.magFilter = THREE.LinearFilter;
maskTex.generateMipmaps = false;
maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping;

function worldToMask(x, z) { return [(x - mask.minX) * mask.ppm, (z - mask.minZ) * mask.ppm]; }

// Частичная заливка маски в видеокарту: штамп помечает грязный прямоугольник,
// перед рендером уходит только он (texSubImage2D), а не вся маска каждый кадр.
let maskDirty = null;            // [x0, y0, x1, y1] в пикселях canvas
let maskFull = true;             // ждёт полной заливки (three сделает её сам по needsUpdate)
function maskFullUpload() { maskFull = true; maskDirty = null; maskTex.needsUpdate = true; }
function markMaskDirty(x0, y0, x1, y1) {
  if (!maskDirty) maskDirty = [x0, y0, x1, y1];
  else {
    maskDirty[0] = Math.min(maskDirty[0], x0); maskDirty[1] = Math.min(maskDirty[1], y0);
    maskDirty[2] = Math.max(maskDirty[2], x1); maskDirty[3] = Math.max(maskDirty[3], y1);
  }
}
function flushMask() {
  if (maskFull) {
    // полная заливка идёт внутри renderer.render (по needsUpdate) и заберёт всё грязное;
    // когда three её уже сделал — дальше заливаем только изменённые куски
    const tp0 = renderer.properties.get(maskTex);
    if (!(tp0.__webglTexture && tp0.__version === maskTex.version)) { maskDirty = null; return; }
    maskFull = false;
  }
  if (!maskDirty) return;
  const x = Math.max(0, Math.floor(maskDirty[0])), y = Math.max(0, Math.floor(maskDirty[1]));
  const w = Math.min(mask.W, Math.ceil(maskDirty[2])) - x, h = Math.min(mask.H, Math.ceil(maskDirty[3])) - y;
  maskDirty = null;
  if (w <= 0 || h <= 0) return;
  const tp = renderer.properties.get(maskTex);
  if (!tp.__webglTexture) { maskFullUpload(); return; }
  const gl = renderer.getContext();
  const img = mctx.getImageData(x, y, w, h);
  renderer.state.bindTexture(gl.TEXTURE_2D, tp.__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);          // как у CanvasTexture (flipY)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x, mask.H - (y + h), gl.RGBA, gl.UNSIGNED_BYTE, img);
}

// Прямоугольник маски под газоны участка; сетка выровнена на 1/ppm от мирового нуля,
// поэтому пиксели маски совпадают с прежней общей маской (та же выборка травы).
function configureMask(P) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const L of P.lawns) {
    x0 = Math.min(x0, L.x - L.w / 2); x1 = Math.max(x1, L.x + L.w / 2);
    z0 = Math.min(z0, L.z - L.d / 2); z1 = Math.max(z1, L.z + L.d / 2);
  }
  x0 -= MASK_MARGIN; z0 -= MASK_MARGIN; x1 += MASK_MARGIN; z1 += MASK_MARGIN;
  const ppm = Math.max(8, Math.min(MASK_PPM_MAX, Math.floor(Math.sqrt(MASK_BUDGET / ((x1 - x0) * (z1 - z0))))));
  const minX = Math.floor(x0 * ppm) / ppm, minZ = Math.floor(z0 * ppm) / ppm;
  const W = Math.ceil((x1 - minX) * ppm), H = Math.ceil((z1 - minZ) * ppm);
  Object.assign(mask, { minX, minZ, ppm, W, H, sizeX: W / ppm, sizeZ: H / ppm, maxZ: minZ + H / ppm });
  if (maskCanvas.width !== W || maskCanvas.height !== H) {
    maskCanvas.width = W; maskCanvas.height = H;          // сбрасывает и контекст
    maskTex.dispose();                                    // новый размер — новое хранилище текстуры
  }
  // край маски в 2 px не штампуем: за пределами маски шейдер растягивает краевой пиксель
  mctx.restore(); mctx.save();
  mctx.beginPath(); mctx.rect(2, 2, W - 4, H - 4); mctx.clip();
  if (typeof groundUniforms !== 'undefined') {
    groundUniforms.uMaskRect.value.set(mask.minX, mask.maxZ, mask.sizeX, mask.sizeZ);
    groundUniforms.uMaskTexel.value.set(1 / W, 1 / H);
    const old = groundUniforms.uWildflowers.value;
    groundUniforms.uWildflowers.value = makeWildflowerTexture();
    if (old) old.dispose();
  }
}

function makeWildflowerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = mask.W;
  canvas.height = mask.H;
  const ctx = canvas.getContext('2d');

  // Один и тот же разброс при загрузке и после сброса газона.
  let seed = 929;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const groups = [];
  // плотность как у прежней общей маски 36×32 м: 32 группы на 1152 м²
  const maxGroups = Math.max(4, Math.round(mask.sizeX * mask.sizeZ * 32 / 1152));
  for (let attempt = 0; attempt < maxGroups * 3.5 && groups.length < maxGroups; attempt++) {
    const x = mask.minX + 0.8 + random() * (mask.sizeX - 1.6);
    const z = mask.minZ + 0.8 + random() * (mask.sizeZ - 1.6);
    if (groups.some(([gx, gz]) => Math.hypot(x - gx, z - gz) < 1.8)) continue;
    groups.push([x, z]);

    const yellow = random() < 0.26;
    const count = 2 + Math.floor(random() * 3);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const spread = Math.sqrt(random()) * 0.34;
      let [px, py] = worldToMask(x + Math.cos(angle) * spread, z + Math.sin(angle) * spread);
      // цветы рисовались в пикселях маски 64 px/м — при другой плотности масштабируем
      const k = mask.ppm / 64;
      const size = 0.73 + random() * 0.52;
      const lean = (random() - 0.5) * 4.5;
      const stem = 4 + random() * 3;

      ctx.save(); ctx.translate(px, py); ctx.scale(k, k); ctx.translate(-px, -py);
      ctx.strokeStyle = '#68852d';
      ctx.lineWidth = 1.05 * size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px + lean, py + stem);
      ctx.quadraticCurveTo(px + lean * 0.9, py + stem * 0.45, px, py);
      ctx.moveTo(px + lean * 0.7, py + stem * 0.58);
      ctx.lineTo(px + lean * 0.7 + Math.cos(angle) * 2.7, py + stem * 0.30);
      ctx.stroke();

      ctx.fillStyle = yellow ? '#efc849' : '#f6efc7';
      ctx.beginPath();
      for (let petal = 0; petal < 5; petal++) {
        const turn = angle + petal * Math.PI * 2 / 5;
        const cx = px + Math.cos(turn) * 1.42 * size;
        const cy = py + Math.sin(turn) * 1.42 * size;
        ctx.moveTo(cx + 1.04 * size, cy);
        ctx.arc(cx, cy, 1.04 * size, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = yellow ? '#ac7f24' : '#d7a632';
      ctx.beginPath();
      ctx.arc(px, py, 0.85 * size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  return texture;
}

function clearMask() {
  freshCut = 0;
  cuttings?.clear();
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, mask.W, mask.H);
  maskFullUpload();
}
let lastStamp = null;
function stampBlade(x0, z0, x1, z1) {
  lastStamp = { x0, z0, x1, z1 };
  const [a, b] = worldToMask(x0, z0);
  const [c, d] = worldToMask(x1, z1);
  mctx.strokeStyle = '#fff';
  const lw = BLADE_W * mask.ppm;
  mctx.lineWidth = lw;
  mctx.lineCap = 'round';
  mctx.lineJoin = 'round';
  mctx.beginPath();
  mctx.moveTo(a, b);
  mctx.lineTo(c, d);
  mctx.stroke();
  const r = lw / 2 + 2;
  markMaskDirty(Math.min(a, c) - r, Math.min(b, d) - r, Math.max(a, c) + r, Math.max(b, d) + r);
}

// Скошенное по участкам: маска одна, поэтому при смене участка сохраняем
// только прямоугольник вокруг его газонов и возвращаем обратно.
const savedMasks = new Map();   // plotIndex → { canvas, x, y }
let plotApplied = false;        // первый applyPlot при загрузке страницы сохранять нечего

function saveMask(i) {
  // маска своя у каждого участка — сохраняем её целиком вместе с геометрией
  const canvas = document.createElement('canvas');
  canvas.width = mask.W; canvas.height = mask.H;
  canvas.getContext('2d').drawImage(maskCanvas, 0, 0);
  savedMasks.set(i, { canvas, minX: mask.minX, minZ: mask.minZ, ppm: mask.ppm, pct: mowedFraction() });
}

function restoreMask(i) {
  const saved = savedMasks.get(i);
  if (!saved) return;
  if (saved.ppm === mask.ppm && saved.minX === mask.minX && saved.minZ === mask.minZ) {
    mctx.drawImage(saved.canvas, 0, 0);
  } else {
    // геометрия маски поменялась (не должно случаться) — переносим в мировых координатах
    const k = mask.ppm / saved.ppm;
    mctx.drawImage(saved.canvas, (saved.minX - mask.minX) * mask.ppm, (saved.minZ - mask.minZ) * mask.ppm,
      saved.canvas.width * k, saved.canvas.height * k);
  }
  maskFullUpload();
}

// ---------- шейдер газона ----------

// ---------- карта теней: проекция реальной геометрии на землю ----------
// Один фиксированный источник; манекен, косилка и кроны деревьев рендерятся
// в ортографическую карту со стороны солнца, шейдер газона проецирует её обратно.
const SHADOW_RES = 1024;
const shadowRT = new THREE.WebGLRenderTarget(SHADOW_RES, SHADOW_RES);
shadowRT.texture.minFilter = THREE.NearestFilter;
shadowRT.texture.magFilter = THREE.NearestFilter;
shadowRT.texture.generateMipmaps = false;
const shadowCam = new THREE.OrthographicCamera(-9, 9, 7, -7, 1, 90);
// камера тени следует за игроком: тот же 1024² на меньшей площади = чётче край
shadowCam.position.copy(SUN).multiplyScalar(45);
shadowCam.lookAt(0, 0, 0);
shadowCam.updateMatrixWorld();
shadowCam.updateProjectionMatrix();
shadowCam.layers.set(1);          // в карту теней идут только кастеры (слой 1)
// основная камера остаётся на слое 0: кроны деревьев (только слой 1) в кадре не видны
const shOverride = new THREE.MeshBasicMaterial({ color: 0x000000 });
const shadowMat4 = new THREE.Matrix4()
  .multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);

// Одна фактура в мировых координатах для дорожек и открытой подложки.
// Мип-уровни убирают рябь мелкого заполнителя при отдалении камеры.
function makeSurfaceNoise() {
  const size = 256, data = new Uint8Array(size * size);
  let seed = 89173;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const surfaceGLSL = /* glsl */`
  uniform sampler2D uSurfaceNoise;
  float surfaceNoise(vec2 p) { return texture2D(uSurfaceNoise, p / 256.0).r - 0.5; }
  vec3 concreteAt(vec2 p, float shadow) {
    vec2 grid = (p + vec2(0.35, 0.6)) / 1.65;
    vec2 dist = abs(fract(grid + 0.5) - 0.5) * 1.65;
    float aa = max(0.002, max(fwidth(p.x), fwidth(p.y)));
    float joint = 1.0 - smoothstep(0.0, 0.006 + aa, min(dist.x, dist.y));
    float slab = texture2D(uSurfaceNoise, (floor(grid) + 0.5) / 256.0, -10.0).r - 0.5;
    float fleck = surfaceNoise(p * 68.0);
    float tone = 0.032 * slab + 0.029 * surfaceNoise(p * 2.8)
      + 0.022 * surfaceNoise(p * 14.0) + 0.066 * fleck
      - 0.08 * smoothstep(0.32, 0.48, fleck) - 0.095 * joint * min(1.0, 0.018 / aa);
    vec3 base = vec3(217.0, 212.0, 197.0) / 255.0 + tone;
    return base * mix(vec3(1.0), vec3(0.74, 0.77, 0.84), shadow);
  }
`;
const groundUniforms = {
  uSurfaceNoise: { value: makeSurfaceNoise() },
  uSuburb: { value: false },
  uMask: { value: maskTex },
  uMaskRect: { value: new THREE.Vector4(mask.minX, mask.maxZ, mask.sizeX, mask.sizeZ) },  // minX, maxZ, размер
  uMaskTexel: { value: new THREE.Vector2(1 / mask.W, 1 / mask.H) },
  uWildflowers: { value: makeWildflowerTexture() },
  uTallH: { value: TALL_H },
  uLawn: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
  uLawnCount: { value: LAWNS.length },
  // Силуэт совпадает с областью покоса и расчётом прогресса.
  uGrassR: { value: GRASS_R },
  uLawnDrop: { value: LAWN_DROP },
  uGrassPixelWorld: grassPixelWorld,
  uGroundTowardCamera: { value: groundTowardCamera },
  uGroundScreenRight: { value: groundScreenRight },
  uShadow: { value: shadowRT.texture },
  uShadowMat: { value: shadowMat4 },
};

const groundMat = new THREE.ShaderMaterial({
  uniforms: groundUniforms,
  vertexShader: /* glsl */`
    uniform sampler2D uMask;
    uniform vec4 uMaskRect;
    uniform vec2 uMaskTexel;
    uniform float uTallH;
    uniform vec4 uLawn[4];
    uniform int uLawnCount;
    uniform float uGrassR;
    uniform float uLawnDrop;
    varying vec2 vUv;
    varying vec3 vWorld;
    // объединение газонов участка: скруглённые прямоугольники радиусом в вылет
    // ножа — ровно та площадь, которую нож способен достать
    float lawnSDF(vec2 p) {
      float d = 1e6;
      for (int i = 0; i < 4; i++) {
        if (i >= uLawnCount) break;
        vec2 q = abs(p - uLawn[i].xy) - (uLawn[i].zw - uGrassR);
        d = min(d, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uGrassR);
      }
      return d;
    }
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      // маска среза одна на все участки: uv считается от мировой позиции,
      // поэтому плоскость участка может быть любого размера
      vUv = vec2((wp.x - uMaskRect.x) / uMaskRect.z, (uMaskRect.y - wp.z) / uMaskRect.w);
      vec2 tx = uMaskTexel;
      vec2 muv = clamp(vUv, 0.0, 1.0);
      float m = texture2D(uMask, muv).r * 0.36;
      m += texture2D(uMask, muv + vec2(tx.x * 2.0, 0.0)).r * 0.16;
      m += texture2D(uMask, muv - vec2(tx.x * 2.0, 0.0)).r * 0.16;
      m += texture2D(uMask, muv + vec2(0.0, tx.y * 2.0)).r * 0.16;
      m += texture2D(uMask, muv - vec2(0.0, tx.y * 2.0)).r * 0.16;
      // газон лежит НИЖЕ плитки (вырез в мощении), плитка остаётся плоской.
      // Переход широкий (0.13 м), иначе сетка 6.7 см даёт зубчатую кромку
      float inside = 1.0 - smoothstep(-0.13, 0.03, lawnSDF(wp.xz));
      wp.y -= uLawnDrop * inside;
      wp.y += uTallH * (1.0 - smoothstep(0.15, 0.85, m)) * inside;
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D uMask;
    uniform vec4 uMaskRect;
    uniform vec2 uMaskTexel;
    uniform sampler2D uWildflowers;
    uniform sampler2D uShadow;
    uniform mat4 uShadowMat;
    uniform bool uSuburb;
    ${surfaceGLSL}
    uniform vec4 uLawn[4];
    uniform int uLawnCount;
    uniform float uGrassR;
    uniform float uGrassPixelWorld;
    uniform vec2 uGroundTowardCamera;
    uniform vec2 uGroundScreenRight;
    varying vec2 vUv;
    varying vec3 vWorld;

    float hash21(vec2 p) {
      // hash12 (Hoskins): малые множители — без потери точности float на больших координатах
      // (на стадионе ±60 м прежний хэш вырождался в повторяющийся узор, «тайлы»)
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    float grassNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), f.x),
        mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }
    float grassDensity(vec2 world) {
      // Крупный рисунок задаёт плотность мелких вкраплений.
      // У сгущений нет собственной границы: к краям вкрапления редеют.
      vec2 p = mat2(0.94, -0.34, 0.34, 0.94) * world;
      float field = 0.64 * grassNoise(p * vec2(0.56, 0.81) + vec2(5.3, 2.7))
                  + 0.36 * grassNoise(p * vec2(1.9, 2.6) + vec2(9.1, 4.7));
      float density = smoothstep(0.52, 0.81, field);

      vec2 detail = p * vec2(19.0, 31.0);
      float grain = grassNoise(detail + vec2(2.9, 7.3));
      float threshold = mix(0.91, 0.56, density);
      float edge = clamp(fwidth(grain), 0.03, 0.20);
      float stipple = smoothstep(threshold - edge, threshold + edge, grain);
      float resolved = 1.0 - smoothstep(0.40, 0.95, length(fwidth(detail)));
      return mix(density * 0.40, stipple, resolved) * density;
    }
    float maskAt(vec2 uv) {
      vec2 tx = uMaskTexel;
      float s = texture2D(uMask, uv).r * 0.4;
      s += texture2D(uMask, uv + vec2(tx.x, 0.0)).r * 0.15;
      s += texture2D(uMask, uv - vec2(tx.x, 0.0)).r * 0.15;
      s += texture2D(uMask, uv + vec2(0.0, tx.y)).r * 0.15;
      s += texture2D(uMask, uv - vec2(0.0, tx.y)).r * 0.15;
      return s;
    }
    float mowAt(vec2 uv) {
      return smoothstep(0.45, 0.55, maskAt(uv));
    }
    float fringeAt(vec2 uv, vec2 world, float mowed) {
      if (mowed >= 0.5) return 0.0;

      // Дальний край: под травинкой, по направлению к камере, должен быть покос.
      // UV земли переворачивает Z, поэтому шаг в её осях имеет обратный знак по V.
      vec2 down = uGroundTowardCamera * uGrassPixelWorld;
      vec2 downUv = down / vec2(uMaskRect.z, -uMaskRect.w);
      float bottom = 4.5;
      vec2 below = uv + downUv * bottom;
      if (any(lessThan(below, vec2(0.0))) || any(greaterThan(below, vec2(1.0)))) return 0.0;
      if (texture2D(uMask, below).r < 0.5) return 0.0;

      float top = 0.0;
      for (int i = 0; i < 4; i++) {
        float mid = 0.5 * (top + bottom);
        if (texture2D(uMask, uv + downUv * mid).r < 0.5) top = mid;
        else bottom = mid;
      }
      float aboveRoot = 0.5 * (top + bottom);
      vec2 root = world + down * aboveRoot;

      // Случайный разброс закреплён в мире. Шумом по поверхности собираем
      // травинки в короткие пучки и оставляем просветы между ними.
      const float spacing = 0.037;
      float lane = dot(world, uGroundScreenRight) / spacing;
      float id = floor(lane);
      float chance = hash21(vec2(id, 5.7));
      float clump = smoothstep(0.36, 0.67, grassNoise(root * 4.3 + vec2(7.1, 2.2)));
      if (chance > mix(0.03, 0.98, clump * clump)) return 0.0;

      float height = mix(2.0, 4.0, hash21(vec2(id, 17.4)));
      float t = clamp(aboveRoot / height, 0.0, 1.0);
      float center = mix(0.31, 0.69, hash21(vec2(id, 37.2)));
      float bend = (hash21(vec2(id, 9.8)) - 0.5) * 1.70 * t * t;
      float dx = (fract(lane) - center) * spacing / uGrassPixelWorld - bend;
      float taper = mix(0.65, 0.23, t);
      float stroke = 1.0 - smoothstep(max(0.0, taper - 0.30), taper + 0.30, abs(dx));
      return stroke * (1.0 - smoothstep(height - 0.45, height + 0.30, aboveRoot));
    }
    // кромка газонов: объединение скруглённых прямоугольников (за их пределами — плитка)
    float grassSDF(vec2 p) {
      float d = 1e6;
      for (int i = 0; i < 4; i++) {
        if (i >= uLawnCount) break;
        vec2 q = abs(p - uLawn[i].xy) - (uLawn[i].zw - uGrassR);
        d = min(d, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uGrassR);
      }
      return d;
    }
    void main() {
      vec2 muv = clamp(vUv, 0.0, 1.0);
      // Две базовые плашки с общим рисунком плотности, который ослабевает после покоса.
      float mowed = mowAt(muv);
      vec3 tall = vec3(0.573, 0.682, 0.180);   // #92ae2e
      vec3 cut  = vec3(0.714, 0.812, 0.204);   // #b6cf34
      vec3 col = mix(tall, cut, mowed);
      float density = grassDensity(vWorld.xz);
      // вкрапления — участки более густой травы: контраст на треть ниже прежнего,
      // на покосе исчезают целиком (1.0 - mowed), размер и распределение не менялись
      col -= vec3(0.086, 0.072, 0.009) * density * (1.0 - mowed);

      // жёсткая одноцветная тень из карты проекции геометрии (1 tap, без PCF)
      vec4 sp = uShadowMat * vec4(vWorld, 1.0);
      vec2 suv = sp.xy * 0.5 + 0.5;
      float sh = 0.0;
      if (suv.x > 0.002 && suv.x < 0.998 && suv.y > 0.002 && suv.y < 0.998) {
        sh = 1.0 - texture2D(uShadow, suv).r;
      }
      col = mix(col, vec3(0.161, 0.467, 0.173), sh);   // #29772c
      col *= 1.0 - vec3(0.32, 0.25, 0.34) * fringeAt(muv, vWorld.xz, mowed);

      vec4 flowers = texture2D(uWildflowers, muv);
      vec3 flowerLight = mix(vec3(1.0), vec3(0.49, 0.62, 0.42), sh);
      col += (flowers.rgb * flowerLight - col * flowers.a) * (1.0 - mowed);

      // мощение: та же кремовая плитка, что на тротуаре вне забора
      vec3 pave = vec3(0.992, 0.941, 0.694);           // #fdefb1
      vec2 tile = abs(fract(vWorld.xz / vec2(1.05, 0.72)) - 0.5);
      float seam = smoothstep(0.47, 0.50, max(tile.x, tile.y));
      pave = mix(pave, vec3(0.906, 0.847, 0.584), seam * 0.6);
      pave = mix(pave, vec3(0.357, 0.588, 0.525), sh); // бирюзовая тень #5b9686
      float dg = grassSDF(vWorld.xz);
      float aa = max(fwidth(dg) * 0.62, 0.004);
      float cov = 1.0 - smoothstep(-aa, aa, dg);

      // печатное зерно: мелкое world-space зерно на ВСЕЙ траве (скошенной и нет),
      // стабильно при движении камеры; плюс едва заметный экранный шум печати
      float printGrain = grassNoise(vWorld.xz * 70.0 + vec2(1.7, 9.2));
      col += (printGrain - 0.5) * 0.055;
      col += (hash21(gl_FragCoord.xy) - 0.5) * 0.02;
      // Углы скруглённого газона продолжают материал прилегающей дорожки.
      if (uSuburb) pave = concreteAt(vWorld.xz, sh);
      col = mix(pave, col, cov);

      gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
      #include <colorspace_fragment>
    }`,
});

// плоскость двора (газон + полоса мощения) пересобирается под размер участка
let ground = null;
function buildGround() {
  if (ground) { scene.remove(ground); ground.geometry.dispose(); }
  const geo = new THREE.PlaneGeometry(YARD_W, YARD_D, 520, 380);
  geo.rotateX(-Math.PI / 2);
  ground = new THREE.Mesh(geo, groundMat);
  ground.frustumCulled = false;
  scene.add(ground);
}

// ---------- материалы ----------
// двухступенчатый cel-shading (плашечный постер)
const gradTex = new THREE.DataTexture(new Uint8Array([120, 255]), 2, 1, THREE.RedFormat);
gradTex.minFilter = gradTex.magFilter = THREE.NearestFilter;
gradTex.needsUpdate = true;
const toon = hex => new THREE.MeshToonMaterial({ color: hex, gradientMap: gradTex });
const matShirt = toon(0xfcb715);
const matPants = toon(0xfef4b9);
const matSkin = toon(0xecc485);
const matInk = toon(0x101407);
const matRed = toon(0xcf472a);
const matRedDark = toon(0xb03a22);
const matWhite = toon(0xfef4b9);
const matFence = toon(0xfbf8ee);   // освещённая грань почти белая, теневая заметно темнее (F9a)
// чёрный контур: inverted hull, выдавливание по нормали В МИРОВЫХ единицах
// (локальное выдавливание съедается масштабом конечностей)
const matOutline = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: /* glsl */`
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      wp.xyz += normalize(mat3(modelMatrix) * normal) * 0.012;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    void main() {
      gl_FragColor = vec4(pow(vec3(0.063, 0.078, 0.027), vec3(2.2)), 1.0);
      #include <colorspace_fragment>
    }`,
});
function outlined(mesh) { mesh.add(new THREE.Mesh(mesh.geometry, matOutline)); return mesh; }
// контур для InstancedMesh: тот же приём, но через instanceMatrix
const matOutlineInst = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: /* glsl */`
    void main() {
      mat4 im = modelMatrix * instanceMatrix;
      vec4 wp = im * vec4(position, 1.0);
      wp.xyz += normalize(mat3(im) * normal) * 0.012;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    void main() {
      gl_FragColor = vec4(pow(vec3(0.063, 0.078, 0.027), vec3(2.2)), 1.0);
      #include <colorspace_fragment>
    }`,
});

function roundedBoxGeo(w, h, d, r) {
  const shape = new THREE.Shape();
  const x = w / 2 - r, y = d / 2 - r;
  shape.absarc(x, y, r, 0, Math.PI / 2);
  shape.absarc(-x, y, r, Math.PI / 2, Math.PI);
  shape.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  shape.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: h - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r,
    bevelSegments: 3, curveSegments: 8,
  });
  g.rotateX(Math.PI / 2); // shape XY → горизонталь, выдавливание вниз
  g.translate(0, h / 2 - r, 0);
  return g;
}

// ---------- косилка ----------
const mowerRoot = new THREE.Group();
scene.add(mowerRoot);

// Тонкое зерно эмали на корпусе и крышке.
const enamel = printTexture(ctx => {
  ctx.fillStyle = '#fffaf3';
  ctx.fillRect(0, 0, 128, 128);
  seedNoise(ctx, 4200, 'rgba(90,40,18,0.12)', 0.5, 1.5);
}, 1.7, 1.7);
matRed.map = matRedDark.map = enamel;
const deck = new THREE.Mesh(roundedBoxGeo(0.56, 0.17, 0.74, 0.06), matRed);
deck.position.y = 0.16;
mowerRoot.add(outlined(deck));
const deckTop = new THREE.Mesh(roundedBoxGeo(0.44, 0.06, 0.56, 0.05), matRedDark);
deckTop.position.y = 0.255;
mowerRoot.add(outlined(deckTop));
const underside = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.66), matInk);
underside.position.y = 0.095;
mowerRoot.add(outlined(underside));
// чёрный цилиндрический двигатель, как на постере
// Вентиляционные прорези напечатаны на крышке двигателя.
const engineMetal = toon(0x393a2d);
engineMetal.map = printTexture(ctx => {
  ctx.translate(64, 64);
  ctx.strokeStyle = '#292a21';
  ctx.lineWidth = 8;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(36, 0); ctx.lineTo(53, 3);
    ctx.stroke();
    ctx.rotate(Math.PI / 6);
  }
});
const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.15, 20), engineMetal);
// Боковина остаётся однотонной, без повторения радиального рисунка.
for (const group of engine.geometry.groups) {
  if (group.materialIndex === 1) continue;
  const { index, attributes } = engine.geometry;
  for (let i = group.start; i < group.start + group.count; i++) {
    attributes.uv.setXY(index.getX(i), 0.5, 0.5);
  }
}
engine.position.set(0, 0.33, -0.10);
mowerRoot.add(outlined(engine));
// Small, high contrast service details keep the mower legible from the game camera.
const engineCap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.012, 12), matRed);
engineCap.position.set(0, 0.410, -0.10);
mowerRoot.add(outlined(engineCap));
const engineBadge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.035, 0.012), matWhite);
engineBadge.position.set(0, 0.34, 0.015);
mowerRoot.add(engineBadge);
const deckStripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.008, 0.19), matWhite);
deckStripe.position.set(0, 0.289, 0.143);
mowerRoot.add(deckStripe);

const wheelGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.055, 16);
wheelGeo.rotateZ(Math.PI / 2);
const wheels = [];
for (const [wx, wz] of [[-0.315, -0.24], [0.315, -0.24], [-0.315, 0.24], [0.315, 0.24]]) {
  const w = new THREE.Mesh(wheelGeo, matWhite);
  w.position.set(wx, 0.095, wz);
  mowerRoot.add(outlined(w)); wheels.push(w);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 10), matInk);
  hub.rotation.z = Math.PI / 2;
  hub.position.set(wx, 0.095, wz);
  mowerRoot.add(hub);
}

function tubeBetween(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}
const gripL = new THREE.Vector3(-0.20, 0.95, -0.68);
const gripR = new THREE.Vector3(0.20, 0.95, -0.68);
mowerRoot.add(outlined(tubeBetween(new THREE.Vector3(-0.20, 0.26, -0.30), gripL, 0.022, matInk)));
mowerRoot.add(outlined(tubeBetween(new THREE.Vector3(0.20, 0.26, -0.30), gripR, 0.022, matInk)));
mowerRoot.add(outlined(tubeBetween(new THREE.Vector3(-0.24, 0.95, -0.68), new THREE.Vector3(0.24, 0.95, -0.68), 0.02, matInk)));
for (const gx of [-0.20, 0.20]) {
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.13, 10), matInk);
  grip.rotation.z = Math.PI / 2;
  grip.position.set(gx, 0.95, -0.68);
  mowerRoot.add(grip);
}

// ---------- манекен ----------
const charGroup = new THREE.Group();
charGroup.position.set(0, 0, -1.02);
mowerRoot.add(charGroup);

function ball(r, sx = 1, sy = 1, sz = 1, mat = matPants) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), mat);
  m.scale.set(sx, sy, sz);
  return outlined(m);
}
function capsule(r, len, mat = matPants) {
  return outlined(new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat));
}

const pelvis = ball(0.15, 1.15, 0.75, 0.95); pelvis.position.set(0, 0.92, 0);
// верх тела — отдельная группа с опорой на высоте таза: таз качается, верх
// гасит его крен/поворот, голова стабилизируется отдельно (F8)
const upper = new THREE.Group();
upper.position.set(0, 0.92, 0);
charGroup.add(upper);
const torso = capsule(0.155, 0.30, matShirt); torso.position.set(0, 0.26, 0.02); torso.rotation.x = 0.12;
const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.09, 12), matSkin);
neck.position.set(0, 0.50, 0.05);
const headGroup = new THREE.Group();
headGroup.position.set(0, 0.48, 0);          // основание шеи: 1.40 − 0.92
upper.add(headGroup);
const head = ball(0.115, 0.95, 1.05, 1.0, matSkin); head.position.set(0, 0.16, 0.07);
// шапка тёмных волос: сфера чуть больше головы, сдвинута вверх-назад, лицо остаётся skin
const hair = ball(0.121, 1.0, 0.85, 1.0, matInk); hair.position.set(0, 0.20, 0.045);
headGroup.add(head, hair);
// Tiny facial marks on the forward side make the head direction readable overhead.
const eyeGeo = new THREE.SphereGeometry(0.012, 8, 6);
for (const ex of [-0.038, 0.038]) {
  const eye = new THREE.Mesh(eyeGeo, matInk);
  eye.position.set(ex, 0.145, 0.174);
  headGroup.add(eye);
}
const nose = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), matSkin);
nose.position.set(0, 0.12, 0.183);
headGroup.add(nose);
upper.add(torso, outlined(neck));

// плечевые шары утоплены в торс (радиус торса 0.155): центр на ±0.14,
// наружу выступает лишь шапка плеча. БЕЗ обводки: контурный шар читался
// как отдельный шарик на палке; теперь плечо сливается с силуэтом торса
const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), matShirt);
shoulderL.position.set(-0.14, 0.43, 0.03);
const shoulderR = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), matShirt);
shoulderR.position.set(0.14, 0.43, 0.03);
upper.add(shoulderL, shoulderR);
charGroup.add(pelvis);

// ноги: бедро (группа у таза) → колено → голень → стопа
function buildLeg(side) {
  const hip = new THREE.Group();
  hip.position.set(0.095 * side, 0.88, 0);
  const hipBall = ball(0.085); hip.add(hipBall);
  // звенья под 2-bone IK: бедро→колено 0.46, колено→лодыжка 0.42, лодыжка→подошва 0.03
  const thigh = capsule(0.065, 0.34); thigh.position.y = -0.23; hip.add(thigh);
  const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
  knee.add(ball(0.07));
  const shin = capsule(0.055, 0.32); shin.position.y = -0.21; knee.add(shin);
  const foot = new THREE.Mesh(roundedBoxGeo(0.09, 0.06, 0.21, 0.025), matInk);
  foot.position.set(0, -0.42, 0.05); knee.add(outlined(foot));
  charGroup.add(hip);
  return { hip, knee, foot };
}
const legL = buildLeg(-1), legR = buildLeg(1);

// руки: 2-bone IK плечо→локоть→кисть с ФИКСИРОВАННЫМИ длинами звеньев;
// кисть всегда на грипе, недосягаемость разруливается сдвигом фигуры (ensureArmReach)
const upperArmL = capsule(0.055, 0.24, matShirt), foreArmL = capsule(0.05, 0.22, matShirt);
const upperArmR = capsule(0.055, 0.24, matShirt), foreArmR = capsule(0.05, 0.22, matShirt);
const elbowL = ball(0.06, 1, 1, 1, matShirt), elbowR = ball(0.06, 1, 1, 1, matShirt);
const handL = ball(0.065, 0.9, 1.1, 0.9, matSkin), handR = ball(0.065, 0.9, 1.1, 0.9, matSkin);
charGroup.add(upperArmL, foreArmL, elbowL, handL, upperArmR, foreArmR, elbowR, handR);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
function placeLimb(mesh, a, b, nominal) {
  _d.subVectors(b, a);
  const len = _d.length();
  mesh.position.copy(a).addScaledVector(_d, 0.5);
  mesh.scale.set(1, len / nominal, 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _d.normalize());
}
const ARM_U = 0.34, ARM_F = 0.32;      // фиксированные звенья: плечо→локоть, локоть→кисть
const _ap = new THREE.Vector3(), _ae = new THREE.Vector3();
const _tmpW = new THREE.Vector3();
function buildArm(side, upperArm, foreArm, elbow, hand, shoulder, grip) {
  // в локальных координатах манекена; grip задан в координатах косилки
  // плечо теперь внутри upper — берём его реальную мировую позицию
  shoulder.getWorldPosition(_a);
  charGroup.worldToLocal(_a);
  // грип из координат косилки в координаты манекена с учётом поворота фигуры
  const gy = charGroup.rotation.y, cg = Math.cos(gy), sg = Math.sin(gy);
  const gx = grip.x - charGroup.position.x, gz = grip.z - charGroup.position.z;
  _b.set(gx * cg - gz * sg, grip.y - charGroup.position.y, gx * sg + gz * cg);
  // 2-bone IK: длины звеньев не меняются, локоть по полюсу сгиба наружу-вниз-назад
  _d.subVectors(_b, _a);
  const d = THREE.MathUtils.clamp(_d.length(), Math.abs(ARM_U - ARM_F) + 1e-4, ARM_U + ARM_F - 1e-4);
  _d.normalize();
  const a = (ARM_U * ARM_U - ARM_F * ARM_F + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(ARM_U * ARM_U - a * a, 0));
  _ap.set(side, -0.45, -0.55).addScaledVector(_d, -_ap.dot(_d));
  if (_ap.lengthSq() < 1e-8) _ap.set(side, 0, 0);
  _ap.normalize();
  _ae.copy(_a).addScaledVector(_d, a).addScaledVector(_ap, h);
  elbow.position.copy(_ae);
  hand.position.copy(_b);              // кисть точно на грипе
  placeLimb(upperArm, _a, _ae, ARM_U); // scale = 1: звено номинальной длины
  placeLimb(foreArm, _ae, _b, ARM_F);
}
// досягаемость: если грип дальше ARM_U+ARM_F, сдвигаем фигуру к грипу
// (мировой сдвиг → локальные координаты косилки) и перерешаем IK ног —
// звенья рук не растягиваются никогда
const _rs = new THREE.Vector3(), _rg = new THREE.Vector3(), _rd = new THREE.Vector3();
function ensureArmReach() {
  const reach = ARM_U + ARM_F;
  let over = 0;
  for (const [sh, gr] of [[shoulderL, gripL], [shoulderR, gripR]]) {
    sh.getWorldPosition(_rs);
    _rg.copy(gr); mowerRoot.localToWorld(_rg);
    const D = _rs.distanceTo(_rg);
    if (D - reach > over) { over = D - reach; _rd.subVectors(_rg, _rs).normalize(); }
  }
  if (over > 0) {
    const c = Math.cos(state.heading), s = Math.sin(state.heading), k = over;
    charGroup.position.x += (_rd.x * c - _rd.z * s) * k;
    charGroup.position.y += _rd.y * k;
    charGroup.position.z += (_rd.x * s + _rd.z * c) * k;
    charGroup.updateMatrixWorld(true);
    solveLegIK(legL, -1, gait.feet[0].visual);
    solveLegIK(legR, 1, gait.feet[1].visual);
  }
}

// ---------- поза фигуры: походка stance/swing и разворот на месте ----------
// Разворот на месте крутит heading самой косилки (позиция не меняется).
// Фигура всегда позади рукоятки (CHAR_BACK по heading) и в мире идёт по дуге
// радиуса CHAR_BACK вокруг центра косилки; руки остаются на грипе.
const PIVOT_RATE = 1.0;                // рад/с разворота косилки на месте (F12: на треть быстрее)
const PIVOT_OFF = 0;                   // точка разворота позади центра косилки, м
const HIP_Y = 0.88;                    // высота бедра в локальных координатах фигуры
const THIGH_L = 0.46, SHIN_L = 0.42;   // звенья IK: бедро→колено, колено→лодыжка
const LEG_REACH = THIGH_L + SHIN_L;
const ANKLE_H = 0.03, ANKLE_OFF = 0.05; // лодыжка выше подошвы и позади центра стопы
const HIP_BASE = 0.90;                 // высота бедра стоя (лёгкий естественный сгиб)
// хорда бедро→лодыжка ограничена 98.5% досягаемости: опорное колено всегда
// согнуто ~20°, а не выпрямлено в струну (100%) и не поджато (90% = присед)
const HIP_REACH = LEG_REACH * 0.985;
const HIP_DROP_MAX = 0.03;
const CLIP_FWD = 0.09;                 // сдвиг шага клипа вперёд, м             // предел проседания таза в шаге, м
const FOOT_HALF = 0.11;                // от лодыжки до носка/пятки для переката, м
// idle relax: после паузы IDLE_DELAY обе стопы идут под бёдра с ограниченной
// скоростью (без телепорта), носки доворачиваются к pose.angle, торс вертикален
const IDLE_DELAY = 0.15;               // пауза покоя перед началом relax, с
const IDLE_SPEED = 1.0;                // м/с — предел скорости стоп по XZ
const IDLE_VY = 0.45;                  // м/с — предел опускания подошвы
const IDLE_YAW_RATE = 6.0;             // рад/с — доворот носков к курсу фигуры
const IDLE_AHEAD = 0.02;               // вынос стоп вперёд от бедра, м

const pose = {
  mode: 'follow',                      // фигура всегда позади рукоятки
  beta: 0,                             // совместимость с хуком gait (орбиты больше нет)
  localX: 0, localZ: -CHAR_BACK,       // позиция фигуры в координатах косилки
  angle: START.heading,                // мировой рыск фигуры (отдельно от heading)
};

function normAngle(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function smooth01(t) { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); }
// длина шага согласована со скоростью; на повороте шаги короче (разворот стоп)
function stepLenFor(v, yawRate) {
  return THREE.MathUtils.clamp(0.30 + 0.15 * v, 0.28, 0.56)
       * THREE.MathUtils.clamp(1 - 0.22 * Math.abs(yawRate), 0.5, 1);
}
function charWorldXZ() {
  const h = state.heading, c = Math.cos(h), s = Math.sin(h);
  return [state.x + pose.localX * c + pose.localZ * s,
          state.z - pose.localX * s + pose.localZ * c];
}
function hipWorldXZ(side) {
  const [cx, cz] = charWorldXZ();
  const a = pose.angle + gait.twist;             // таз повёрнут вместе с торсом
  const c = Math.cos(a), s = Math.sin(a);
  return [cx + 0.095 * side * c, cz - 0.095 * side * s];
}

// походка: опорная стопа фиксирована в мире (y=0, XZ не скользит), маховая
// идёт по дуге; фаза набегает от пути фигуры, полуцикл = один шаг длиной L
const gait = {
  phase: 0, steps: 0, L: 0.5, charSpeed: 0, yawRate: 0, dv: 0, side: 0,
  settle: 1, settled: true, lastDist: 0, inited: false,
  idleTime: 0, relaxing: false, relaxT: 0,
  dir: new THREE.Vector3(Math.sin(START.heading), 0, Math.cos(START.heading)),
  prev: new THREE.Vector3(), prevAngle: START.heading,
  feet: [0, 1].map(() => ({
    sole: new THREE.Vector3(), yaw: START.heading, mode: 'stance',
    from: new THREE.Vector3(), fromYaw: START.heading,
  })),
};

function reinitGait() {
  // Снимок перехода и приставной шаг содержат мировые координаты старого участка.
  updatePose(0);
  resetClip();
  shuffle.idx = -1;
  gait.lastDist = state.distance;
  gait.side = 0; gait.dv = 0; gait.twist = 0;
  const [cx, cz] = charWorldXZ();
  gait.phase = 0; gait.steps = 0; gait.L = 0.5;
  gait.settle = 1; gait.settled = true; gait.charSpeed = 0; gait.yawRate = 0;
  gait.idleTime = 0; gait.relaxing = false; gait.relaxT = 0;
  gait.dir.set(Math.sin(pose.angle), 0, Math.cos(pose.angle));
  gait.prev.set(cx, 0, cz); gait.prevAngle = pose.angle;
  for (const side of [-1, 1]) {
    const f = gait.feet[side < 0 ? 0 : 1];
    const [hx, hz] = hipWorldXZ(side);
    const ahead = side < 0 ? 0.06 : -0.06;
    f.sole.set(hx + gait.dir.x * ahead, 0, hz + gait.dir.z * ahead);
    f.yaw = pose.angle; f.mode = side < 0 ? 'stance' : 'swing';
    f.from.copy(f.sole); f.fromYaw = f.yaw;
  }
  gait.inited = true;
  gait.visualBob = 0; gait.visualHip = null;
  for (const f of gait.feet) {
    f.lift = null;
    f.mid = f.sole.clone();
    f.visual = { sole: f.sole.clone(), yaw: f.yaw };
  }
}
// сброс/телепорт: стопы не должны тянуться из старых мировых точек
function gaitGuard() {
  if (!gait.inited) reinitGait();
  else if (state.distance === 0 && state.speed === 0 && gait.lastDist !== 0) reinitGait();
}

function updatePose(dt) {
  // фигура жёстко позади рукоятки: разворот косилки (в т.ч. на месте) несёт
  // её по дуге вокруг центра; походку ведёт updateGait по мировому пути фигуры
  pose.localX = 0; pose.localZ = -CHAR_BACK; pose.angle = state.heading;
}

const _gv = new THREE.Vector3(), _gt = new THREE.Vector3();
// ── Походка из готовых CC0-клипов (Quaternius UAL2, assets/motion/clips.json) ──
// Траектории извлечены офлайн (FK по rest-позе GLB): стопа относительно бедра
// в системе таза, высота подошвы и yaw. Опорная стопа, как и в процедурной
// ветке, фиксируется в мире; маховая дуга, темп и точка посадки — из клипа.
// Пока clips.json не загружен (или fetch упал) — процедурный фолбэк ниже.
const CLIP = { data: null, gen: null, snap: null, blend: 1, bob: 0, status: 'loading', error: null };
fetch(new URL('assets/motion/clips.json', import.meta.url))
  .then(r => { if (!r.ok) throw new Error(`clips.json HTTP ${r.status}`); return r.json(); })
  .then(j => {
    if (!j?.clips?.walk_fwd_loop || !j?.clips?.walk_bwd_loop) throw new Error('clips.json is missing walk clips');
    CLIP.data = j.clips; CLIP.status = 'ready';
    if (MOTION_LAB) window.__READY = true;
  })
  .catch(e => {
    CLIP.data = null; CLIP.status = 'error'; CLIP.error = String(e?.message || e);
    if (MOTION_LAB) window.__READY = true;
  });

function resetClip() {
  CLIP.gen = null; CLIP.snap = null; CLIP.blend = 1; CLIP.bob = 0;
}

function clipSample(clip, t) {
  const fr = clip.frames, dur = clip.dur;
  let u = t % dur; if (u < 0) u += dur;
  let i = 0;
  while (i < fr.length - 2 && fr[i + 1].t < u) i++;
  const a = fr[i], b = fr[i + 1];
  const f = THREE.MathUtils.clamp((u - a.t) / ((b.t - a.t) || 1), 0, 1);
  const L = (x, y) => x + (y - x) * f;
  const LA = (x, y) => x + normAngle(y - x) * f;   // yaw по короткой дуге
  const py = L(a.pelvis[3], b.pelvis[3]);
  const ca = Math.cos(-py), sa = Math.sin(-py);
  const out = { bob: L(a.pelvis[1], b.pelvis[1]) - clip.pelvisRestY, feet: [] };
  for (const s of ['l', 'r']) {
    const A = a['foot_' + s], B = b['foot_' + s];
    const TA = a['thigh_' + s], TB = b['thigh_' + s];
    const dx = L(A[0], B[0]) - L(TA[0], TB[0]);
    const dz = L(A[2], B[2]) - L(TA[1], TB[1]);
    out.feet.push({
      bx: ca * dx + sa * dz, bz: -sa * dx + ca * dz,
      sole: L(A[1], B[1]) - clip.ankleRest,
      // rest-ориентация кости стопы развёрнута на π относительно таза —
      // без вычета носки смотрят назад (по clips.json yawRel ≈ ±3.13).
      // Кламп ±0.35 рад: собственный разворот стопы в клипе доходит до ±0.8
      // (задний ход, мах) — визуально «ступня на 90 градусов» относительно тела.
      yawRel: THREE.MathUtils.clamp(normAngle(LA(A[3], B[3]) - py - Math.PI), -0.35, 0.35),
    });
  }
  return out;
}

function clipGait(dt, v, yawRate) {
  gait.pivotOn = state.speed === 0 && Math.abs(yawRate) > 0.4;
  // назад — клип заднего хода (направление зашито в клип, стопы в системе
  // корпуса); вперёд и дуга разворота — клип переднего хода в системе курса
  const back = state.speed < -0.02 || (state.speed <= 0 && CLIP.gen?.name === 'walk_bwd_loop');   // v — модуль скорости фигуры, знак даёт state.speed
  const clipName = back ? 'walk_bwd_loop' : 'walk_fwd_loop';
  const clip = CLIP.data[clipName];
  const native = Math.hypot(clip.travel[0], clip.travel[1]);   // перенос за цикл (2 шага)
  const kL = THREE.MathUtils.clamp(stepLenFor(v, yawRate) / (native / 2), 0.45, 1.15);
  const kY = THREE.MathUtils.clamp(kL, 0.6, 1) * 0.55;   // подъём стопы: клип UAL2 шагает высоко (0.26 м), гасим до бытовой походки
  const rate = Math.abs(v) / (native * kL);                    // циклов/с = скорость фигуры
  if (!CLIP.gen || CLIP.gen.clip !== clip) {
    // При смене хода начинаем от реальных опор, а не от пересчитанного
    // в новом направлении старого клипа.
    if (!back && gait.dir.x * Math.sin(pose.angle) + gait.dir.z * Math.cos(pose.angle) < 0) gait.dir.set(Math.sin(pose.angle), 0, Math.cos(pose.angle));
    CLIP.snap = gait.feet.map(f => ({ x: f.sole.x, y: f.sole.y, z: f.sole.z, yaw: f.yaw, swing: f.mode === 'swing' }));
    CLIP.blend = 0;
    CLIP.gen = { clip, name: clipName, t: 0, rate, kL, kY };
  }
  const g = CLIP.gen;
  g.rate = rate; g.kL = kL; g.kY = kY;
  g.t += rate * dt * g.clip.dur;   // rate — циклов/с, g.t — секунды клипа
  CLIP.blend = Math.min(1, CLIP.blend + dt / 0.3);
  const e = smooth01(CLIP.blend);
  if (CLIP.blend >= 1) { CLIP.snap = null; }
  // Позиции шага — по курсу движения (хорда скорости), ориентация стоп — по
  // ТОРСУ (pose.angle + twist): хорда отстаёт от heading на повороте, и стопы
  // смотрели вбок относительно тела до ~90° («ступни периодически на 90
  // градусов»). Если крутить и позиции по торсу — «ножницы» стоп на дуге.
  const wa = back ? pose.angle : Math.atan2(gait.dir.x, gait.dir.z);
  const waYaw = back ? pose.angle : pose.angle + gait.twist;
  const ca = Math.cos(wa), sa = Math.sin(wa);
  // на развороте стойка чуть шире: дуга орбиты сносит опорную стопу к средней линии
  const wide = gait.pivotOn ? 0.02 : 0;
  const smp = clipSample(g.clip, g.t);
  CLIP.bob = smp.bob * g.kY;
  const target = (sm, gg, i) => {
    const ft = sm.feet[i];
    // В начале переноса левая пятка в клипе уже выше правой.
    // Отсчитываем шаг от фазы, чтобы обе ноги отрывались через полцикла.
    const phase = (gg.t / gg.clip.dur + (i === 0 ? 0.5 : 0)) % 1;
    const forward = gg.name === 'walk_fwd_loop';
    const swing = forward ? phase < 0.44 : ft.sole > 0.05;
    const clearance = forward && swing ? 0.21 * Math.sin(Math.PI * phase / 0.44) : 0;
    const [hx, hz] = hipWorldXZ(i === 0 ? -1 : 1);
    // + CLIP_FWD: в клипе стопы в среднем на ~9 см позади таза — фигура будто
    // упирается и «волочит» ноги; центрируем шаг под тазом
    const bx = ft.bx * gg.kL + (i === 0 ? -1 : 1) * wide, bz = ft.bz * gg.kL + (gg.name === 'walk_fwd_loop' ? CLIP_FWD : 0);
    return { x: hx + ca * bx + sa * bz, z: hz - sa * bx + ca * bz,
             y: Math.max(clearance, ft.sole) * gg.kY, yaw: waYaw + ft.yawRel, swing };
  };
  for (let i = 0; i < 2; i++) {
    const f = gait.feet[i];
    let t1 = target(smp, g, i);
    if (e < 1) {
      const t0 = CLIP.snap[i];
      t1 = { x: t0.x + (t1.x - t0.x) * e, z: t0.z + (t1.z - t0.z) * e,
             y: t0.y + (t1.y - t0.y) * e, yaw: t0.yaw + normAngle(t1.yaw - t0.yaw) * e,
             swing: e > 0.5 ? t1.swing : t0.swing };
    }
    const wasStance = f.mode === 'stance';
    if (!t1.swing && wasStance && e >= 1) {
      f.mode = 'stance';                       // world-lock опорной стопы
      // на развороте опорная стопа доворачивается на месте вместе с торсом
      // (шаг-пивот на носке), иначе носок отстаёт от тела на угол дуги за шаг
      if (gait.pivotOn) f.yaw = waYaw;
    } else {
      // Начинаем перенос с фактической точки опоры. Клип за время
      // фиксации стопы успевает разойтись с ней, особенно на дуге.
      if (wasStance && t1.swing) {
        gait.steps++;
        f.lift = { x: f.sole.x - t1.x, y: f.sole.y - t1.y, z: f.sole.z - t1.z,
          yaw: normAngle(f.yaw - t1.yaw), elapsed: 0 };
      }
      if (!t1.swing || e < 1) f.lift = null;
      if (f.lift) {
        const lift = f.lift;
        lift.elapsed += dt;
        const weight = 1 - smooth01(Math.min(1, lift.elapsed / 0.12));
        t1.x += lift.x * weight;
        t1.y = Math.max(0, t1.y + lift.y * weight);
        t1.z += lift.z * weight;
        t1.yaw += lift.yaw * weight;
        if (!weight) f.lift = null;
      }
      f.sole.set(t1.x, t1.y, t1.z);
      f.yaw = t1.yaw;
      f.mode = t1.swing ? 'swing' : 'stance';
    }
  }
  gait.phase = (g.t / g.clip.dur) * Math.PI * 2 % (Math.PI * 2);
}

// разворот на месте: приставной шаг вбок по дуге (корпус смотрит на рукоятку).
// Ведущая стопа (впереди по ходу дуги) отходит в сторону, потом вторая подтягивается
// к ней; опорная стоит в мире, не скользит. Шаг крупный и неторопливый, ноги не
// перекрещиваются: ведущая всегда впереди, ведомая — позади.
const SIDE_OUT = 0.42;       // куда ставим ведущую стопу: от центра фигуры вперёд по дуге, м
const SIDE_IN = 0.02;        // куда подтягиваем ведомую: позади центра, м
const SIDE_TRIG_L = 0.05;    // ведущая отстала до этой точки — шагает
const SIDE_TRIG_T = -0.27;   // ведомая отстала до этой точки — подтягивается
const SIDE_GAP = 0.13;       // минимальный боковой зазор между центрами стоп, м
const SIDE_T = 0.25;         // длительность переноса стопы, с
const shuffle = { idx: -1, direction: 0, t: 0, from: new THREE.Vector3(), to: new THREE.Vector3() };
function pivotShuffle(dt) {
  const h = pose.angle, sg = Math.sign(gait.yawRate) || 1;
  // направление движения фигуры по дуге (вдоль линии таза), со знаком поворота
  const ex = -Math.cos(h) * sg, ez = Math.sin(h) * sg;
  const [cx, cz] = charWorldXZ();
  if (CLIP.gen) resetClip();
  // При смене поворота старая точка приземления уже за спиной.
  // Пересчитываем шаг из текущей позы, не переставляя опорную стопу.
  if (shuffle.direction !== sg) shuffle.idx = -1;
  shuffle.direction = sg;
  if (shuffle.idx < 0) {
    const pr = gait.feet.map(f => (f.sole.x - cx) * ex + (f.sole.z - cz) * ez);
    // Ведущую ногу определяет сторона поворота, даже если стопы сблизились.
    const lead = sg > 0 ? 0 : 1, trail = 1 - lead;
    const advance = 0.3 * SIDE_T * Math.abs(gait.charSpeed);
    let idx = -1, to = 0;
    if (pr[lead] < SIDE_TRIG_L) { idx = lead; to = SIDE_OUT + advance; }
    else if (pr[trail] < SIDE_TRIG_T) { idx = trail; to = Math.min(advance - SIDE_IN, pr[lead] - SIDE_GAP); }
    if (idx >= 0) {
      const f = gait.feet[idx];
      // поперёк дуги стопа остаётся на линии таза (без сноса к/от косилки)
      shuffle.idx = idx; shuffle.t = 0; shuffle.from.copy(f.sole);
      shuffle.to.set(cx + ex * to, 0,
                     cz + ez * to);
      f.mode = 'swing';
    }
  }
  for (let i = 0; i < 2; i++) {
    const f = gait.feet[i];
    // носки по курсу косилки; лёгкий доворот по ходу дуги на маховой
    f.yaw = h;
    if (i === shuffle.idx) {
      shuffle.t = Math.min(1, shuffle.t + dt / SIDE_T);
      const s = shuffle.t, e = smooth01(s);
      f.sole.lerpVectors(shuffle.from, shuffle.to, e);
      f.sole.y += 0.06 * Math.sin(Math.PI * s);
      if (s >= 1) { f.sole.y = 0; f.mode = 'stance'; shuffle.idx = -1; gait.steps++; }
    } else {
      f.sole.y = Math.max(0, f.sole.y - dt * 0.8);
      f.mode = f.sole.y > 0 ? 'swing' : 'stance';
    }
  }
  gait.phase = (gait.phase + dt * Math.PI * 2) % (Math.PI * 2);
}

function updateGait(dt) {
  gaitGuard();
  gait.lastDist = state.distance;
  const [cx, cz] = charWorldXZ();
  _gv.set(cx - gait.prev.x, 0, cz - gait.prev.z);
  const jump = _gv.length();
  if (jump > 0.5) { reinitGait(); return; }   // телепорт: переставляем стопы заново
  const v = jump / Math.max(dt, 1e-6);
  gait.charSpeed = v;
  gait.yawRate = normAngle(pose.angle - gait.prevAngle) / Math.max(dt, 1e-6);
  if (v > 1e-4) _gt.copy(_gv).normalize(); else _gt.copy(gait.dir);
  gait.dir.lerp(_gt, Math.min(1, dt * 12)).normalize();

  // покой: после паузы ~0.15 с обе стопы плавно идут под бёдра (idle relax);
  // при возврате в движение шаговый цикл стартует от текущих стоп — без рывка
  if (v < 0.02) {
    gait.idleTime += dt;
    gait.settle = Math.min(1, gait.settle + dt * 5);
    if (gait.idleTime >= IDLE_DELAY && !gait.relaxing) {
      gait.relaxing = true; gait.relaxT = 0; gait.settled = false;
      // выход из relax обратно в клип-походку будет через бленд от текущих стоп
      resetClip();
    }
  } else {
    gait.idleTime = 0;
    gait.settle = Math.max(0, gait.settle - dt * 8);
    gait.settled = false;
    if (gait.relaxing) {
      gait.relaxing = false; gait.relaxT = 0;
      const o = gait.feet[1 - (gait.steps % 2)];
      o.from.copy(o.sole); o.fromYaw = o.yaw;
      gait.phase = 0;
    }
  }

  const pivoting = state.speed === 0 && Math.abs(gait.yawRate) > 0.4 && !gait.relaxing;
  if (!pivoting) shuffle.idx = -1;          // шаг на месте не переносим в другой режим
  if (pivoting) {
    pivotShuffle(dt);
  } else if (gait.relaxing) {
    // relax: скорость стоп ограничена (≤0.05 м за 0.05 с), сходимость монотонная;
    // маховая дуга не пересчитывается, чтобы не перебивать плавное опускание
    gait.relaxT += dt;
    const ramp = smooth01(Math.min(1, gait.relaxT / 0.08));
    const fx = Math.sin(pose.angle), fz = Math.cos(pose.angle);
    let done = true;
    for (const side of [-1, 1]) {
      const f = gait.feet[side < 0 ? 0 : 1];
      const [hx, hz] = hipWorldXZ(side);
      const tx = hx + fx * IDLE_AHEAD, tz = hz + fz * IDLE_AHEAD;
      const dx = tx - f.sole.x, dz = tz - f.sole.z;
      const dist = Math.hypot(dx, dz);
      const mv = Math.min(dist, IDLE_SPEED * ramp * dt);
      if (dist > 1e-9) { f.sole.x += dx / dist * mv; f.sole.z += dz / dist * mv; }
      f.sole.y = Math.max(0, f.sole.y - IDLE_VY * ramp * dt);
      const dy = normAngle(pose.angle - f.yaw);
      const my = IDLE_YAW_RATE * ramp * dt;
      f.yaw = Math.abs(dy) <= my ? pose.angle : f.yaw + Math.sign(dy) * my;
      f.mode = 'stance';
      if (dist - mv > 1e-5 || f.sole.y > 0 || f.yaw !== pose.angle) done = false;
    }
    if (done && !gait.settled) {
      gait.phase = 0;
      const o = gait.feet[1 - (gait.steps % 2)];
      o.from.copy(o.sole); o.fromYaw = o.yaw;
      gait.settled = true;
    }
  } else if (CLIP.data) {
    clipGait(dt, v, gait.yawRate);
  } else {
    // Обычная чередующаяся походка вдоль направления движения (в т.ч. на
    // развороте: верх тела довёрнут к движению applyTwist, поэтому стопы шагают
    // «вперёд» относительно торса, а не ножницами поперёк тела). Посадка —
    // своё бедро + dir*L/2: опорная стопа не уезжает за среднюю линию торса.
    gait.phase += v * dt * Math.PI / gait.L;
    // на развороте стойка чуть шире (люди расширяют базу при повороте) —
    // компенсует боковой снос опорной стопы за счёт вращения дуги
    const wide = (state.speed < 0.05 && Math.abs(gait.yawRate) > 0.4) ? 0.02 : 0;
    const ta = pose.angle + gait.twist;          // «своя сторона» в системе торса
    const rx = Math.cos(ta), rz = -Math.sin(ta);
    if (gait.phase >= Math.PI) {
      gait.phase -= Math.PI;
      gait.steps++;
      const si = gait.steps % 2;                 // новая опорная нога
      const f = gait.feet[si], o = gait.feet[1 - si];
      const [hx, hz] = hipWorldXZ(si === 0 ? -1 : 1);
      const sw = (si === 0 ? -1 : 1) * wide;
      // посадка точно туда, куда шла маховая (L прошлого шага) — без рывка
      f.sole.set(hx + gait.dir.x * gait.L / 2 + rx * sw, 0, hz + gait.dir.z * gait.L / 2 + rz * sw);
      f.yaw = Math.atan2(gait.dir.x, gait.dir.z);
      f.mode = 'stance';
      o.mode = 'swing'; o.from.copy(o.sole); o.fromYaw = o.yaw;
      gait.L = stepLenFor(v, gait.yawRate);      // длина следующего шага
    }
    // маховая нога: дуга от старой опоры к будущей; цель сходится к точке посадки
    const oi = 1 - (gait.steps % 2), o = gait.feet[oi];
    const s = gait.phase / Math.PI, e = smooth01(s);
    const [ohx, ohz] = hipWorldXZ(oi === 0 ? -1 : 1);
    const reach = gait.L * (1 - s) + gait.L / 2;
    const ow = (oi === 0 ? -1 : 1) * wide;
    _gt.set(ohx + gait.dir.x * reach + rx * ow, 0, ohz + gait.dir.z * reach + rz * ow);
    o.sole.lerpVectors(o.from, _gt, e);
    o.sole.y = (0.045 + 0.05 * Math.min(v / MAX_SPEED, 1)) * Math.sin(Math.PI * s);
    o.yaw = o.fromYaw + normAngle(Math.atan2(gait.dir.x, gait.dir.z) - o.fromYaw) * e;
    gait.feet[gait.steps % 2].mode = 'stance';
    o.mode = 'swing';
    // на развороте опорная стопа доворачивается на месте вместе с торсом
    // (шаг-пивот на носке), иначе носок отстаёт от тела на угол дуги за шаг
    if (state.speed < 0.05 && Math.abs(gait.yawRate) > 0.4) {
      gait.feet[gait.steps % 2].yaw = Math.atan2(gait.dir.x, gait.dir.z);
    }
  }
  gait.prev.set(cx, 0, cz); gait.prevAngle = pose.angle;
}

// 2-bone IK бедра к стопе (аналог placeLimb для рук): колено гнётся вперёд фигуры
const _ih = new THREE.Vector3(), _ia = new THREE.Vector3(), _ik = new THREE.Vector3();
const _id = new THREE.Vector3(), _ip = new THREE.Vector3(), _io = new THREE.Vector3();
const _iq = new THREE.Quaternion(), _iq2 = new THREE.Quaternion();
const _rd2 = new THREE.Vector3(), _xAxis = new THREE.Vector3(1, 0, 0), _iq3 = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0), _downY = new THREE.Vector3(0, -1, 0);
function solveLegIK(leg, side, f) {
  // лодыжка в мире: над подошвой, чуть позади центра стопы; затем в координаты фигуры
  // sole.y — высота над землёй под косилкой; газон утоплен на LAWN_DROP, и
  // mowerRoot опускается вместе с ним — стопы тоже ставим на эту землю, иначе они
  // висят над газоном, а ноги согнуты, чтобы до них дотянуться
  const gy = mowerRoot.position.y;
  _ia.set(f.sole.x - Math.sin(f.yaw) * ANKLE_OFF, f.sole.y + ANKLE_H + gy,
          f.sole.z - Math.cos(f.yaw) * ANKLE_OFF);
  charGroup.worldToLocal(_ia);
  _ih.set(0.095 * side, HIP_Y, 0);
  _id.subVectors(_ia, _ih);
  // перекат стопы: если лодыжка дальше досягаемости, тянем её к бедру,
  // а стопу наклоняем — задняя встаёт на носок, передняя на пятку
  let roll = 0;
  const rollMax = LEG_REACH * 0.995, dLen = _id.length();
  // Плавно включаем перекат до полного разгибания колена.
  const excess = dLen - rollMax;
  const band = 0.025;
  const correction = excess >= band ? excess : Math.max(0, excess + band) ** 2 / (4 * band);
  _rd2.set(0, 0, 0);
  if (correction > 0) {
    _rd2.copy(_id).multiplyScalar(-correction / dLen);   // смещение лодыжки (локально)
    _ia.add(_rd2); _id.subVectors(_ia, _ih);
    const rise = Math.max(0, _rd2.y);
    roll = Math.atan2(rise, FOOT_HALF) * -Math.tanh(_id.z / 0.06);   // + носок вниз
    roll = THREE.MathUtils.clamp(roll, -0.45, 0.7);
  }
  const d = THREE.MathUtils.clamp(_id.length(), Math.abs(THIGH_L - SHIN_L) + 1e-3, LEG_REACH - 1e-3);
  _id.normalize();
  const a = (THIGH_L * THIGH_L - SHIN_L * SHIN_L + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(THIGH_L * THIGH_L - a * a, 0));
  _ip.set(0, 0, 1).addScaledVector(_id, -_id.z);   // полюс сгиба = локальный +z фигуры
  if (_ip.lengthSq() < 1e-8) _ip.set(1, 0, 0);
  _ip.normalize();
  _ik.copy(_ih).addScaledVector(_id, a).addScaledVector(_ip, h);
  _io.subVectors(_ik, _ih).normalize();
  leg.hip.quaternion.setFromUnitVectors(_downY, _io);
  _iq.copy(leg.hip.quaternion).invert();
  _io.subVectors(_ia, _ik).normalize().applyQuaternion(_iq);
  leg.knee.quaternion.setFromUnitVectors(_downY, _io);
  // стопа — ребёнок КОЛЕНА: её position = (цель стопы − колено) в системе
  // колена. Раньше сюда писался offset лодыжки (~3 см) — стопа рисовалась
  // в 3 см под коленом («ступни застряли на коленях»).
  _iq.copy(leg.hip.quaternion).multiply(leg.knee.quaternion).invert();
  _io.set(f.sole.x, f.sole.y + 0.03 + gy, f.sole.z);   // центр стопы: подошва на sole.y
  charGroup.worldToLocal(_io);
  _io.add(_rd2);
  _io.sub(_ik).applyQuaternion(_iq);
  leg.foot.position.copy(_io);
  // Мировая ориентация стопы = f.yaw. Компенсировать нужно ВСЮ мировую цепку
  // (mowerRoot.heading + charGroup.rotation.y + бедро + колено): раньше гасился
  // только локальный charGroup.rotation.y, и на повороте меш стопы отставал от
  // цели на величину heading — «ступни периодически на 90 градусов».
  leg.knee.updateWorldMatrix(true, false);
  leg.knee.getWorldQuaternion(_iq).invert();
  _iq2.setFromAxisAngle(_yAxis, f.yaw);
  if (roll) _iq2.multiply(_iq3.setFromAxisAngle(_xAxis, roll));
  leg.foot.quaternion.copy(_iq).multiply(_iq2);
}

// на развороте всё тело (таз, ноги, торс, голова) доворачивается к направлению
// движения: руки остаются на грипе (IK), а ноги шагают «вперёд» относительно
// тела как при обычной ходьбе — без «ножниц» стоп поперёк корпуса
gait.twist = 0;
// корпус всегда смотрит на рукоятку (по курсу косилки): при развороте человек
// идёт по дуге позади неё, поэтому торс не выкручивается, руки тянутся прямо
function applyTwist(dt) {
  gait.twist += (0 - gait.twist) * Math.min(1, dt * 10);
}

// ---------- вторичное движение верха (F8) ----------
// Всё — целевые значения со сглаживанием τ = 0.15 с (наклон от нагрузки — τ = 0.35 с).
// side: знак «опорной» ноги при sin(ph) > 0 — таз уходит вбок К ОПОРНОЙ ноге.
let SECONDARY_ON = true;         // выключается только для сравнительных скриншотов
const sec = { px: 0, py: 0, pz: 0, ux: 0, uy: 0, uz: 0, lean: 0, hy: 0, hz: 0, hyPos: 0 };
function stanceSide() {
  if (!gait.side) {
    if (gait.feet[0].mode === 'stance') gait.side = 1;        // опорная левая
    else if (gait.feet[1].mode === 'stance') gait.side = -1;  // опорная правая
  }
  return gait.side || 1;
}
function applySecondary(dt) {
  const kRaw = THREE.MathUtils.clamp(gait.charSpeed / MAX_SPEED, 0, 1);
  const idle = smooth01(THREE.MathUtils.clamp((gait.idleTime - IDLE_DELAY) / 0.30, 0, 1));
  const k = kRaw * (1 - idle);
  const sway = k * (1 - Math.min(1, Math.abs(gait.twist) / 1.45));   // на развороте не качаем
  const ph = gait.phase, s = Math.sin(ph), c = Math.cos(ph);
  const side = stanceSide();
  const a = 1 - Math.exp(-dt / 0.15);
  const b = 1 - Math.exp(-dt / 0.35);
  const yaw = THREE.MathUtils.clamp(gait.yawRate, -1.5, 1.5) / 1.5;
  const leanT = (gait.dv > 0.2 ? 0.06 : 0)
    + freshCut * 0.03
    + (state.speed < -0.05 ? -0.04 : 0);
  const set = (o, key, target, alpha) => { o[key] += (target - o[key]) * (SECONDARY_ON ? alpha : 1); };
  set(sec, 'px', 0.018 * sway * side * s, a);     // таз вбок, к опорной ноге
  set(sec, 'pz', 0.05 * sway * side * s, a);      // таз крен
  set(sec, 'py', 0.07 * sway * c, a);             // таз поворот за шагающей ногой
  set(sec, 'ux', 0.012 * sway * side * s, a);     // верх вслед за тазом
  set(sec, 'uy', -0.08 * sway * c, a);            // противоповорот плеч
  set(sec, 'uz', -0.035 * sway * side * s + 0.05 * yaw * k, a);
  set(sec, 'lean', leanT, b);
  set(sec, 'hy', -0.8 * sec.uy, a);               // голова смотрит ровно вперёд
  set(sec, 'hz', -0.8 * sec.uz, a);
  set(sec, 'hyPos', -0.4 * (CLIP.gen ? CLIP.bob : 0), a);
  if (!SECONDARY_ON) { sec.px = sec.pz = sec.py = sec.ux = sec.uy = sec.uz = sec.lean = sec.hy = sec.hz = sec.hyPos = 0; }
  pelvis.position.set(sec.px, 0.92, 0);
  pelvis.rotation.set(0, sec.py, sec.pz);
  upper.position.set(sec.ux, 0.92, 0);
  upper.rotation.set(sec.lean, sec.uy, sec.uz);
  headGroup.position.set(0, 0.48 + sec.hyPos, 0);
  headGroup.rotation.set(0, sec.hy, sec.hz);
}

// поза фигуры целиком: таз опускается ровно настолько, чтобы IK доставала до стоп
function poseFigure(dt = 0.016) {
  gaitGuard();
  let hipH = HIP_BASE;
  // в шаге хорда ограничена 98.5% досягаемости (сгиб ~20°); стоя — полная,
  // чтобы idle-поза не приседала
  const reachEff = gait.on ? HIP_REACH : LEG_REACH;
  for (const side of [-1, 1]) {
    const f = gait.feet[side < 0 ? 0 : 1].visual;
    const [hx, hz] = hipWorldXZ(side);
    const dH = Math.hypot(f.sole.x - Math.sin(f.yaw) * ANKLE_OFF - hx,
                          f.sole.z - Math.cos(f.yaw) * ANKLE_OFF - hz);
    hipH = Math.min(hipH, f.sole.y + ANKLE_H + Math.sqrt(Math.max(reachEff * reachEff - dH * dH, 0.04)));
  }
  // вертикальный bob таза из клипа (клип-походка); в relax — прежний hipH
  // таз проседает не больше HIP_DROP_MAX: дальнюю стопу достаёт перекат
  // (задняя — отрыв пятки, передняя — постановка на пятку, см. solveLegIK),
  // а не «походка на полусогнутых» обеими ногами
  hipH = Math.max(hipH, HIP_BASE - HIP_DROP_MAX);
  if (gait.visualHip === null) gait.visualHip = hipH;
  gait.visualHip += (hipH - gait.visualHip) * (1 - Math.exp(-24 * dt));
  hipH = gait.visualHip;
  const clipBob = gait.visualBob;
  // без нижнего порога: таз ровно на hipH (порог 0.45 задирал фигуру и
  // выпрямлял ноги в струну — хорда бедро→стопа превышала LEG_REACH)
  charGroup.position.set(pose.localX, hipH - HIP_Y + clipBob, pose.localZ);
  charGroup.rotation.y = normAngle(pose.angle - state.heading + gait.twist);
  // idle-фактор: после паузы покоя торс плавно выпрямляется (плечи опускаются),
  // при движении наклон возвращается за ~0.3 с — без рывка
  const idle = smooth01(THREE.MathUtils.clamp((gait.idleTime - IDLE_DELAY) / 0.30, 0, 1));
  torso.rotation.x = (0.12 + Math.min(gait.charSpeed / MAX_SPEED, 1) * 0.04) * (1 - idle);
  applySecondary(dt);
  mowerRoot.updateMatrixWorld(true);
  solveLegIK(legL, -1, gait.feet[0].visual);
  solveLegIK(legR, 1, gait.feet[1].visual);
}

// ---------- состояние и физика ----------
const state = {
  x: START.x, z: START.z, heading: START.heading,
  speed: 0, walkPhase: 0, distance: 0,
};
const keys = { up: false, down: false, left: false, right: false };
const motor = { on: ENGINE_STARTS_ON, crank: ENGINE_STARTS_ON ? 0 : 1 };
// меню участка: открывается по кнопке или когда отъехал от газона дальше
// двух корпусов косилки; armed — защита от повторного открытия, пока не вернулся
const menu = { open: false, armed: true, reason: null };
let offLawnDist = 0;
let prevBlade = null;
let mowGuide = null;
let guidePause = 0;

function bladePos() {
  return [state.x + Math.sin(state.heading) * BLADE_OFF,
          state.z + Math.cos(state.heading) * BLADE_OFF];
}
function stampHere() {
  const [bx, bz] = bladePos();
  stampBlade(bx, bz, bx, bz);
  prevBlade = [bx, bz];
}
function reset() {
  savedMasks.delete(plotIndex);
  resetDone();
  state.x = START.x; state.z = START.z; state.heading = START.heading;
  state.speed = 0; state.walkPhase = 0; state.distance = 0;
  mowGuide = null; guidePause = 0;
  clearMask();
  prevBlade = null;   // первый срез появится только после первого движения
  reinitGait();
  syncVisuals(0);
  updateProgress(true);
}

// ближайший газон к косилке: по нему строятся полосы подруливания
function currentLawn() {
  let best = LAWNS[0], bd = Infinity;
  for (const L of LAWNS) {
    const dx = Math.max(Math.abs(state.x - L.x) - L.w / 2, 0);
    const dz = Math.max(Math.abs(state.z - L.z) - L.d / 2, 0);
    const d = Math.hypot(dx, dz);
    if (d < bd) { bd = d; best = L; }
  }
  return best;
}
function guideAxis(axis, lawn = currentLawn()) {
  const c = axis === 'x' ? lawn.x : lawn.z;
  const limit = (axis === 'x' ? lawn.w : lawn.d) / 2 - BLADE_W / 2;
  const spacing = limit / Math.max(1, Math.ceil(limit / GUIDE_SPACING));
  return { c, limit, spacing };
}
function guideLanes(axis, lawn = currentLawn()) {
  const { c, limit, spacing } = guideAxis(axis, lawn);
  const out = [];
  const n = Math.ceil(limit / spacing);
  for (let k = -n; k <= n; k++) {
    const v = c + k * spacing;
    if (Math.abs(v - c) <= limit + 1e-6) out.push(+v.toFixed(4));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

function updateMowGuide(dt) {
  if (keys.left || keys.right) {
    mowGuide = null;
    guidePause = GUIDE_RELEASE;
    return;
  }
  guidePause = Math.max(0, guidePause - dt);
  const speed = Math.abs(state.speed);
  if (guidePause > 0 || speed < 0.14 || (!keys.up && !keys.down)) return;

  if (!mowGuide) {
    const quarterTurn = Math.PI / 2;
    const cardinal = Math.round(state.heading / quarterTurn);
    const heading = cardinal * quarterTurn;
    if (Math.abs(heading - state.heading) > GUIDE_ANGLE) return;

    const alongZ = cardinal % 2 === 0;
    const axis = alongZ ? 'x' : 'z';
    const { c, limit, spacing } = guideAxis(axis);
    const lane = c + Math.round((state[axis] - c) / spacing) * spacing;
    const side = alongZ ? Math.cos(heading) : -Math.sin(heading);
    mowGuide = { heading, axis, side, lane: THREE.MathUtils.clamp(lane, c - limit, c + limit) };
  }

  // Подруливаем к линии через курс, поэтому косилка заходит на неё по дуге.
  // Задний ход меняет знак поправки, а сама линия остаётся той же.
  const { heading, axis, side, lane } = mowGuide;
  const offset = (lane - state[axis]) * side * Math.sign(state.speed);
  const lookAhead = Math.max(0.75, speed * 0.55);
  const approach = THREE.MathUtils.clamp(Math.atan2(offset, lookAhead), -GUIDE_ANGLE, GUIDE_ANGLE);
  const turn = (heading + approach - state.heading) * (1 - Math.exp(-8 * dt));
  state.heading += THREE.MathUtils.clamp(turn, -0.9 * dt, 0.9 * dt);
}

// расстояние до ближайшего газона (отрицательное — внутри газона)
function lawnDistance(x, z) {
  let d = Infinity;
  for (const L of LAWNS) {
    const qx = Math.abs(x - L.x) - (L.w / 2 - GRASS_R);
    const qz = Math.abs(z - L.z) - (L.d / 2 - GRASS_R);
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qz, 0))
      + Math.min(Math.max(qx, qz), 0) - GRASS_R);
  }
  return d;
}
// выталкивание круга (px, pz, r) из препятствия o: поправка [dx, dz] или null.
// Прямоугольник с pad расширяем; если центр снаружи — по нормали к ближайшей
// точке (скольжение вдоль стены, без дрожания), если внутри — по короткой оси.
// hint — смещение косилки от центра препятствия: фигуру выталкиваем на её сторону,
// если это небольшой сдвиг (тонкий забор по диагонали)
const SIDE_PUSH_MAX = 1.5;
function pushOutOf(o, px, pz, r, hint) {
  if (o.circle) {
    const dx = px - o.x, dz = pz - o.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    const need = o.r + (o.pad || 0) + r;
    if (d >= need) return null;
    const k = (need - d) / d;
    return [dx * k, dz * k];
  }
  const hx = o.w / 2 + (o.pad || 0), hz = o.d / 2 + (o.pad || 0);
  const lx = px - o.x, lz = pz - o.z;
  const ex = lx - THREE.MathUtils.clamp(lx, -hx, hx);
  const ez = lz - THREE.MathUtils.clamp(lz, -hz, hz);
  const d2 = ex * ex + ez * ez;
  if (d2 >= r * r) return null;
  if (hint) {
    // фигура выталкивается через ту грань, за которой уже стоит косилка (не через
    // соседнюю стену: веранда у дома, забор по диагонали); сдвиг не длиннее SIDE_PUSH_MAX
    const cands = [];
    if (Math.abs(hint[0]) > hx) cands.push([Math.sign(hint[0]) * (hx + r) - lx, 0]);
    if (Math.abs(hint[1]) > hz) cands.push([0, Math.sign(hint[1]) * (hz + r) - lz]);
    if (cands.length) {
      const best = cands.reduce((a, b) => (Math.hypot(a[0], a[1]) <= Math.hypot(b[0], b[1]) ? a : b));
      if (Math.hypot(best[0], best[1]) <= SIDE_PUSH_MAX) return best;
    }
  }
  if (d2 < 1e-12) {
    // центр уже внутри: выталкиваем по ближайшей грани
    const gx = hx - Math.abs(lx), gz = hz - Math.abs(lz);
    if (gx < gz) return [Math.sign(lx || 1) * (gx + r), 0];
    return [0, Math.sign(lz || 1) * (gz + r)];
  }
  const d = Math.sqrt(d2), k = (r - d) / d;
  return [ex * k, ez * k];
}

// коллизии косилки: деку (круг DECK_R у центра) и человека (круг PERSON_R у
// манекена в CHAR_BACK позади по heading); три прохода — угол не выпихивает
// обратно в соседнее препятствие
// корпус косилки — прямоугольник 0.56×0.74: проверяем его OBB против
// осевых коробок (заборы, стены), иначе на диагоналях углы деки проходят сквозь штакетник
const DECK_HW = 0.28, DECK_HL = 0.37;
function deckVsBox(o) {
  if (!o.w || !o.d) return null;
  const ux = Math.sin(state.heading), uz = Math.cos(state.heading);
  const vx = Math.cos(state.heading), vz = -Math.sin(state.heading);
  const dx = state.x - o.x, dz = state.z - o.z;
  const hw = o.w / 2, hd = o.d / 2;
  const rX = Math.abs(ux) * DECK_HL + Math.abs(vx) * DECK_HW;
  const rZ = Math.abs(uz) * DECK_HL + Math.abs(vz) * DECK_HW;
  const ox = hw + rX - Math.abs(dx), oz = hd + rZ - Math.abs(dz);
  if (ox <= 0 || oz <= 0) return null;
  const pu = Math.abs(dx * ux + dz * uz), puR = DECK_HL + hw * Math.abs(ux) + hd * Math.abs(uz);
  const ou = puR - pu;
  if (ou <= 0) return null;
  const pv = Math.abs(dx * vx + dz * vz), pvR = DECK_HW + hw * Math.abs(vx) + hd * Math.abs(vz);
  const ov = pvR - pv;
  if (ov <= 0) return null;
  let best = { d: ox, ax: Math.sign(dx) || 1, az: 0 };
  if (oz < best.d) best = { d: oz, ax: 0, az: Math.sign(dz) || 1 };
  if (ou < best.d) { const sgn = Math.sign(dx * ux + dz * uz) || 1; best = { d: ou, ax: ux * sgn, az: uz * sgn }; }
  if (ov < best.d) { const sgn = Math.sign(dx * vx + dz * vz) || 1; best = { d: ov, ax: vx * sgn, az: vz * sgn }; }
  return [best.ax * best.d, best.az * best.d];
}

function resolveObstacles() {
  const sx = Math.sin(state.heading) * CHAR_BACK, cz = Math.cos(state.heading) * CHAR_BACK;
  for (let pass = 0; pass < 5; pass++) {
    for (const o of OBSTACLES) {
      const c = pushOutOf(o, state.x, state.z, DECK_R);
      if (c) { state.x += c[0]; state.z += c[1]; }
      const ob = deckVsBox(o);                       // прямоугольник деки
      if (ob) { state.x += ob[0]; state.z += ob[1]; }
    }
    for (const o of OBSTACLES) {
      const c = pushOutOf(o, state.x - sx, state.z - cz, PERSON_R, [state.x - o.x, state.z - o.z]);
      if (c) { state.x += c[0]; state.z += c[1]; }
    }
  }
}

function physicsStep(dt) {
  if (menuUI.doneOpen || menu.open || yardPickerPending) return;
  if (motor.crank > 0) {
    motor.crank = Math.max(0, motor.crank - dt);
    if (motor.crank === 0) updateEngineUI();   // «пуск…» → «вкл»
  }
  const running = motor.on && motor.crank <= 0;   // нож — только на работающем
  // катить косилку можно и с заглушённым двигателем (толкаем), просто без среза
  const canMove = !transitionBusy;
  const target = canMove ? (keys.up ? MAX_SPEED : (keys.down ? REV_SPEED : 0)) : 0;
  const acc = target > state.speed ? 1.2 : 2.5;   // разгон / торможение, м/с²
  const v0 = state.speed;
  state.speed += THREE.MathUtils.clamp(target - state.speed, -acc * dt, acc * dt);
  gait.dv = (state.speed - v0) / Math.max(dt, 1e-6);
  if (!keys.up && !keys.down && Math.abs(state.speed) < 0.02) state.speed = 0;

  const steer = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  // разворот на месте: без up/down и на стоянке косилка крутит heading на месте
  // (позиция не меняется), фигура позади рукоятки идёт по дуге вокруг центра
  const pivotNow = !keys.up && !keys.down && state.speed === 0 && steer !== 0;
  if (pivotNow) {
    // разворот на месте — вокруг точки PIVOT_OFF позади центра (как косилку
    // разворачивают на задних колёсах): фигуре идти по малой дуге, без семенения
    const px = state.x - Math.sin(state.heading) * PIVOT_OFF, pz = state.z - Math.cos(state.heading) * PIVOT_OFF;
    state.heading += steer * PIVOT_RATE * dt;
    state.x = px + Math.sin(state.heading) * PIVOT_OFF;
    state.z = pz + Math.cos(state.heading) * PIVOT_OFF;
  } else {
    const sf = 0.35 + 0.65 * Math.min(Math.abs(state.speed) / MAX_SPEED, 1);
    state.heading += steer * TURN_RATE * sf * dt * Math.sign(state.speed || 1);
  }
  updateMowGuide(dt);

  const dx = Math.sin(state.heading) * state.speed * dt;
  const dz = Math.cos(state.heading) * state.speed * dt;
  if (plot.kind === 'suburb') {
    // пригород: двор и улица; за линию фасада нельзя, но в гараж можно заехать
    const limX = LAWN_W / 2 - 0.55;
    const zMax = plot.street.z + 2;
    const zMinAt = () => {
      // у Small стену заменяет внутренний забор (он в препятствиях), здесь — край двора
      let zMin = plot.key === INNER_FENCE_PLOT ? -plot.d / 2 + 0.5 : plot.lines.house_front - 1.2;
      for (const ga of (plot.garages || [])) {
        if (Math.abs(state.x - ga.x) < ga.w / 2 - 0.55) {
          // задняя стена гаража и деку косилки (радиус) — не глубже
          zMin = Math.min(zMin, ga.z - ga.d / 2 + (ga.wall || 0.2) + DECK_R);
        }
      }
      return zMin;
    };
    // пределы по центру косилки с учётом манекена: он в CHAR_BACK позади по heading,
    // иначе при курсе по диагонали фигура выходит за боковой и задний забор
    const cbx = Math.sin(state.heading) * CHAR_BACK, cbz = Math.cos(state.heading) * CHAR_BACK;
    const xLo = () => -limX + Math.max(0, cbx), xHi = () => limX + Math.min(0, cbx);
    const zLo = () => zMinAt() + Math.max(0, cbz), zHi = () => zMax + Math.min(0, cbz);
    state.x = THREE.MathUtils.clamp(state.x + dx, xLo(), xHi());
    state.z = THREE.MathUtils.clamp(state.z + dz, zLo(), zHi());
    resolveObstacles();
    state.x = THREE.MathUtils.clamp(state.x, xLo(), xHi());   // zMin зависит от нового x
    state.z = THREE.MathUtils.clamp(state.z, zLo(), zHi());
  } else if (BOUNDS) {
    // усадьба: ездить можно по всему двору внутри забора, дом — препятствие.
    // Пределы направленные: манекен идёт в 1.02 м позади, поэтому к забору
    // можно подъехать вплотную, если он сбоку или впереди
    const sx = Math.sin(state.heading), cz = Math.cos(state.heading);
    const limXp = Math.min(BOUNDS.hx, BOUNDS.cx + sx * CHAR_BACK);
    const limXn = Math.min(BOUNDS.hx, BOUNDS.cx - sx * CHAR_BACK);
    const limZp = Math.min(BOUNDS.hz, BOUNDS.cz + cz * CHAR_BACK);
    const limZn = Math.min(BOUNDS.hz, BOUNDS.cz - cz * CHAR_BACK);
    state.x = THREE.MathUtils.clamp(state.x + dx, -limXn, limXp);
    state.z = THREE.MathUtils.clamp(state.z + dz, -limZn, limZp);
    resolveObstacles();
    state.x = THREE.MathUtils.clamp(state.x, -limXn, limXp);
    state.z = THREE.MathUtils.clamp(state.z, -limZn, limZp);
  } else {
    // кламп по габаритам: непрерывный минимум вылета ножа и выноса манекена,
    // чтобы и косилка, и фигура оставались по свою сторону штакетника на любом курсе
    const sx = Math.sin(state.heading), cz = Math.cos(state.heading);
    const limXp = Math.min(BLADE_CTR_HX - BLADE_OFF * sx, CHAR_CTR_HX + CHAR_BACK * sx);
    const limXn = Math.min(BLADE_CTR_HX + BLADE_OFF * sx, CHAR_CTR_HX - CHAR_BACK * sx);
    const limZp = Math.min(BLADE_CTR_HZ - BLADE_OFF * cz, CHAR_CTR_HZ + CHAR_BACK * cz);
    const limZn = Math.min(BLADE_CTR_HZ + BLADE_OFF * cz, CHAR_CTR_HZ - CHAR_BACK * cz);
    state.x = THREE.MathUtils.clamp(state.x + dx, -limXn, limXp);
    state.z = THREE.MathUtils.clamp(state.z + dz, -limZn, limZp);
  }

  // меню участка: у пригорода — по зонам (улица, гараж), у остальных — по
  // расстоянию до газона (два корпуса косилки)
  offLawnDist = lawnDistance(state.x, state.z);
  if (plot.kind === 'suburb') {
    if (menuZoneAt(state.x, state.z)) {
      if (menu.armed && !menu.open) openMenu('away');
    } else {
      menu.armed = true;
    }
  } else if (offLawnDist > OFF_LAWN_M) {
    if (menu.armed && !menu.open) openMenu('away');
  } else if (offLawnDist < OFF_LAWN_M * 0.55) {
    menu.armed = true;
  }

  const [bx, bz] = bladePos();
  const travel = running && prevBlade && Math.abs(state.speed) > 0.02
    ? Math.hypot(bx - prevBlade[0], bz - prevBlade[1]) : 0;
  freshCut = travel > 1e-5
    ? sampleFreshCut(bx, bz, (bx - prevBlade[0]) / travel, (bz - prevBlade[1]) / travel) : 0;
  cuttings?.step(dt, bx, bz, state.heading, Math.sign(state.speed) * travel, freshCut, -LAWN_DROP);
  if (!running) {
    // заглушён: нож не режет; prevBlade обнулён, чтобы при пуске на ходу
    // не протянулся срез от старого места
    prevBlade = null;
  } else if (!prevBlade) {
    if (state.speed !== 0) stampHere();
    prevBlade = [bx, bz];
  } else if (bx !== prevBlade[0] || bz !== prevBlade[1]) {
    stampBlade(prevBlade[0], prevBlade[1], bx, bz);
    prevBlade = [bx, bz];
  }

  updatePose(dt);
  updateGait(dt);
  // Сглаживаем цели IK в мировых координатах на фиксированном такте.
  // Два прохода смягчают и начало, и конец переноса стопы.
  const follow = 1 - Math.exp(-54 * dt);
  for (const f of gait.feet) {
    f.mid.lerp(f.sole, follow);
    f.visual.sole.lerp(f.mid, follow);
    f.visual.yaw += normAngle(f.yaw - f.visual.yaw) * follow;
  }
  gait.visualBob += (CLIP.bob - gait.visualBob) * (1 - Math.exp(-22 * dt));
  state.walkPhase = gait.phase;
  state.distance += Math.abs(state.speed) * dt;
}

// ---------- визуальное обновление ----------
const _w = new THREE.Vector3();
function worldOf(obj) { return obj.getWorldPosition(_w.clone()); }

function syncVisuals(dt) {
  const dropT = 1 - THREE.MathUtils.smoothstep(lawnDistance(state.x, state.z), -0.05, 0.12);
  mowerRoot.position.set(state.x, -LAWN_DROP * dropT, state.z);
  mowerRoot.rotation.y = state.heading;

  // тряска: заметная на пуске (дергуч) и еле уловимая на ходу — косилка живая
  const tShake = performance.now() / 1000;
  let shake = 0;
  if (motor.crank > 0) shake = 0.016;
  else if (motor.on) shake = 0.0015 + 0.0013 * Math.min(Math.abs(state.speed) / MAX_SPEED, 1);
  if (shake > 0) {
    mowerRoot.position.x += Math.sin(tShake * 61.0) * shake;
    mowerRoot.position.z += Math.cos(tShake * 47.0) * shake;
    mowerRoot.rotation.z = Math.sin(tShake * 79.0) * shake * 0.4;
  } else {
    mowerRoot.rotation.z = 0;
  }

  // фигура: походка stance/swing + 2-bone IK ног (мировые стопы из gait)
  applyTwist(dt);
  poseFigure(dt);
  ensureArmReach();                    // грип недосягаем → сдвиг фигуры, не растяжение рук
  buildArm(-1, upperArmL, foreArmL, elbowL, handL, shoulderL, gripL);
  buildArm(1, upperArmR, foreArmR, elbowR, handR, shoulderR, gripR);

  for (const w of wheels) w.rotation.x += state.speed * dt / 0.095;

  updateFigureShadow();   // силуэт тени пересобирается из текущей позы

  // камера: цель клампим у кромки газона, чтобы в кадр попадали
  // штакетник и тротуар — пространство вокруг луга, как на постере
  const limX = LAWN_W / 2 - 1.0;
  const limZ = LAWN_D / 2 - 1.0;
  const tx = camOverride ? camOverride.x : THREE.MathUtils.clamp(state.x, -limX, limX);
  const tz = camOverride ? camOverride.z : THREE.MathUtils.clamp(state.z, -limZ, limZ);
  const k = camOverride ? 1 : 1 - Math.exp(-4 * Math.max(dt, 1e-4));
  camTarget.x += (tx - camTarget.x) * k;
  camTarget.z += (tz - camTarget.z) * k;
  camera.position.copy(camTarget).add(CAM_OFF);
  camera.lookAt(camTarget);
  if (camSide) {
    // отладка походки: камера сбоку от фигуры на уровне бедра
    const [sx, sz] = camSide.fixed ? [state.x, state.z] : charWorldXZ();
    const h = (camSide.fixed ? START.heading : state.heading) + camSide.yaw;
    camera.position.set(sx + Math.cos(h) * 6, 0.75 + camSide.up, sz - Math.sin(h) * 6);
    camera.lookAt(sx, MOTION_LAB ? 0.83 : 0.7, sz);
  }
  updateCrownFade(dt);   // кроны не должны прятать манекен
  updateStandFade(dt);   // и трибуны со стороны камеры — тоже
}

// ---------- тротуар и штакетник (плашечный периметр постера) ----------
// плоская заливка + жёсткая бирюзовая тень + зерно; не кастер (layer 0)
function flatMat(hex, shHex, surface = 0) {
  // тень на покрытии — это тот же цвет, только темнее и чуть холоднее,
  // а не отдельная бирюза (F9a); shHex оставлен для совместимости вызовов
  const c = new THREE.Color(hex).convertLinearToSRGB();
  const s = c.clone().multiply(new THREE.Color(0.74, 0.77, 0.84));
  return new THREE.ShaderMaterial({
    uniforms: {
      uShadow: groundUniforms.uShadow,
      uShadowMat: groundUniforms.uShadowMat,
      uSurfaceNoise: groundUniforms.uSurfaceNoise,
      uCol: { value: new THREE.Vector3(c.r, c.g, c.b) },
      uSh: { value: new THREE.Vector3(s.r, s.g, s.b) },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uShadow;
      uniform mat4 uShadowMat;
      uniform vec3 uCol;
      uniform vec3 uSh;
      varying vec3 vWorld;
      ${surfaceGLSL}
      #define SURFACE ${surface}
      void main() {
        vec4 sp = uShadowMat * vec4(vWorld, 1.0);
        vec2 suv = sp.xy * 0.5 + 0.5;
        float sh = 0.0;
        if (suv.x > 0.002 && suv.x < 0.998 && suv.y > 0.002 && suv.y < 0.998)
          sh = 1.0 - texture2D(uShadow, suv).r;
        vec3 col = mix(uCol, uSh, sh);
        #if SURFACE == 1
          col = concreteAt(vWorld.xz, sh);
        #else
          vec2 p = vWorld.xz;
          float fine = surfaceNoise(p * 65.0);
          col += 0.025 * surfaceNoise(p * 3.2) + 0.05 * fine;
          #if SURFACE == 2
            col += 0.065 * surfaceNoise(p * 26.0) + 0.08 * smoothstep(0.28, 0.46, fine);
          #endif
        #endif
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
// штакетник с заострёнными верхушками: геометрия одна, инстансы — по периметру участка
const picketShape = new THREE.Shape();
picketShape.moveTo(-0.07, 0);
picketShape.lineTo(0.07, 0);
picketShape.lineTo(0.07, 0.72);
picketShape.lineTo(0, 0.86);
picketShape.lineTo(-0.07, 0.72);
picketShape.closePath();
const picketGeo = new THREE.ExtrudeGeometry(picketShape, { depth: 0.045, bevelEnabled: false });
picketGeo.translate(0, 0, -0.0225);
// контур штакетины для заборов соседей: только рёбра, без заливки
const picketEdgesGeo = new THREE.EdgesGeometry(picketGeo, 20);
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);

// ---------- тень штакетника и фигуры: статические шейпы вместо прохода тени ----------
// Силуэт штакетины сдвигается по направлению тени (-SUN.xz/SUN.y на высоту);
// один merged-меш = 1 draw call, забор и рейки в проходе тени не участвуют.
// Multiply-затемнение подложки: результат = dst * mix(1, tint, alpha).
// Цвета сразу в sRGB (кадровый буфер sRGB-кодирован), без colorspace_fragment.
const SH_TINT = new THREE.Vector3(0.56, 0.62, 0.74); // тень темнит и чуть охлаждает (F9a)
const SH_ALPHA = 0.62;                               // сила затемнения (F9a)
const shBlend = {
  transparent: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.DstColorFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendEquation: THREE.AddEquation,
  depthTest: true, depthWrite: false,
};
const shFrag = /* glsl */`
  uniform vec3 uTint; uniform float uAlpha;
  void main() { gl_FragColor = vec4(uTint * uAlpha, uAlpha); }`;
const shVert = /* glsl */`
  void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
const shOff = new THREE.Vector2(-SUN.x / SUN.y, -SUN.z / SUN.y);

// ---------- дворик: тротуар, штакетник, тень штакетника ----------
// Пересобирается при смене участка (у каждого свой размер газона).
const matSidewalk = flatMat(0xfdefb1, 0x5b9686);
// тень штакетника общая для всех участков: tint/alpha и трафарет одинаковые
const matFenceShadow = new THREE.ShaderMaterial({
  uniforms: { uTint: { value: SH_TINT }, uAlpha: { value: SH_ALPHA } },
  vertexShader: shVert,
  fragmentShader: shFrag,
  side: THREE.DoubleSide, // полосы реек и зубцы имеют разный winding — не отсекать обратные грани
  ...shBlend,
  // Рейки забора (opaque, ro=0, пишут глубину) частично закрывают свои же полосы —
  // физически верно; связные тёмные раны в промежутках остаются ≥6 px.
  // Трафарет: гребёнка помечает свои сэмплы (ref=1) и рисует только где ref ≠ 1 —
  // её собственные зубцы ПЕРЕКРЫВАЮТ полосы реек, без трафарета overlap дал бы
  // двойное затемнение. Тень фигуры (ref=1, NotEqual) затемняет сэмпл ровно один
  // раз: в перекрытии цвет = цвет гребёнки == цвет тени фигуры (тот же tint/alpha).
  stencilWrite: true,
  stencilRef: 1,
  stencilFunc: THREE.NotEqualStencilFunc,
  stencilFail: THREE.KeepStencilOp,
  stencilZFail: THREE.KeepStencilOp,
  stencilZPass: THREE.ReplaceStencilOp,
});
matFenceShadow.depthTest = true;
matFenceShadow.depthWrite = false;
matFenceShadow.transparent = true;
matFenceShadow.blending = THREE.CustomBlending;
// тени предметов — те же настройки, что у тени фигуры (multiply, тот же tint/alpha)
const matPropShadow = matFenceShadow.clone();
matPropShadow.uniforms.uAlpha.value = SH_ALPHA;

let yardGroup = null;
let ghostBuild = false;
let fence = null, fenceRails = null, fenceShadow = null, propShadow = null, sidewalk = null;

// ---------- окружение: дом, дорога, сад ----------
// Всё в той же плакатной манере: toon-материалы с чернильным контуром и
// плоские тени-шейпы (multiply) по общему солнцу, как у забора и фигуры.
const matWall = toon(0xf8efc6);
const matRoof = toon(0xd1603f);
const matRoofDark = toon(0xb44a30);
const matWood = toon(0xc98d4b);
const matDoor = toon(0x8a5a34);   // дверь дома (F9a)
const matWoodDark = toon(0xa06f38);
// Мелкие печатные фактуры: бесшовные, статичные и с почти белой основой,
// чтобы карта лишь слегка модулировала заданный цвет toon-материала.
function printTexture(draw, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fcfaf4';
  ctx.fillRect(0, 0, 128, 128);
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
function seedNoise(ctx, count, color, sizeMin, sizeMax) {
  // Фиксированный генератор исключает изменение рисунка между кадрами и запусками.
  let seed = 173;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const s = sizeMin + rand() * (sizeMax - sizeMin);
    ctx.fillRect(rand() * 128, rand() * 128, s, s);
  }
}
const textureWall = printTexture(ctx => {
  seedNoise(ctx, 1250, 'rgba(126,103,61,0.14)', 0.5, 1.6);
  ctx.strokeStyle = 'rgba(153,129,83,0.09)'; ctx.lineWidth = 0.6;
  for (let y = 8; y < 128; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
}, 0.65, 0.65);
const textureRoof = printTexture(ctx => {
  ctx.strokeStyle = 'rgba(92,42,29,0.16)'; ctx.lineWidth = 1;
  for (let y = 0; y < 128; y += 16) {
    const offset = (y / 16) % 2 ? 16 : 0;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
    for (let x = offset; x < 128; x += 32) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 16); ctx.stroke(); }
  }
  seedNoise(ctx, 110, 'rgba(255,222,174,0.10)', 0.4, 1.1);
}, 1, 1);
const textureSoil = printTexture(ctx => {
  seedNoise(ctx, 1200, 'rgba(66,45,28,0.27)', 0.6, 2.5);
  seedNoise(ctx, 480, 'rgba(231,195,133,0.28)', 0.5, 1.8);
}, 1, 1);
const textureWood = printTexture(ctx => {
  ctx.strokeStyle = 'rgba(92,55,26,0.14)'; ctx.lineWidth = 0.75;
  for (let y = 4; y < 128; y += 9) {
    ctx.beginPath(); ctx.moveTo(0, y);
    for (let x = 0; x <= 128; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.12 + y) * 1.5);
    ctx.stroke();
  }
  seedNoise(ctx, 100, 'rgba(255,230,183,0.12)', 0.4, 1.0);
}, 1, 1);
// Почти незаметное бумажное зерно ткани; карты применяются только к одежде фигуры.
const textureShirt = printTexture(ctx => {
  seedNoise(ctx, 3800, 'rgba(116,76,15,0.16)', 0.7, 2.3);
  ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 0.5;
  for (let x = 0; x < 128; x += 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke(); }
}, 1, 1);
const texturePants = printTexture(ctx => {
  seedNoise(ctx, 3100, 'rgba(100,91,65,0.14)', 0.65, 2.0);
  ctx.strokeStyle = 'rgba(116,104,75,0.035)'; ctx.lineWidth = 0.5;
  for (let y = 0; y < 128; y += 9) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
}, 1, 1);
const avatarShirt = matShirt.clone(); avatarShirt.map = textureShirt;
const avatarPants = matPants.clone(); avatarPants.map = texturePants;
charGroup.traverse(object => {
  if (!object.isMesh) return;
  if (object.material === matShirt) object.material = avatarShirt;
  else if (object.material === matPants) object.material = avatarPants;
});
matWall.map = textureWall;
matRoof.map = textureRoof;
matWood.map = textureWood;
// Крупные пятна света вместо граней сферы. Силуэт образуют мягкие
// неровные лопасти, рисунок закреплён в локальных координатах кроны.
const leafRamp = new THREE.DataTexture(new Uint8Array([
  57, 104, 56, 255, 87, 134, 50, 255, 119, 163, 59, 255,
]), 3, 1);
leafRamp.colorSpace = THREE.SRGBColorSpace;
leafRamp.needsUpdate = true;
// Отдельная развёртка для листьев сохраняет три исходных тона кроны.
// Пары листьев собраны в небольшие группы, мелкие пятна гасятся мипами.
const foliage = printTexture(ctx => {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 128, 128);
  seedNoise(ctx, 2900, 'rgba(0,0,0,0.13)', 0.4, 1.2);
  for (let i = 1; i <= 56; i++) {
    const x = 7 + 114 * ((i * 0.618034) % 1);
    const y = 7 + 114 * ((i * i * 0.414214) % 1);
    ctx.fillStyle = i % 3 ? '#cccccc' : '#aaaaaa';
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x + sign * 2, y + sign, 2.5, 1.1, i + sign * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
});
foliage.colorSpace = THREE.NoColorSpace;
foliage.channel = 1;
const matLeaf = new THREE.MeshBasicMaterial({ map: leafRamp, aoMap: foliage, aoMapIntensity: 0.8 });
function crownMesh(radius, seed) {
  const geo = new THREE.SphereGeometry(1, 40, 28);
  const leafUV = geo.attributes.uv.clone();
  geo.setAttribute('uv1', leafUV);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const lobes = Math.sin(6*x + 2*z + seed) * Math.cos(5*z - 3*y)
      + 0.55 * Math.cos(8*y + 3*x + seed) * Math.sin(6*z - x);
    const r = radius * (1 + 0.074 * lobes);
    pos.setXYZ(i, x*r, y*r, z*r);
    leafUV.setXY(i, (x + 0.28*z) * r / 1.45 + seed, (z - 0.28*x + 0.26*y) * r / 1.45);
    const level = y + 0.27 * lobes - 0.16*x;
    geo.attributes.uv.setXY(i, (level + 0.64) / 2.04, 0.5);
  }
  return new THREE.Mesh(geo, matLeaf);
}
const matLeafDark = toon(0x4b8030);
const matTrunk = toon(0x8a5a34);
matTrunk.map = textureWood.clone();
matTrunk.map.rotation = Math.PI / 2;
const matGlass = new THREE.MeshBasicMaterial({ color: 0x426b67 });
const matSoil = toon(0x8a6642);      // лунка под деревом на плитке
matSoil.map = textureSoil;
const matOpening = new THREE.MeshBasicMaterial({ color: 0x2a241d });   // тёмный проём открытого гаража
const matRoofOut = toon(0x7f8c74);   // крыша хозпостройки: серо-зелёная, не как дом
const matRidgeOut = toon(0x68755e);  // её конёк
const matAsphalt = flatMat(0x7b8378, 0x4f5a52, 2);
const matRoadDash = flatMat(0xf6ecc8, 0x5b9686);
const matGarden = flatMat(0xb6cf34, 0x2f7d33);   // подстриженная трава вне газона
const matConcrete = flatMat(0xd9d4c5, 0x8f8a78, 1);  // холодный светло-серый бетон (F9a)
const matGravel = flatMat(0xc7b78b, 0x8b7d5c, 2);    // гравийная отсыпка
const matSeat = toon(0xd9cfb2);      // трибуна: ряд
const matSeatDark = toon(0xc4b998);  // трибуна: чётный ряд
const matNet = new THREE.MeshBasicMaterial({ color: 0xfef4b9, wireframe: true, transparent: true, opacity: 0.55 });
const matLines = new THREE.MeshBasicMaterial({ map: null, transparent: true, depthWrite: false, opacity: 0.95 });
// бледные копии участков у соседей: заливка = цвет фона, контур серый
const matGhostFill = new THREE.MeshBasicMaterial({ color: 0xfdefb1 });
const matGhostPicket = new THREE.MeshBasicMaterial({ color: 0xd6cfb6 });  // забор-призрак
// соседи-контуры: линии карандашом по фону, у домов через улицу — светлее
const matGhostNearLine = new THREE.LineBasicMaterial({ color: 0xb9ad8c });
const matGhostFarLine = new THREE.LineBasicMaterial({ color: 0xcfc4a4 });
const matGhostLine = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: /* glsl */`
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      wp.xyz += normalize(mat3(modelMatrix) * normal) * 0.055;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: /* glsl */`
    void main() {
      gl_FragColor = vec4(pow(vec3(0.56, 0.545, 0.505), vec3(2.2)), 1.0);
      #include <colorspace_fragment>
    }`,
});
const matKerb = matFence;

// газон сада за забором: на нём стоят дом, сарай, деревья и кусты
function propGarden(g, { x = 0, z, w, d }) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), matGarden);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, -0.008, z);   // выше плитки тротуара, ниже плоскости двора
  g.add(plane);
}

// ---------- шейпы теней окружения ----------
// Тень коробки: выпуклая оболочка следа и следа, сдвинутого на высоту по солнцу
function shBox(sink, x, z, w, d, h, yaw = 0, h0 = 0) {
  const hw = w / 2, hd = d / 2, c = Math.cos(yaw), s = Math.sin(yaw);
  const corner = (u, v) => [x + u * c + v * s, z - u * s + v * c];
  const base = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
  const shifted = (hh) => base.map(([px, pz]) => [px + shOff.x * hh, pz + shOff.y * hh]);
  // тень объёма от нижней высоты h0 до h (ящик на ножке даёт два пятна)
  const hull = fsHull(shifted(h0).concat(shifted(h)));
  for (let i = 1; i < hull.length - 1; i++) sink.push(hull[0], hull[i], hull[i + 1]);
}
// Проецируем каждую часть кроны при сборке участка. Параллакс камеры
// не двигает тень. Перекрытия убирает общий трафарет теней.
function crownShadow(sink, crown) {
  crown.updateWorldMatrix(true, false);
  const pos = crown.geometry.attributes.position;
  const point = new THREE.Vector3(), projected = [];
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i).applyMatrix4(crown.matrixWorld);
    projected.push([point.x + shOff.x * point.y, point.z + shOff.y * point.y]);
  }
  const hull = fsHull(projected);
  for (let i = 2; i < hull.length; i++) sink.push(hull[0], hull[i - 1], hull[i]);
}

function shDisc(sink, x, z, r, h = 0, n = 16) {
  const ox = x + shOff.x * h, oz = z + shOff.y * h;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    sink.push([ox, oz], [ox + Math.cos(a0) * r, oz + Math.sin(a0) * r], [ox + Math.cos(a1) * r, oz + Math.sin(a1) * r]);
  }
}

// ---------- предметы ----------
// крыша с коньком поперёк улицы: фронтон к улице, треугольник выдавлен вдоль z
function frontGableRoofGeo(w, d, roofH) {
  const rw = w / 2 + 0.38, rd = d + 0.8;
  const shape = new THREE.Shape();
  shape.moveTo(-rw, 0); shape.lineTo(rw, 0); shape.lineTo(0, roofH); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: rd, bevelEnabled: false });
  geo.translate(0, 0, -rd / 2);
  return geo;
}
// крыша с коньком вдоль улицы: сечение в плоскости z-y, выдавлено вдоль x
function sideGableRoofGeo(w, d, roofH) {
  const rw = d / 2 + 0.38, rl = w + 0.8;
  const shape = new THREE.Shape();
  shape.moveTo(-rw, 0); shape.lineTo(rw, 0); shape.lineTo(0, roofH); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: rl, bevelEnabled: false });
  geo.translate(0, 0, -rl / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}
// вальмовая крыша: четыре ската, конёк-отрезок вдоль x
function hipRoofGeo(w, d, roofH) {
  const RW = w / 2 + 0.38, RD = d / 2 + 0.38;
  const r = Math.max(0.1, (RW - RD)) / 1;
  const v = [
    [-RW, 0, RD], [RW, 0, RD], [r, roofH, 0], [-r, roofH, 0],        // передний скат
    [RW, 0, -RD], [-RW, 0, -RD], [-r, roofH, 0], [r, roofH, 0],      // задний
    [-RW, 0, -RD], [-RW, 0, RD], [-r, roofH, 0],                     // левый торец
    [RW, 0, RD], [RW, 0, -RD], [r, roofH, 0],                        // правый торец
  ];
  const idx = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
  const pos = new Float32Array(idx.length * 3);
  idx.forEach((k, i) => { pos[i * 3] = v[k][0]; pos[i * 3 + 1] = v[k][1]; pos[i * 3 + 2] = v[k][2]; });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
// ---------- окно: утопленное стекло, белый наличник, подоконник, импосты, блик ----------
// Одна функция на все дома. Локальная плоскость стены — z = 0, наружу +z; rotY = π/2
// ставит окно на боковую грань. Стекло лежит поверх цельной светлой подложки.
const WIN_W = 1.18, WIN_CASE = 0.085, WIN_CASE_P = 0.04, WIN_GLASS_Z = WIN_CASE_P;
let winGlintMat = null;
function winGlintMaterial() {
  if (winGlintMat) return winGlintMat;
  // диагональный блик: светлая полоса по стеклу, мягкая по краям; прозрачный фон
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  const grad = c.createLinearGradient(0, 0, 64, 64);
  grad.addColorStop(0.40, 'rgba(255,255,255,0)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.24)');
  grad.addColorStop(0.60, 'rgba(255,255,255,0)');
  c.fillStyle = grad;
  c.fillRect(0, 0, 64, 64);
  winGlintMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false });
  return winGlintMat;
}
function propWindow(grp, { x, y, z, rotY = 0 }) {
  const win = new THREE.Group();
  win.position.set(x, y, z);
  win.rotation.y = rotY;
  const outer = WIN_W + 2 * WIN_CASE;
  // Спокойный цельный наличник; стекло перекрывает его середину, оставляя ровную рамку.
  const frame = new THREE.Mesh(new THREE.BoxGeometry(outer, outer, WIN_CASE_P), matFence);
  frame.position.z = WIN_CASE_P / 2;
  win.add(frame);
  // Плоское стекло и один тонкий импост сохраняют читаемый силуэт без лишних деталей.
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, WIN_W), matGlass);
  glass.position.set(0, 0, WIN_GLASS_Z + 0.001);
  win.add(glass);
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, WIN_W), winGlintMaterial());
  glint.position.set(0, 0, WIN_GLASS_Z + 0.004);
  win.add(glint);
  const mull = new THREE.Mesh(new THREE.BoxGeometry(0.035, WIN_W, 0.014), matFence);
  mull.position.set(0, 0, WIN_GLASS_Z + 0.012);
  win.add(mull);
  const transom = new THREE.Mesh(new THREE.BoxGeometry(WIN_W, 0.04, 0.014), matFence);
  transom.position.set(0, WIN_W * 0.18, WIN_GLASS_Z + 0.014);
  win.add(transom);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(outer + 0.08, 0.045, 0.10), matFence);
  sill.position.set(0, -outer / 2 - 0.005, 0.045);
  win.add(sill);
  grp.add(win);
  return win;
}

function propHouse(g, sink, { x, z, w = 7.2, d = 5.4, h = 3.0, roofH = 1.9, yaw = 0, facade = true, roofMat = matRoof, chimney = true, floors = 1, roof = 'gable-front', door = null }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const body = new THREE.Mesh(roundedBoxGeo(w, h, d, 0.16), matWall);
  body.position.y = h / 2;
  grp.add(outlined(body));
  // крыша: gable-front — конёк поперёк улицы, side-gable — вдоль, hip — вальмовая
  const ridgeMat = roofMat === matRoof ? matRoofDark : matRidgeOut;
  let roofGeo, ridgeGeo;
  if (roof === 'hip') {
    roofGeo = hipRoofGeo(w, d, roofH);
    ridgeGeo = new THREE.BoxGeometry(Math.max(0.6, w - d) + 0.24, 0.14, 0.26);
  } else if (roof === 'side-gable') {
    roofGeo = sideGableRoofGeo(w, d, roofH);
    ridgeGeo = new THREE.BoxGeometry(w + 0.8, 0.14, 0.26);
  } else {
    // двускатная: фронтон к улице
    roofGeo = frontGableRoofGeo(w, d, roofH);
    ridgeGeo = new THREE.BoxGeometry(0.26, 0.14, d + 0.8);
  }
  // На всех скатах ряды идут вдоль карниза, шаг задан в метрах.
  const pos = roofGeo.attributes.position, normal = roofGeo.attributes.normal;
  const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = normal.getX(i), nz = normal.getZ(i);
    const slope = Math.hypot(nx, nz);
    const along = Math.abs(nx) > Math.abs(nz) ? pos.getZ(i) : pos.getX(i);
    uv.setXY(i, along / 1.68, pos.getY(i) / (1.76 * Math.max(slope, 0.01)));
  }
  roofGeo.setAttribute('uv', uv);
  const roofMesh = new THREE.Mesh(roofGeo, roofMat);
  roofMesh.position.y = h;
  grp.add(outlined(roofMesh));
  // конёк: без него сверху крыша читается плитой
  const ridge = new THREE.Mesh(ridgeGeo, ridgeMat);
  ridge.position.set(0, h + roofH + 0.02, 0);   // на коньке, не внутри скатов (иначе мерцание)
  grp.add(outlined(ridge));
  // труба (у хозпостроек не рисуем)
  if (chimney) {
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.15, 0.52), matRoofDark);
    chim.position.set(w * 0.28, h + roofH * 0.62, -d * 0.18);
    grp.add(outlined(chim));
  }
  // межэтажный пояс у двухэтажного дома
  const floorH = h / floors;
  if (floors > 1) for (let f = 1; f < floors; f++) {
    const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.14, d + 0.12), matPants);
    belt.position.y = floorH * f;
    grp.add(outlined(belt));
  }
  if (facade) {
    // фасад к газону: дверь (F9a), окна на каждом этаже
    const dx = (door && isFinite(door.x)) ? door.x : 0;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, 0.08), matDoor);
    leaf.position.set(dx, 1.05, d / 2 + 0.19);      // снаружи скруглённого корпуса (F12)
    grp.add(outlined(leaf));
    // наличник 0.08 м вокруг проёма
    for (const [bx, by, bw, bh] of [[dx - 0.54, 1.1, 0.08, 2.26], [dx + 0.54, 1.1, 0.08, 2.26], [dx, 2.19, 1.16, 0.08]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.05), matFence);
      bar.position.set(bx, by, d / 2 + 0.21);
      grp.add(outlined(bar));
    }
    // ручка и порог
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), matInk);
    knob.position.set(dx + 0.38, 1.05, d / 2 + 0.25);
    grp.add(knob);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.3), matConcrete);
    sill.position.set(dx, 0.06, d / 2 + 0.26);
    grp.add(outlined(sill));
    for (let f = 0; f < floors; f++) {
      const wy = floorH * f + Math.min(floorH * 0.52, 1.55);
      // плоскость фасада — по внешней оболочке корпуса (скругление 0.16 м выступает за w/2, d/2)
      for (const wx of [-w * 0.3, w * 0.3]) propWindow(grp, { x: wx, y: wy, z: d / 2 + 0.16 });
      // окна на боковой грани — её тоже видно сверху под 45°
      for (const wz of [-d * 0.26, d * 0.24]) propWindow(grp, { x: w / 2 + 0.16, y: wy, z: wz, rotY: Math.PI / 2 });
    }
  }
  g.add(grp);
  shBox(sink, x, z, w + 0.3, d + 0.3, h + roofH * 0.55, yaw);
  return grp;
}

function propShed(g, sink, { x, z, w = 3.2, d = 2.6, h = 2.0, yaw = 0 }) {
  return propHouse(g, sink, { x, z, w, d, h, roofH: 1.0, yaw, facade: false });
}

function propTree(g, sink, { x, z, s = 1 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = x * 1.7 + z * 0.9;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.2 * s, 1.7 * s, 9), matTrunk);
  trunk.position.y = 0.85 * s;
  grp.add(outlined(trunk));
  for (const [dx, dy, dz, r] of [[0, 1.95, 0, 0.95], [-0.55, 1.55, 0.18, 0.68], [0.5, 1.62, -0.16, 0.7]]) {
    const crown = crownMesh(r * s, dx * 4);
    crown.position.set(dx * s, dy * s, dz * s);
    crown.scale.y = 0.92;
    grp.add(outlined(crown));
    crownShadow(sink, crown);
  }
  g.add(grp);
  shBox(sink, x, z, 0.34 * s, 0.34 * s, 1.45 * s);   // ствол
  return grp;
}

// ---------- кроны не прячут манекен (D1c) ----------
// Каждый кадр, без рейкаста: если проекция центра кроны на экране накрывает
// точку манекена (высота 1 м) и крона ближе к камере — плавно гасим её до 0.35.
const fadeCrowns = [];
const CROWN_ALPHA = 0.35;
const _fcChar = new THREE.Vector3(), _fcCharNdc = new THREE.Vector3();
const _fcCrown = new THREE.Vector3(), _fcCrownNdc = new THREE.Vector3();
const _fcDir = new THREE.Vector3();

function registerCrown(mesh, r, tree) {
  const mat = mesh.material.clone();
  mat.transparent = true;
  mat.depthWrite = true;
  // крона собрана из трёх шаров: трафарет пропускает 0.35 один раз на пиксель,
  // иначе перекрытие шаров даёт почти непрозрачный ком и манекен не видно
  mat.stencilWrite = false;
  mat.stencilRef = 2;
  mat.stencilFunc = THREE.NotEqualStencilFunc;
  mat.stencilFail = THREE.KeepStencilOp;
  mat.stencilZFail = THREE.KeepStencilOp;
  mat.stencilZPass = THREE.ReplaceStencilOp;
  mesh.material = mat;
  mesh.renderOrder = 7;                  // заливка первой из крон: перекрывает ink-контур
  // ink-контур кроны (ребёнок от outlined) тоже должен гаснуть
  const edge = mesh.children[0];
  let emat = null;
  if (edge && edge.material === matOutline) {
    emat = edge.material.clone();
    emat.transparent = true;
    emat.depthWrite = true;
    emat.stencilWrite = false;
    emat.stencilRef = 2;
    emat.stencilFunc = THREE.NotEqualStencilFunc;
    emat.stencilFail = THREE.KeepStencilOp;
    emat.stencilZFail = THREE.KeepStencilOp;
    emat.stencilZPass = THREE.ReplaceStencilOp;
    edge.material = emat;
    edge.renderOrder = 8;
  }
  fadeCrowns.push({ mesh, mat, edge, emat, r, op: 1, tree, rest: mesh.position.clone() });
}

// точки, которые прячет крона или трибуна: манекен (круг PERSON_R на высоте 1 м)
// и косилка (круг DECK_R на высоте 0.5 м) — с их габаритами, а не одной точкой
const FADE_PROBE = [
  { x: 0, y: 1.0, z: 0, r: PERSON_R, who: 'char' },
  { x: 0, y: 0.5, z: 0, r: DECK_R, who: 'deck' },
];
function fadeProbes() {
  const [cx, cz] = charWorldXZ();
  FADE_PROBE[0].x = cx; FADE_PROBE[0].z = cz;
  FADE_PROBE[1].x = state.x; FADE_PROBE[1].z = state.z;
  return FADE_PROBE;
}
const FADE_RANGE = 1.6;   // радиус детекции кроны и трибуны ×1.6

function updateCrownFade(dt) {
  if (!fadeCrowns.length) return;
  camera.updateMatrixWorld();          // и matrixWorldInverse для project()
  const probes = fadeProbes();
  camera.getWorldDirection(_fcDir);
  const pxPerWorld = innerHeight / (2 * viewHalfH);
  const step = Math.max(0, Math.min(1, dt / 0.25));   // в ноль/единицу за 0.25 с
  // крона — это все шары одного дерева: гасим их вместе, иначе закрывающий шар
  // гаснет, а соседний остаётся непрозрачным и манекен всё равно не видно
  for (const c of fadeCrowns) {
    // Ортографическая камера. Сдвиг относительно ствола ограничен
    // несколькими сантиметрами и зависит только от положения камеры.
    const { tree, rest } = c;
    if (tree.parallax) {
      const dx = tree.x - camTarget.x, dz = tree.z - camTarget.z;
      const gain = MOTION_LAB || camSide || motionPreference.matches ? 0
        : 0.023 * rest.y / Math.sqrt(25 + dx * dx + dz * dz);
      c.mesh.position.x = rest.x + gain * (tree.cos * dx - tree.sin * dz);
      c.mesh.position.z = rest.z + gain * (tree.sin * dx + tree.cos * dz);
    }
    c.mesh.getWorldPosition(_fcCrown);
    _fcCrownNdc.copy(_fcCrown).project(camera);
    const crownDepth = _fcCrown.dot(_fcDir);
    for (const pr of probes) {
      _fcChar.set(pr.x, pr.y, pr.z);
      _fcCharNdc.copy(_fcChar).project(camera);
      const dx = (_fcCrownNdc.x - _fcCharNdc.x) * innerWidth / 2;
      const dy = (_fcCrownNdc.y - _fcCharNdc.y) * innerHeight / 2;
      // радиус детекции: крона ×1.6, плюс полуширина косилки или манекена на экране
      const reach = c.r * pxPerWorld * 1.1 * FADE_RANGE + pr.r * pxPerWorld;
      if (Math.hypot(dx, dy) < reach && crownDepth < _fcChar.dot(_fcDir)) {
        c.tree.fade = true;            // крона ближе точки
        break;
      }
    }
  }
  for (const c of fadeCrowns) {
    const want = c.tree.fade ? CROWN_ALPHA : 1;
    if (c.op !== want) {
      c.op = want < c.op ? Math.max(want, c.op - step) : Math.min(want, c.op + step);
      for (const mat of (c.emat ? [c.mat, c.emat] : [c.mat])) {
        mat.opacity = c.op;
        mat.depthWrite = c.op >= 0.999;               // без записи глубины, только пока прозрачна
        mat.stencilWrite = c.op < 0.999;              // и один блендинг на пиксель
      }
    }
  }
  for (const c of fadeCrowns) c.tree.fade = false;    // к следующему кадру
}

// ---------- трибуны со стороны камеры тоже не прячут манекен ----------
// Тот же механизм, что у крон: если трибуна на экране накрывает точку манекена
// и стоит ближе к камере — плавно гасим её до 0.35.
const fadeStands = [];
const _fsBox = new THREE.Vector3();
function registerStandFade(mesh, grp, st, top) {
  const mat = mesh.material;                       // у каждой трибуны свой клон
  mat.transparent = true; mat.depthWrite = true;
  const edge = mesh.children[0];
  let emat = null;
  if (edge && edge.material === matOutline) {
    emat = edge.material.clone();
    emat.transparent = true; emat.depthWrite = true;
    edge.material = emat;
  }
  const alongX = st.faces === '-z' || st.faces === '+z';
  fadeStands.push({
    mesh, mat, edge, emat, op: 1,
    box: { x: st.x, z: st.z, w: st.w, d: st.d },
    h: top,
  });
}

function updateStandFade(dt) {
  if (!fadeStands.length) return;
  camera.updateMatrixWorld();
  const step = Math.max(0, Math.min(1, dt / 0.25));
  const probes = fadeProbes();
  for (const s of fadeStands) {
    // луч от точки (манекен, косилка и их края) к камере пересекает коробку трибуны?
    // тогда она закрывает
    const b = s.box;
    let covers = false;
    for (const pr of probes) {
      for (const [ox0, oz0] of [[0, 0], [pr.r, 0], [-pr.r, 0], [0, pr.r], [0, -pr.r]]) {
        if (covers) break;
        const px = pr.x + ox0, pz = pr.z + oz0;
        const ox = camera.position.x - px, oy = camera.position.y - pr.y, oz = camera.position.z - pz;
        const len = Math.hypot(ox, oy, oz) || 1;
        const dx = ox / len, dy = oy / len, dz = oz / len;
        let t0 = 0, t1 = len;
        for (const [o, d, lo, hi] of [[px, dx, b.x - b.w / 2, b.x + b.w / 2],
                                      [pr.y, dy, 0, s.h],
                                      [pz, dz, b.z - b.d / 2, b.z + b.d / 2]]) {
          if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { t0 = 1; t1 = -1; break; } continue; }
          let ta = (lo - o) / d, tb = (hi - o) / d;
          if (ta > tb) { const q = ta; ta = tb; tb = q; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) break;
        }
        if (t0 <= t1 && t0 < len && t0 > 0.05) covers = true;
      }
    }
    const want = covers ? CROWN_ALPHA : 1;
    if (s.op !== want) {
      s.op = want < s.op ? Math.max(want, s.op - step) : Math.min(want, s.op + step);
      s.mat.opacity = s.op;
      s.mat.depthWrite = s.op >= 0.999;
      if (s.edge) s.edge.visible = s.op > 0.99;
    }
  }
}

// дерево пригорода: крона радиуса canopy, ствол радиуса trunk (по данным участка)
function propTreeV2(g, sink, { x, z, canopy = 2.6, trunk = 0.25 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = x * 1.7 + z * 0.9;
  const th = 2.0 + canopy * 0.22;
  const tr = Math.max(0.1, trunk);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(tr * 0.75, tr * 1.15, th, 9), matTrunk);
  stem.position.y = th / 2;
  grp.add(outlined(stem));
  const cr = canopy * 0.85;
  const k = canopy / 2.6;
  const tree = { fade: false, parallax: true, x, z, cos: Math.cos(grp.rotation.y), sin: Math.sin(grp.rotation.y) };
  for (const [dx, dy, dz, rr] of [[0, th + cr * 0.55, 0, 1], [-0.6, th + cr * 0.2, 0.2, 0.7], [0.55, th + cr * 0.3, -0.18, 0.72]]) {
    const crown = crownMesh(cr * rr, dx * 4);
    crown.position.set(dx * k, dy, dz * k);
    crown.scale.y = 0.9;
    grp.add(outlined(crown));
    crownShadow(sink, crown);
    registerCrown(crown, cr * rr, tree);
  }
  g.add(grp);
  shBox(sink, x, z, tr * 2, tr * 2, th);             // ствол
  return grp;
}

function propBush(g, sink, { x, z, s = 1 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = x * 0.7;
  const tall = 0.913 * s > 1.0;   // куст выше метра тоже может прятать манекен
  const tree = { fade: false };
  for (const [dx, dz, r] of [[0, 0, 0.55], [0.44, 0.1, 0.42], [-0.4, -0.06, 0.4]]) {
    const b = crownMesh(r * s, dx * 4);
    b.position.set(dx * s, r * s * 0.8, dz * s);
    b.scale.y = 0.86;
    grp.add(outlined(b));
    if (tall) registerCrown(b, r * s, tree);
  }
  g.add(grp);
  shDisc(sink, x, z, 0.72 * s, 0.5 * s);
  return grp;
}

function propHedge(g, sink, { x, z, len, yaw = 0, h = 0.95 }) {
  // живая изгородь: слитые в один меш приплюснутые шары — 1 draw call,
  // но сверху читается бугорками, а не гладкой «колбасой»
  const n = Math.max(3, Math.round(len / 1.0));
  const parts = [];
  for (let i = 0; i < n; i++) {
    const r = 0.52 + ((i * 37) % 7) / 7 * 0.08;
    const geo = new THREE.SphereGeometry(r, 12, 9);
    geo.scale(1.28, h / (r * 2), 0.92);
    geo.translate((i + 0.5) / n * len - len / 2, h * 0.5, ((i * 53) % 5) / 5 * 0.14 - 0.07);
    parts.push(geo);
  }
  const merged = mergeGeometries(parts, false) || parts[0];
  parts.forEach(p => { if (p !== merged) p.dispose(); });
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  grp.add(outlined(new THREE.Mesh(merged, matLeafDark)));
  g.add(grp);
  shBox(sink, x, z, len, 0.8, h, yaw);
  return grp;
}

function propBench(g, sink, { x, z, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.09, 0.5), matWood);
  seat.position.y = 0.45;
  grp.add(outlined(seat));
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.4, 0.08), matWood);
  back.position.set(0, 0.76, -0.22);
  back.rotation.x = -0.14;
  grp.add(outlined(back));
  for (const lx of [-0.78, 0.78]) for (const lz of [-0.18, 0.18]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.45, 0.09), matWoodDark);
    leg.position.set(lx, 0.22, lz);
    grp.add(outlined(leg));
  }
  g.add(grp);
  shBox(sink, x, z, 2.0, 0.65, 0.85, yaw);
  return grp;
}

function propSwing(g, sink, { x, z, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const H = 2.25, half = 1.05;
  for (const sx of [-half, half]) for (const sz of [-0.42, 0.42]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, H, 8), matWoodDark);
    leg.position.set(sx, H / 2, sz);
    leg.rotation.x = sz > 0 ? 0.18 : -0.18;
    grp.add(outlined(leg));
  }
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, half * 2 + 0.4, 8), matWood);
  beam.rotation.z = Math.PI / 2;
  beam.position.y = H;
  grp.add(outlined(beam));
  for (const rx of [-0.42, 0.42]) {
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.55, 6), matInk);
    rope.position.set(rx, H - 0.78, 0);
    grp.add(rope);
  }
  const plank = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.07, 0.34), matWood);
  plank.position.set(0, 0.62, 0);
  grp.add(outlined(plank));
  g.add(grp);
  shBox(sink, x, z, half * 2 + 0.4, 1.1, 1.2, yaw);
  shDisc(sink, x, z, 0.6, 2.1);
  return grp;
}

// ---------- покрытия двора: бетонная площадка и гравий ----------
function propConcrete(g, r) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), matConcrete);
  m.rotation.x = -Math.PI / 2;
  m.position.set(r.x, 0.0055, r.z);
  g.add(m);
  // бортик по краю площадки
  for (const [w, d, dx, dz] of [[r.w, 0.12, 0, -r.d / 2], [r.w, 0.12, 0, r.d / 2],
                                [0.12, r.d, -r.w / 2, 0], [0.12, r.d, r.w / 2, 0]]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), matKerb);
    e.position.set(r.x + dx, 0.02, r.z + dz);
    g.add(e);
  }
}
function propGravel(g, r) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), matGravel);
  m.rotation.x = -Math.PI / 2;
  m.position.set(r.x, 0.005, r.z);
  g.add(m);
  // бортик отсыпки
  for (const [w, d, dx, dz] of [[r.w + 0.1, 0.1, 0, -r.d / 2], [r.w + 0.1, 0.1, 0, r.d / 2],
                                [0.1, r.d, -r.w / 2, 0], [0.1, r.d, r.w / 2, 0]]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), matKerb);
    e.position.set(r.x + dx, 0.016, r.z + dz);
    g.add(e);
  }
}

// ---------- зона отдыха: барбекю, стол, скамейки ----------
function propBBQ(g, sink, { x, z, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.5), matInk);
  stand.position.y = 0.45;
  grp.add(outlined(stand));
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.22, 12), matRoofDark);
  bowl.position.y = 1.0;
  grp.add(outlined(bowl));
  const lid = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), matInk);
  lid.position.y = 1.1;
  grp.add(outlined(lid));
  g.add(grp);
  shBox(sink, x, z, 0.9, 0.7, 1.2, yaw);
  return grp;
}
function propTable(g, sink, { x, z, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 0.9), matWood);
  top.position.y = 0.72;
  grp.add(outlined(top));
  for (const lx of [-0.55, 0.55]) for (const lz of [-0.32, 0.32]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), matWoodDark);
    leg.position.set(lx, 0.35, lz);
    grp.add(outlined(leg));
  }
  g.add(grp);
  shBox(sink, x, z, 1.5, 1.0, 0.8, yaw);
  return grp;
}

// ---------- крыльцо: площадка со ступенью и перилами (без навеса, чтобы не закрывать дверь) ----------
// след крыльца у дома: открытое крыльцо — две бетонные ступени по ширине двери,
// от линии фасада; крытая веранда — свой прямоугольник из данных участка
function porchFootprint(P) {
  if (P.covered) return { x: P.x, z: P.z, w: P.w, d: P.d };
  const d = 0.88; // 0.24 м занимает дверная рама, дальше две ступени по 0.32 м
  return { x: P.x, z: plot.lines.house_front + d / 2, w: 1.2, d };
}

function stepFootprint(porch) {
  const width = porch.steps_w || 1.4;
  return porch.steps_side === 'right'
    ? { x: porch.x + porch.w / 2 + 0.32, z: porch.steps_z ?? porch.z, w: 0.64, d: width }
    : { x: porch.steps_x ?? porch.x, z: porch.z + porch.d / 2 + 0.32, w: width, d: 0.64 };
}

const matStoop = toon(0xe4d9bf);
matStoop.map = textureWall;
// крыльцо: бетонные ступени (2 по 0.17 м, ближняя к дому выше) по ширине двери
// и небольшой козырёк над дверью; без деревянных стоек
function propPorch(g, sink, P) {
  const fp = porchFootprint(P), hf = plot.lines.house_front;
  const grp = new THREE.Group();
  // Верхняя ступень стоит на нижней плите, без совпадающих боковых граней.
  for (const [z, y, depth] of [[fp.d / 2, 0.085, fp.d], [(fp.d - 0.32) / 2, 0.255, fp.d - 0.32]]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(fp.w, 0.17, depth), matStoop);
    st.position.set(fp.x, y, hf + z);
    grp.add(outlined(st));
  }
  // козырёк: тонкая плита на уровне верха наличника, без опор
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(fp.w + 0.4, 0.08, 0.7), matRoof);
  canopy.position.set(fp.x, 2.45, hf + 0.35);
  grp.add(outlined(canopy));
  g.add(grp);
  shBox(sink, fp.x, fp.z, fp.w, fp.d, 0.34);
  return grp;
}

// ---------- крытая веранда пригорода: настил, столбики, навес, ступени ----------
function propVeranda(g, sink, { x, z, w, d, steps_x = x, steps_w = 1.4, railing = false }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  const DECK = 0.35, ROOF_Y = 2.6;
  const lowY = ROOF_Y - 0.22;              // низ ската у внешнего края
  // настил из досок
  const deck = new THREE.Mesh(new THREE.BoxGeometry(w, DECK, d), matWood);
  deck.position.y = DECK / 2;
  grp.add(outlined(deck));
  for (let i = 1; i < Math.round(w / 0.32); i++) {
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, d - 0.06), matWoodDark);
    seam.position.set(-w / 2 + i * 0.32, DECK + 0.007, 0);
    grp.add(seam);
  }
  // столбики вдоль внешнего края (к улице)
  const nPosts = w >= 7 ? 6 : 5;
  const postX = [];
  for (let i = 0; i < nPosts; i++) postX.push(-w / 2 + 0.08 + (w - 0.16) * i / (nPosts - 1));
  for (const px of postX) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, lowY - DECK, 0.12), matFence);
    post.position.set(px, DECK + (lowY - DECK) / 2, d / 2 - 0.06);
    grp.add(post);
  }
  // перила между столбиками, кроме проёма ступеней
  if (railing) {
    const sx = steps_x - x;
    for (let i = 0; i < postX.length - 1; i++) {
      const a = postX[i], b = postX[i + 1], cx = (a + b) / 2;
      if (Math.abs(cx - sx) < steps_w / 2 + 0.1) continue;
      for (const ry of [0.9, 0.5]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(b - a - 0.12, 0.06, 0.05), matFence);
        rail.position.set(cx, DECK + ry, d / 2 - 0.06);
        grp.add(rail);
      }
    }
  }
  // навес: скат 10° к улице
  const roofMesh = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.12, d + 0.4), matRoof);
  const roofUV = roofMesh.geometry.attributes.uv;
  for (let i = 0; i < roofUV.count; i++) {
    roofUV.setXY(i, roofUV.getX(i) * (w + 0.4) / 1.68, roofUV.getY(i) * (d + 0.4) / 1.76);
  }
  roofMesh.position.y = ROOF_Y + 0.09;
  roofMesh.rotation.x = 10 * Math.PI / 180;
  grp.add(outlined(roofMesh));
  const steps = stepFootprint(plot.porch);
  const side = plot.porch.steps_side === 'right';
  for (const [offset, hh] of [[-0.16, 0.34], [0.16, 0.17]]) {
    const sw = side ? 0.32 : steps.w, sd = side ? steps.d : 0.32;
    const px = steps.x + (side ? offset : 0), pz = steps.z + (side ? 0 : offset);
    const st = new THREE.Mesh(new THREE.BoxGeometry(sw, hh, sd), matWood);
    st.position.set(px - x, hh / 2, pz - z);
    grp.add(outlined(st));
    shBox(sink, px, pz, sw, sd, hh);
  }
  g.add(grp);
  shBox(sink, x, z, w, d + 0.6, ROOF_Y + 0.1);
  return grp;
}

// ---------- бледные соседние дома за забором (фон) ----------
function propGhostHouse(g, { x, z, w = 7, d = 6, h = 3.0, roofH = 1.8, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matGhostFill);
  body.position.y = h / 2;
  grp.add(body);
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 - 0.3, 0);
  shape.lineTo(w / 2 + 0.3, 0);
  shape.lineTo(0, roofH);
  shape.closePath();
  const rgeo = new THREE.ExtrudeGeometry(shape, { depth: d + 0.6, bevelEnabled: false });
  rgeo.translate(0, 0, -(d + 0.6) / 2);
  const roof = new THREE.Mesh(rgeo, matGhostPicket);
  roof.position.y = h;
  grp.add(roof);
  g.add(grp);
  return grp;
}
function propGhostTree(g, { x, z, s = 1 }) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * s, 0.2 * s, 1.6 * s, 7), matGhostFill);
  trunk.position.set(x, 0.8 * s, z);
  g.add(trunk);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(1.0 * s, 10, 7), matGhostPicket);
  crown.position.set(x, 1.9 * s, z);
  crown.scale.y = 0.9;
  g.add(crown);
}

function propMailbox(g, sink, { x, z, yaw = 0 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.rotation.y = yaw;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.1), matWoodDark);
  post.position.y = 0.52;
  grp.add(outlined(post));
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, 0.44), matRoof);
  box.position.y = 1.17;
  grp.add(outlined(box));
  const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.06), matShirt);
  flag.position.set(0.17, 1.3, 0.14);
  grp.add(flag);
  g.add(grp);
  // Проецируем стойку, ящик и флажок с их собственных высот.
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const part of [post, box, flag]) {
    const { width, height, depth } = part.geometry.parameters;
    const p = part.position;
    shBox(sink, x + p.x * c + p.z * s, z - p.x * s + p.z * c,
      width, depth, p.y + height / 2, yaw, Math.max(0, p.y - height / 2));
  }
  return grp;
}

// дорога вдоль нижней стороны экрана (+z) с бордюром и разметкой
function propRoad(g, { hz, gap = 4.2, width = 5.4, z0 = null, dashes = true }) {
  const hx = LAWN_W / 2;
  const r0 = z0 ?? hz + gap, z1 = r0 + width;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2 + 300, width), matAsphalt);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.02, (r0 + z1) / 2);
  g.add(road);
  for (const [zc, w] of [[r0, 0.2], [z1, 0.2]]) {
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(hx * 2 + 300, 0.1, w), matKerb);
    kerb.position.set(0, 0.02, zc);
    g.add(kerb);
  }
  if (!dashes) return;
  for (let x = -hx - 150; x <= hx + 150; x += 3.4) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.16), matRoadDash);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(x, -0.015, (r0 + z1) / 2);
    g.add(dash);
  }
}

// сад вокруг двора: сзади и по бокам (со стороны улицы остаётся тротуар).
// Прямоугольники не перекрываются — иначе на стыке плоскостей z-fighting швом.
function propGardenRing(g, { hx, hz }) {
  const gardenRect = (x0, x1, z0, z1) => propGarden(g, {
    x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0),
  });
  const near = 0.95;                     // отступ от штакетника
  gardenRect(-hx - 10, hx + 10, -hz - 12, -hz - near);     // сзади
  gardenRect(-hx - 10, -hx - near, -hz - near, hz + 2.5);  // слева
  gardenRect(hx + near, hx + 10, -hz - near, hz + 2.5);    // справа
}

// подъездная дорожка: узкая асфальтовая полоса от ворот к дому/гаражу,
// с бордюрами по бокам и продолжением до кромки дороги
function propDrive(g, d) {
  const zEnd = LAWN_D / 2 + 2.35;                // кромка дороги за воротами (на асфальт не заезжаем)
  const z1 = d.z + d.d / 2;
  const slab = (w, dd, x, z, y) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, dd), matAsphalt);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    g.add(m);
  };
  slab(d.w, d.d, d.x, d.z, 0.0045);
  if (z1 < zEnd) slab(d.w, zEnd - z1, d.x, (z1 + zEnd) / 2, 0.004);
  for (const sx of [-1, 1]) {
    const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, d.d), matKerb);
    kerb.position.set(d.x + sx * (d.w / 2 + 0.07), 0.02, d.z);
    g.add(kerb);
  }
}

// гараж: коробка с крышей и воротами к дорожке
function propGarage(g, sink, r) {
  const grp = propHouse(g, sink, { x: r.x, z: r.z, w: r.w, d: r.d, h: r.h, roofH: r.roofH, facade: false, roofMat: matRoofOut, chimney: false });
  const door = new THREE.Mesh(new THREE.BoxGeometry(r.w * 0.74, r.h * 0.78, 0.12), matWoodDark);
  door.position.set(0, r.h * 0.42, r.d / 2 + 0.08);
  grp.add(door);
  // полосы лежат ровно на лицевой грани ворот (2 см), без совпадающих плоскостей
  for (let i = 1; i < 4; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(r.w * 0.75, 0.05, 0.02), matWood);
    strip.position.set(0, r.h * 0.42 - r.h * 0.39 + (i * r.h * 0.78) / 4, r.d / 2 + 0.15);
    grp.add(strip);
  }
  return grp;
}

// гараж пригорода: ворота открыты — настоящий проём, внутри темно (F9a)
// интерьер гаража: светлые поверхности, свет идёт от проёма, вглубь затухает
// вершинным цветом (без источников света); материал без освещения
const matGarageLit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
// плоскость интерьера с вершинным градиентом: у проёма (+z) светлее, у задней стены
// темнее; к потолку чуть темнее. d — глубина гаража, H — высота стен
function garageLitPlane(grp, pw, ph, px, py, pz, rx, ry, base, d, H) {
  const geo = new THREE.PlaneGeometry(pw, ph, 6, 6);
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0));
  m.setPosition(px, py, pz);
  geo.applyMatrix4(m);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const c = new THREE.Color(base);
  for (let i = 0; i < pos.count; i++) {
    const depth = THREE.MathUtils.clamp((d / 2 - pos.getZ(i)) / d, 0, 1);
    const hN = THREE.MathUtils.clamp(pos.getY(i) / H, 0, 1);
    const k = (1 - 0.55 * depth) * (0.9 + 0.1 * hN);
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  grp.add(new THREE.Mesh(geo, matGarageLit));
}
function propGarageOpen(g, sink, { x, z, w, d, wall = 0.2 }) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  const H = 2.5, t = wall, OPEN_H = 2.2;
  const iw = w - 2 * t, id = d - 2 * t;
  for (const [bw, bd, bx, bz] of [[w, t, 0, -d / 2 + t / 2], [t, d, -w / 2 + t / 2, 0], [t, d, w / 2 - t / 2, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, H, bd), matWall);
    m.position.set(bx, H / 2, bz);
    grp.add(outlined(m));
  }
  // перемычка над проёмом: дыра настоящая, чёрной панели больше нет
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(w, H - OPEN_H, t), matWall);
  lintel.position.set(0, OPEN_H + (H - OPEN_H) / 2, d / 2 - t / 2);
  grp.add(outlined(lintel));
  // светлый интерьер: внутренние грани стен, бетонный пол и потолок с затуханием к глубине
  garageLitPlane(grp, iw, H, 0, H / 2, -d / 2 + t + 0.002, 0, 0, 0xefe9d6, id, H);
  garageLitPlane(grp, id, H, -w / 2 + t + 0.002, H / 2, 0, 0, Math.PI / 2, 0xefe9d6, id, H);
  garageLitPlane(grp, id, H, w / 2 - t - 0.002, H / 2, 0, 0, -Math.PI / 2, 0xefe9d6, id, H);
  garageLitPlane(grp, iw, id, 0, 0.006, 0, -Math.PI / 2, 0, 0xd9d3c3, id, H);
  garageLitPlane(grp, iw, id, 0, 2.2, 0, Math.PI / 2, 0, 0xf6f2e6, id, H);
  // немного вещей: стеллаж у левой стены, канистра на нижней полке, шланг на полу
  const shelfX = -w / 2 + t + 0.25, shelfZ = -d / 2 + t + 0.22;
  for (const sy of [0.55, 1.15, 1.7]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.035, 0.4), matWood);
    board.position.set(shelfX, sy, shelfZ);
    grp.add(outlined(board));
  }
  for (const px of [-0.43, 0.43]) {
    const up = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.7, 0.04), matWoodDark);
    up.position.set(shelfX + px, 0.85, shelfZ + 0.16);
    grp.add(up);
  }
  const canister = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 12), toon(0xc8452b));
  canister.position.set(shelfX - 0.2, 0.55 + 0.018 + 0.15, shelfZ);
  grp.add(outlined(canister));
  const hose = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.022, 8, 28), matInk);
  hose.rotation.x = Math.PI / 2;
  hose.position.set(w / 2 - t - 0.4, 0.03, 0.1);
  grp.add(hose);
  // поднятая подъёмная дверь: панель под потолком у входа, видна снизу через проём
  const upDoor = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.05, 2.0), matWall);
  upDoor.position.set(0, 2.34, d / 2 - 1.0);
  grp.add(outlined(upDoor));
  // односкатная крыша: высокий край у стены дома, скат наружу, свес 0.3 с трёх сторон и 0 у дома
  const hx = (plot.house && plot.house.x > x) ? 1 : -1;
  const hiY = H + 0.6, loY = H + 0.05;
  const xHi = hx * (w / 2), xLo = -hx * (w / 2 + 0.3);
  const len = Math.abs(xLo - xHi);
  const ang = Math.atan2(hiY - loY, len);
  const roofMesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, d + 0.6), matRoofOut);
  roofMesh.rotation.z = hx * ang;
  roofMesh.position.set((xHi + xLo) / 2, (hiY + loY) / 2, 0);
  grp.add(outlined(roofMesh));
  g.add(grp);
  shBox(sink, x, z, w, d, H + 0.7);
  return grp;
}

// ---------- композиция участков ----------
// дорога снизу, дом сверху, драйвей от ворот к гаражу/дому, газон перед домом;
// всё, что не газон — плитка, бетонная площадка, гравий, кусты, зона барбекю
function buildEstate(g, sink) {
  const P = plot;

  // покрытия
  for (const r of (P.gravel || [])) propGravel(g, r);
  if (P.patio) propConcrete(g, P.patio);
  if (P.path) propConcrete(g, P.path);
  if (P.drive) propDrive(g, P.drive);
  if (P.apron) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(P.apron.w, P.apron.d), matAsphalt);
    m.rotation.x = -Math.PI / 2;
    m.position.set(P.apron.x, 0.0045, P.apron.z);
    g.add(m);
  }

  // постройки
  if (P.house) propHouse(g, sink, { x: P.house.x, z: P.house.z, w: P.house.w, d: P.house.d,
    h: P.house.h, roofH: P.house.roofH, yaw: 0, floors: P.house.floors || 1 });
  for (const ga of (P.garages || [])) propGarage(g, sink, ga);
  if (P.porch) propPorch(g, sink, P.porch);

  // зона отдыха
  if (P.bbq) propBBQ(g, sink, P.bbq);
  if (P.table) propTable(g, sink, P.table);
  if (P.bench) propBench(g, sink, { ...P.bench, yaw: P.bench.yaw || 0 });

  // улица за забором (в бледной копии участка её не дублируем)
  if (!ghostBuild) propRoad(g, { hz: LAWN_D / 2, gap: 2.4, width: 6.0 });

  (P.trees || []).forEach(([x, z], i) => {
    propTree(g, sink, { x, z, s: 0.9 + ((i * 7) % 5) / 14 });
  });
  (P.bushes || []).forEach(([x, z], i) => {
    propBush(g, sink, { x, z, s: 0.85 + ((i * 5) % 4) / 12 });
  });
}

// ---------- пригород: улица, покрытия, постройки, посадки ----------
function propFlat(g, w, d, x, z, mat, y) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  if (mat === matSoil) {
    const uv = m.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
    }
  }
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

function buildSuburb(g, sink) {
  const P = plot, L = P.lines, S = P.street;
  // тротуар и городская полоса тянутся вдоль всей улицы; дорога — от бордюра
  const HALF = 60;
  propFlat(g, HALF * 2, P.sidewalk.d, 0, P.sidewalk.z, matConcrete, 0.008);
  propFlat(g, HALF * 2, P.verge.d, 0, P.verge.z, matGarden, 0.007);
  propRoad(g, { z0: L.curb, width: S.width, dashes: false });

  // покрытия участка
  if (P.drive) propFlat(g, P.drive.w, P.drive.d, P.drive.x, P.drive.z, matConcrete, 0.012);
  for (const wk of (P.walks || [])) propFlat(g, wk.w, wk.d, wk.x, wk.z, matConcrete, 0.011);
  for (const r of (P.gravel || [])) propGravel(g, r);            // отсыпка по фасаду
  for (const b of (P.beds || [])) {
    if (b.w && b.d) propFlat(g, b.w, b.d, b.x, b.z, matSoil, 0.006);
  }
  // грядки за внутренним забором (вместо продолжения дорожки)
  for (const b of (P.inner_beds || [])) {
    propFlat(g, b.w, b.d, b.x, b.z, matSoil, 0.006);
    for (const [dx, dz, w, d] of [[0, b.d / 2, b.w, 0.06], [0, -b.d / 2, b.w, 0.06],
                                  [b.w / 2, 0, 0.06, b.d], [-b.w / 2, 0, 0.06, b.d]]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), matWood);
      edge.position.set(b.x + dx, 0.07, b.z + dz);
      g.add(outlined(edge));
    }
    for (const px of [-b.w / 4, b.w / 4]) propBush(g, sink, { x: b.x + px, z: b.z, s: 0.4 });
  }
  // лунки и клумбы: диск мульчи и тонкое кольцо-бортик
  for (const h of (P.holes || [])) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(h.r, 40), matSoil);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(h.x, 0.0065, h.z);
    g.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.r, h.r + 0.06, 40), matKerb);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(h.x, 0.009, h.z);
    g.add(ring);
  }

  // дом
  if (P.house) {
    const fl = P.house.floors || 1;
    const px = P.porch ? (P.porch.steps_x != null ? P.porch.steps_x : P.porch.x) : P.house.x;
    propHouse(g, sink, { x: P.house.x, z: P.house.z, w: P.house.w, d: P.house.d,
      h: fl >= 2 ? 5.8 : 3.0, roofH: P.house.roof === 'hip' ? 2.2 : 1.9,
      roof: P.house.roof || 'gable-front', floors: fl, facade: true,
      door: { x: px - P.house.x } });
  }
  for (const ga of (P.garages || [])) propGarageOpen(g, sink, ga);
  if (P.porch) {
    if (P.porch.covered) propVeranda(g, sink, P.porch);
    else propPorch(g, sink, P.porch);
  }

  // деревья и кусты
  for (const t of (P.trees || [])) propTreeV2(g, sink, t);
  for (const b of (P.bushes || [])) propBush(g, sink, { x: b.x, z: b.z, s: b.r / 0.72 });
  // кусты по кругу островной клумбы
  for (const b of (P.beds || [])) {
    if (isIslandBed(b)) for (const ib of islandBushes(b)) propBush(g, sink, ib);
  }
  // сад за внутренним забором: грядки с бортиком, кусты и деревце
  const garden = innerGarden();
  if (garden) {
    for (const b of garden.beds) {
      propFlat(g, b.w, b.d, b.x, b.z, matSoil, 0.006);
      for (const [dx, dz, w, d] of [[0, b.d / 2, b.w, 0.06], [0, -b.d / 2, b.w, 0.06],
                                    [b.w / 2, 0, 0.06, b.d], [-b.w / 2, 0, 0.06, b.d]]) {
        const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), matWood);
        edge.position.set(b.x + dx, 0.07, b.z + dz);
        g.add(outlined(edge));
      }
      for (const px of [-b.w / 4, b.w / 4]) propBush(g, sink, { x: b.x + px, z: b.z, s: 0.45 });
    }
    for (const b of garden.bushes) propBush(g, sink, { x: b.x, z: b.z, s: b.r / 0.72 });
    for (const t of garden.trees) propTreeV2(g, sink, t);
  }
  if (P.mailbox) propMailbox(g, sink, P.mailbox);

  // тень глухого забора: та же проекция по солнцу, что у прочих предметов
  for (const s of suburbFences().wood) {
    shBox(sink, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2,
      Math.max(0.12, Math.abs(s.x1 - s.x0)), Math.max(0.12, Math.abs(s.z1 - s.z0)), 1.8);
  }

  // соседи по улице: контурные дома карандашом, без теней и препятствий
  buildNeighbors(g);
}

// ---------- стадион настоящего размера (D2) ----------
// Разметка: плоскость над травой, линии считаются аналитически во фрагментном
// шейдере в метрах поля — ровные на любом масштабе, без текстуры и «лесенки».
function propMarkings(g, P) {
  const M = P.markings, pitch = P.pitch, lawn = P.lawns[0];
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uPitch: { value: new THREE.Vector2(pitch.w / 2, pitch.d / 2) },
      uPenalty: { value: new THREE.Vector2(M.penalty_area[0], M.penalty_area[1]) },
      uGoalArea: { value: new THREE.Vector2(M.goal_area[0], M.goal_area[1]) },
      uCircle: { value: M.center_circle_r },
      uCorner: { value: M.corner_arc_r },
      uLine: { value: M.line_width / 2 },
      uSpot: { value: M.penalty_spot },
      uSpotR: { value: M.center_spot_r },
      uPenaltySpotR: { value: M.penalty_spot_r },
      uAlpha: { value: 0.92 },
      // маска среза — те же юниформы, что у газона (F9a): на нескошенном разметка тусклее
      uMask: groundUniforms.uMask,
      uMaskRect: groundUniforms.uMaskRect,
      uMaskTexel: groundUniforms.uMaskTexel,
    },
    vertexShader: /* glsl */`
      varying vec2 vP;
      varying vec3 vWorld;
      void main() {
        vP = position.xy;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vP;
      varying vec3 vWorld;
      uniform sampler2D uMask;
      uniform vec4 uMaskRect;
      uniform vec2 uMaskTexel;
      uniform vec2 uPitch;
      uniform vec2 uPenalty;
      uniform vec2 uGoalArea;
      uniform float uCircle;
      uniform float uCorner;
      uniform float uLine;
      uniform float uSpot;
      uniform float uSpotR;
      uniform float uPenaltySpotR;
      uniform float uAlpha;

      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      // гладкий шум для изъеденной кромки линии на нескошенном
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                   mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float sdBox(vec2 p, vec2 b) {
        vec2 q = abs(p) - b;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
      }

      void main() {
        vec2 p = vP;
        vec2 h = uPitch;
        float d = abs(sdBox(p, h));                              // рамка поля
        d = min(d, abs(p.x));                                    // средняя линия
        d = min(d, abs(length(p) - uCircle));                    // центральный круг
        float outsidePenalty = 0.0;
        for (int i = 0; i < 2; i++) {
          float s = i == 0 ? -1.0 : 1.0;
          d = min(d, abs(sdBox(p - vec2(s * (h.x - uPenalty.x * 0.5), 0.0), uPenalty * 0.5)));
          d = min(d, abs(sdBox(p - vec2(s * (h.x - uGoalArea.x * 0.5), 0.0), uGoalArea * 0.5)));
          // дуга штрафной: окружность r = uCircle вокруг 11-м точки, только вне штрафной
          float arc = abs(length(p - vec2(s * (h.x - uSpot), 0.0)) - uCircle);
          float outsideArc = step(abs(p.x), h.x - uPenalty.x);
          d = min(d, mix(1e6, arc, outsideArc));
        }
        // угловые дуги: четверть окружности внутри поля
        for (int i = 0; i < 4; i++) {
          float sx = (i == 0 || i == 3) ? -1.0 : 1.0;
          float sz = i < 2 ? -1.0 : 1.0;
          vec2 cc = vec2(sx * h.x, sz * h.y);
          float ca = abs(length(p - cc) - uCorner);
          float inside = step(p.x * sx, h.x) * step(p.y * sz, h.y);
          d = min(d, mix(1e6, ca, inside));
        }
        // маска среза: трава закрывает краску на нескошенном
        vec2 muv = vec2((vWorld.x - uMaskRect.x) / uMaskRect.z, (uMaskRect.y - vWorld.z) / uMaskRect.w);
        float mowed = smoothstep(0.45, 0.55, texture2D(uMask, clamp(muv, 0.0, 1.0)).r);
        float hwEff = uLine * mix(0.75 + 0.25 * vnoise(vWorld.xz * 14.0), 1.0, mowed);
        float aa = max(fwidth(d), 0.0015);
        float a = 1.0 - smoothstep(hwEff - aa, hwEff + aa, d);
        a *= mix(0.45, 1.0, mowed);
        // точки: центральная и 11-метровые — заливкой
        float c0 = length(p);
        a = max(a, 1.0 - smoothstep(uSpotR - aa, uSpotR + aa, c0));
        for (int i = 0; i < 2; i++) {
          float s = i == 0 ? -1.0 : 1.0;
          float c1 = length(p - vec2(s * (h.x - uSpot), 0.0));
          a = max(a, 1.0 - smoothstep(uPenaltySpotR - aa, uPenaltySpotR + aa, c1));
        }
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(1.0), a * uAlpha);
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(lawn.w, lawn.d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(lawn.x, 0.075, lawn.z);   // выше травы, ниже теней предметов
  m.renderOrder = 3;
  m.frustumCulled = false;
  shadowSkip.push(m);           // разметка — декаль: в карту теней ей нельзя
  g.add(m);
  return m;
}

// ---------- трибуны ----------
const STAND_COLORS = { concrete: 0xd9cfb2, seatA: 0xfcb715, seatB: 0xcf472a, wall: 0xf8efc6, roof: 0x7f8c74 };
const matStandBase = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradTex });

function standBox(parts, w, h, d, x, y, z, color, rotX = 0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const n = geo.attributes.position.count;
  const col = new THREE.Color(color);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (rotX) geo.rotateX(rotX);
  geo.translate(x, y, z);
  parts.push(geo);
}

// ступенчатая трибуна лицом к полю: ряды растут в локальную +z, низ у -z
function propStadiumStand(g, sink, st) {
  const faces = st.faces || '+z';
  // в JSON w×d — прямоугольник в мировых осях: у торцевых трибун длина по x,
  // у боковых — по z. В локальных осях трибуны длина всегда по x, глубина по z.
  const alongX = faces === '-z' || faces === '+z';
  const w = alongX ? st.w : st.d, d = alongX ? st.d : st.w;
  const rows = st.rows, rd = st.row_d || 0.8, rh = st.row_h || 0.4;
  const yaw = faces === '+z' ? Math.PI : faces === '-z' ? 0 : faces === '+x' ? -Math.PI / 2 : Math.PI / 2;
  const grp = new THREE.Group();
  grp.position.set(st.x, 0, st.z);
  grp.rotation.y = yaw;
  const parts = [];
  const uFront = -d / 2;
  const lastY = 1.0 + (rows - 1) * rh;
  // ступени: ряд i — бетонная масса до высоты 1.0 + i*row_h.
  // Первый ряд сам образует переднюю стенку; отдельный парапет здесь
  // дублировал его объём и давал coplanar-поверхности на y=1.
  for (let i = 0; i < rows; i++) {
    const h = 1.0 + i * rh;
    standBox(parts, w, h, rd, 0, h / 2, uFront + (i + 0.5) * rd, STAND_COLORS.concrete);
  }
  // проход сверху и задняя стенка
  const uWalk = uFront + rows * rd;
  standBox(parts, w, lastY, d / 2 - uWalk, 0, lastY / 2, (uWalk + d / 2) / 2, STAND_COLORS.concrete);
  standBox(parts, w, 1.4, 0.2, 0, lastY + 0.7, d / 2 - 0.1, STAND_COLORS.wall);
  // сиденья через ряд + лестницы-проходы каждые 12 м
  const aisles = [];
  for (let x = -w / 2 + 12; x < w / 2 - 1.2; x += 12) aisles.push(x);
  const segs = [];
  let x0 = -w / 2 + 0.1;
  for (const ax of aisles) { segs.push([x0, ax - 0.6]); x0 = ax + 0.6; }
  segs.push([x0, w / 2 - 0.1]);
  const seatD = 0.45, seatH = 0.15;
  for (let i = 0; i < rows; i++) {
    const y = 1.0 + i * rh;
    const color = i % 2 === 0 ? STAND_COLORS.seatA : STAND_COLORS.seatB;
    for (const [a, b] of segs) {
      if (b - a < 0.3) continue;
      standBox(parts, b - a, seatH, seatD, (a + b) / 2, y + seatH / 2,
        uFront + i * rd + seatD / 2 + 0.05, color);
    }
  }
  // козырёк главной трибуны: наклонная плита от 2 м перед первым рядом до задней стены
  if (st.roof) {
    const topY = rows * rh + 5;
    const uA = uFront - 2, uB = d / 2;
    const rise = 1.5;
    const len = Math.hypot(uB - uA, rise);
    const ang = Math.atan2(rise, uB - uA);
    standBox(parts, w, 0.12, len, 0, topY - rise / 2 + 0.06, (uA + uB) / 2, STAND_COLORS.roof, -ang);
    for (let x = -w / 2 + 6; x <= w / 2 - 6 + 0.01; x += 12) {
      standBox(parts, 0.25, topY, 0.25, x, topY / 2, d / 2 - 0.3, STAND_COLORS.concrete);
    }
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach(q => q.dispose());
  const mesh = new THREE.Mesh(merged, matStandBase.clone());
  grp.add(outlined(mesh));
  g.add(grp);
  shBox(sink, st.x, st.z, st.w, st.d, st.roof ? rows * rh + 5 : lastY + 1.4);   // прямоугольник уже в мировых осях
  return { grp, mesh, top: st.roof ? rows * rh + 5 : lastY + 1.4 };
}

// ---------- ворота FIFA ----------
function propStadiumGoal(g, sink, gl, spec) {
  const side = gl.side || Math.sign(gl.x) || 1;      // за линией ворот: +x у правых, -x у левых
  const grp = new THREE.Group();
  grp.position.set(gl.x, 0, gl.z);
  grp.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;   // локальный +z — к полю
  const half = spec.inner_w / 2 + spec.post;         // оси штанг: 3.72
  const H = spec.inner_h;
  const dTop = spec.net_depth_top, dBot = spec.net_depth_bottom;
  const post = (x, z, h, r = spec.post / 2) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), matWhite);
    m.position.set(x, h / 2, z);
    grp.add(outlined(m));
    return m;
  };
  post(-half, spec.post / 2, H); post(half, spec.post / 2, H);     // задняя кромка ровно на линии
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(spec.post / 2, spec.post / 2, half * 2, 10), matWhite);
  bar.rotation.z = Math.PI / 2;                    // перекладина вдоль ширины ворот (локальная x)
  bar.position.set(0, H + spec.post / 2, spec.post / 2);
  grp.add(outlined(bar));
  // задние стойки-рамы и трубы каркаса
  const tube = (a, b, r = 0.025) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 6), matWhite);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    grp.add(m);
  };
  for (const sx of [-half, half]) {
    tube(new THREE.Vector3(sx, 0, 0), new THREE.Vector3(sx, 0, -dBot));
    tube(new THREE.Vector3(sx, H, -dTop), new THREE.Vector3(sx, 0, -dBot));
    tube(new THREE.Vector3(sx, H, 0), new THREE.Vector3(sx, H, -dTop));
  }
  tube(new THREE.Vector3(-half, 0, -dBot), new THREE.Vector3(half, 0, -dBot));
  tube(new THREE.Vector3(-half, H, -dTop), new THREE.Vector3(half, H, -dTop));
  // сетка: крыша, задняя стенка, бока — LineSegments ячейкой net_mesh
  const cell = spec.net_mesh || 0.12;
  const pts = [];
  const seg = (a, b) => { pts.push(a[0], a[1], a[2], b[0], b[1], b[2]); };
  for (let z = 0; z >= -dTop - 1e-6; z -= cell) seg([-half, H, z], [half, H, z]);
  for (let x = -half; x <= half + 1e-6; x += cell) seg([x, H, 0], [x, H, -dTop]);
  const backLen = Math.hypot(dBot - dTop, H);
  const tStep = cell / backLen;
  for (let t = 0; t <= 1 + 1e-6; t += tStep) {
    const z = -dTop - (dBot - dTop) * t, y = H * (1 - t);
    seg([-half, y, z], [half, y, z]);
  }
  for (let x = -half; x <= half + 1e-6; x += cell) seg([x, H, -dTop], [x, 0, -dBot]);
  for (const sx of [-half, half]) {
    // бока: вертикали и горизонтали между штангой и задней стенкой
    for (let z = 0; z >= -dBot - 1e-6; z -= cell) {
      const yTop = z >= -dTop ? H : H * (1 - (-z - dTop) / (dBot - dTop));
      seg([sx, 0, z], [sx, yTop, z]);
    }
    for (let y = cell; y < H; y += cell) {
      const zb = y >= H - 1e-6 ? -dTop : -dTop - (dBot - dTop) * (1 - y / H);
      seg([sx, y, 0], [sx, y, zb]);
    }
  }
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const net = new THREE.LineSegments(netGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
  shadowSkip.push(net);
  grp.add(net);
  g.add(grp);
  shBox(sink, gl.x, gl.z, spec.net_depth_bottom, spec.inner_w, H * 0.5, 0);
  return grp;
}

// ---------- рекламные щиты, дорожка ----------
// щиты: 4 м от линий поля, панели 6 м чередующихся цветов, разрыв 7 м напротив ворот
function stadiumBoardPanels(P) {
  const B = P.boards, pitch = P.pitch, lawn = P.lawns[0];
  const off = B.offset_from_line, pw = B.panel_w;
  const colors = B.colors.map(c => new THREE.Color(c).getHex());
  const panels = [];
  // боковые: 4 м от боковой линии — это ещё на траве? нет: трава +3 м, значит 4 м уже на дорожке
  const zSide = pitch.d / 2 + off;                       // 34 + 4 = 38 — на бетоне (37..41)
  const xEnd = lawn.w / 2 + 0.3;                         // 57.8 — на дорожке (57.5..61.5)
  const nSide = Math.max(1, Math.round((2 * xEnd) / pw));
  const sideW = (2 * xEnd) / nSide;
  for (const sz of [-1, 1]) {
    for (let i = 0; i < nSide; i++) {
      const x = -xEnd + (i + 0.5) * sideW;
      panels.push({ x, z: sz * zSide, w: sideW, d: 0.15, color: colors[i % colors.length] });
    }
  }
  // за воротами: разрыв 7 м напротив ворот
  const runZ = (lawn.d / 2 + 0.3 - 3.5);                 // от 3.5 до 37.3
  for (const sx of [-1, 1]) {
    const n = Math.max(1, Math.round(runZ / pw));
    const panelD = runZ / n;
    for (let i = 0; i < n; i++) {
      const z = 3.5 + (i + 0.5) * panelD;
      panels.push({ x: sx * xEnd, z, w: 0.15, d: panelD, color: colors[(i + 1) % colors.length] });
      panels.push({ x: sx * xEnd, z: -z, w: 0.15, d: panelD, color: colors[(i + 1) % colors.length] });
    }
  }
  return panels;
}

function propBoards(g, sink, P) {
  for (const b of stadiumBoardPanels(P)) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, P.boards.h, b.d),
      new THREE.MeshBasicMaterial({ color: b.color }));
    m.position.set(b.x, P.boards.h / 2, b.z);
    shadowSkip.push(m);
    g.add(outlined(m));
    shBox(sink, b.x, b.z, Math.max(b.w, 0.2), Math.max(b.d, 0.2), P.boards.h);
  }
}

function propApron(g, P) {
  const lawn = P.lawns[0], aw = P.apron.width;
  const w = lawn.w, d = lawn.d;
  const rects = [
    { x: 0, z: -(d / 2 + aw / 2), w: w + 2 * aw, d: aw },
    { x: 0, z: d / 2 + aw / 2, w: w + 2 * aw, d: aw },
    { x: -(w / 2 + aw / 2), z: 0, w: aw, d: d },
    { x: w / 2 + aw / 2, z: 0, w: aw, d: d },
  ];
  for (const r of rects) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), matConcrete);
    m.rotation.x = -Math.PI / 2;
    m.position.set(r.x, 0.006, r.z);
    shadowSkip.push(m);
    g.add(m);
  }
}

// ---------- композиция стадиона ----------
function buildStadium(g, sink) {
  const P = plot;
  propApron(g, P);
  propMarkings(g, P);
  propBoards(g, sink, P);
  for (const st of (P.stands || [])) {
    const built = propStadiumStand(g, sink, st);
    if (st.side === 'near' || st.side === 'right') {
      registerStandFade(built.mesh, built.grp, st, built.top);
    }
  }
  for (const gl of (P.goals || [])) propStadiumGoal(g, sink, gl, P.goal_spec);
}
// ---------- проверка планировки участка (приёмка) ----------
// кусты/деревья не под домом и не на газоне, газоны не лезут под строения и за
// предел езды, асфальт не поверх травы, всё внутри забора
function layoutProblems() {
  const P = plot, out = [];
  if (P.kind === 'suburb') return suburbLayoutProblems();
  if (P.kind === 'stadium') return out;   // у стадиона своя геометрия, проверка D1b к нему не относится
  const hx = LAWN_W / 2, hz = LAWN_D / 2;
  const rect = (o, name) => ({ name, x: o.x, z: o.z, w: o.w, d: o.d });
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2))
    * Math.max(0, Math.min(a.z + a.d / 2, b.z + b.d / 2) - Math.max(a.z - a.d / 2, b.z - b.d / 2));
  const edgeGap = (a, b) => {
    const sx = Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2);
    const sz = Math.max(0, Math.abs(a.z - b.z) - (a.d + b.d) / 2);
    return sx > 0 && sz > 0 ? Math.hypot(sx, sz) : Math.max(sx, sz);
  };
  const builds = [];
  if (P.house) builds.push(rect(P.house, 'дом'));
  for (const g of (P.garages || [])) builds.push(rect(g, 'гараж'));

  const veg = [...(P.trees || []).map(([x, z]) => ['дерево', x, z]), ...(P.bushes || []).map(([x, z]) => ['куст', x, z])];
  for (const [kind, x, z] of veg) {
    const box = { x, z, w: 0.9, d: 0.9 };
    for (const b of builds) if (overlap(box, b) > 0) out.push(`${kind} (${x},${z}) внутри ${b.name}`);
    for (const L of P.lawns) {
      if (overlap(box, L) > 0) out.push(`${kind} (${x},${z}) стоит на газоне`);
      else if (kind === 'дерево' && edgeGap({ x, z, w: 0, d: 0 }, L) < 0.72) out.push(`дерево (${x},${z}) ближе 0.72 м к газону (${edgeGap({ x, z, w: 0, d: 0 }, L).toFixed(2)})`);
    }
    if (Math.abs(x) + 0.45 > hx + YARD_PAD || Math.abs(z) + 0.45 > hz + YARD_PAD) out.push(`${kind} (${x},${z}) за забором`);
  }

  for (const L of P.lawns) {
    for (const b of builds) {
      if (overlap(L, b) > 0) out.push(`газон перекрывает ${b.name}`);
      const gap = edgeGap(L, b);
      if (gap < 1.5) out.push(`газон ближе 1.5 м к ${b.name} (${gap.toFixed(2)})`);
    }
    if (Math.abs(L.x) + L.w / 2 > BOUNDS.hx + 0.05) out.push(`газон за пределом езды X (${(Math.abs(L.x) + L.w / 2).toFixed(2)} > ${BOUNDS.hx.toFixed(2)})`);
    if (Math.abs(L.z) + L.d / 2 > BOUNDS.hz + 0.05) out.push(`газон за пределом езды Z (${(Math.abs(L.z) + L.d / 2).toFixed(2)} > ${BOUNDS.hz.toFixed(2)})`);
  }

  const slabs = [];
  if (P.drive) slabs.push(rect(P.drive, 'драйвей'));
  if (P.apron) slabs.push(rect(P.apron, 'площадка у гаражей'));
  if (P.path) slabs.push(rect(P.path, 'дорожка к крыльцу'));
  for (const s of slabs) for (const L of P.lawns) if (overlap(s, L) > 0) out.push(`${s.name} поверх газона`);
  // гравий/бетон/асфальт не должны подлезать под скруглённый угол газона
  const flats = [...slabs, ...(P.gravel || []).map(r => rect(r, 'гравий')),
    ...(P.patio ? [rect(P.patio, 'бетонная площадка')] : [])];
  for (const f of flats) for (const L of P.lawns) {
    const gap = edgeGap(f, L);
    if (gap > 0 && gap < 0.3) out.push(`${f.name} ближе 0.3 м к газону (${gap.toFixed(2)})`);
  }

  const all = [...builds, ...(P.gravel || []).map(r => rect(r, 'гравий')),
    ...(P.patio ? [rect(P.patio, 'бетонная площадка')] : [])];
  for (const r of all) {
    if (Math.abs(r.x) + r.w / 2 > hx + 0.02 || Math.abs(r.z) + r.d / 2 > hz + 0.02) out.push(`${r.name} выходит за забор`);
  }
  // въезд и дорожка к крыльцу намеренно проходят сквозь ворота — проверяем ширину
  for (const s of slabs) {
    if (Math.abs(s.x) + s.w / 2 > hx + 0.02) out.push(`${s.name} шире участка`);
    const crossGate = s.name !== 'площадка у гаражей';
    if (crossGate && P.gate && (s.x - s.w / 2 < P.gate.x0 - 0.3 || s.x + s.w / 2 > P.gate.x1 + 0.3)) out.push(`${s.name} не попадает в ворота`);
  }
  return out;
}

// ---------- честная проверка планировки пригорода (D1b) ----------
// Следы объектов на земле: дом/гараж/веранда/крыльцо/драйвей/дорожки/клумбы —
// прямоугольники, ствол и куст — круги, ящик — 0.4×0.3. Газон не пересекается
// ничем, кроме лунок; посадки не жмутся к забору/дому/гаражу; покрытия и
// постройки не наезжают друг на друга; газон не у забора и не за маской;
// контур соседа не заходит на наш участок.
function suburbLayoutProblems() {
  const P = plot, L = P.lines, out = [];
  const EPS = 1e-6;
  const R = (x, z, w, d, name) => ({ x, z, w, d, name });
  const ov = (a, b) => Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2))
    * Math.max(0, Math.min(a.z + a.d / 2, b.z + b.d / 2) - Math.max(a.z - a.d / 2, b.z - b.d / 2));
  const ptRect = (x, z, r) => {
    const dx = Math.max(Math.abs(x - r.x) - r.w / 2, 0);
    const dz = Math.max(Math.abs(z - r.z) - r.d / 2, 0);
    return Math.hypot(dx, dz);
  };
  const ptSeg = (x, z, s) => {
    const vx = s.x1 - s.x0, vz = s.z1 - s.z0;
    const l2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - s.x0) * vx + (z - s.z0) * vz) / l2));
    return Math.hypot(x - (s.x0 + vx * t), z - (s.z0 + vz * t));
  };
  const rectSeg = (r, s) => {
    let d = Math.min(ptRect(s.x0, s.z0, r), ptRect(s.x1, s.z1, r));
    for (const [px, pz] of [[r.x - r.w / 2, r.z - r.d / 2], [r.x + r.w / 2, r.z - r.d / 2],
                            [r.x + r.w / 2, r.z + r.d / 2], [r.x - r.w / 2, r.z + r.d / 2]]) {
      d = Math.min(d, ptSeg(px, pz, s));
    }
    return d;
  };
  const rectInHole = (a) => (P.holes || []).some(h =>
    Math.hypot(a.x - h.x, a.z - h.z) + Math.hypot(a.w, a.d) / 2 <= h.r + EPS);
  const circleInHole = (c) => (P.holes || []).some(h => Math.hypot(c.x - h.x, c.z - h.z) + c.r <= h.r + EPS);

  // следы: постройки и покрытия, отдельно стволы/кусты и кроны
  const solids = [];
  if (P.house) solids.push(R(P.house.x, P.house.z, P.house.w, P.house.d, 'дом'));
  for (const ga of (P.garages || [])) solids.push(R(ga.x, ga.z, ga.w, ga.d, 'гараж'));
  if (P.porch) {
    const fp = porchFootprint(P.porch);
    solids.push(R(fp.x, fp.z, fp.w, fp.d, P.porch.covered ? 'веранда' : 'крыльцо'));
    if (P.porch.covered) {
      const steps = stepFootprint(P.porch);
      // Ступени стоят на дорожке. Проверяем, что она покрывает их целиком.
      const supported = P.walks.some(w =>
        Math.abs(steps.x - w.x) + steps.w / 2 <= w.w / 2 + EPS &&
        Math.abs(steps.z - w.z) + steps.d / 2 <= w.d / 2 + EPS);
      if (!supported) out.push('ступени выходят за пределы дорожки');
    }
  }
  if (P.drive) solids.push(R(P.drive.x, P.drive.z, P.drive.w, P.drive.d, 'драйвей'));
  (P.walks || []).forEach((w, i) => solids.push(R(w.x, w.z, w.w, w.d, w.name || `дорожка ${i + 1}`)));
  for (const b of (P.beds || [])) if (b.w && b.d) solids.push(R(b.x, b.z, b.w, b.d, 'клумба'));
  if (P.mailbox) solids.push(R(P.mailbox.x, P.mailbox.z, 0.4, 0.3, 'почтовый ящик'));

  const circles = [];
  for (const t of (P.trees || [])) circles.push({ x: t.x, z: t.z, r: t.trunk, name: 'ствол дерева' });
  for (const b of (P.bushes || [])) circles.push({ x: b.x, z: b.z, r: b.r, name: 'куст' });

  const lawns = P.lawns || [];

  // 1. ничего, кроме кроны, не пересекает газон (кроме лунок и того, что в лунке)
  for (const s of solids) {
    if (rectInHole(s)) continue;
    for (const Lw of lawns) {
      if (ov(s, Lw) > EPS) out.push(`${s.name} (${s.x},${s.z}) пересекает газон`);
    }
  }
  for (const c of circles) {
    if (circleInHole(c)) continue;
    for (const Lw of lawns) {
      if (ptRect(c.x, c.z, Lw) < c.r - EPS) out.push(`${c.name} (${c.x},${c.z}) стоит на газоне`);
    }
  }

  // 2. крона не вылезает за забор участка больше чем на 0.3 м (уличные — можно)
  for (const t of (P.trees || [])) {
    const cv = t.canopy || 1.5;
    const street = t.name === 'street tree' || t.z > L.property;
    if (street) continue;
    if (Math.abs(t.x) + cv > P.w / 2 + 0.3) out.push(`крона дерева (${t.x},${t.z}) за боковым забором`);
    if (t.z + cv > L.property + 0.3) out.push(`крона дерева (${t.x},${t.z}) за фасадным забором`);
    if (t.z - cv < -P.d / 2 - 0.3) out.push(`крона дерева (${t.x},${t.z}) за задним забором`);
  }

  // 3. ствол/куст не ближе 0.5 м к забору, дому или гаражу
  const F = suburbFences();
  const segs = [...F.picket, ...F.wood];
  const houses = [];
  if (P.house) houses.push(R(P.house.x, P.house.z, P.house.w, P.house.d, 'дом'));
  for (const ga of (P.garages || [])) houses.push(R(ga.x, ga.z, ga.w, ga.d, 'гараж'));
  for (const c of circles) {
    let min = Infinity, what = '';
    for (const s of segs) { const d = ptSeg(c.x, c.z, s); if (d < min) { min = d; what = 'забору'; } }
    for (const h of houses) { const d = ptRect(c.x, c.z, h); if (d < min) { min = d; what = h.name; } }
    if (min < 0.5 - EPS) out.push(`${c.name} (${c.x},${c.z}) ближе 0.5 м к ${what} (${min.toFixed(2)})`);
  }

  // 4. постройки и покрытия не пересекаются (касаться можно)
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      if (ov(solids[i], solids[j]) > EPS) out.push(`${solids[i].name} и ${solids[j].name} пересекаются`);
    }
  }

  // 5. газон не ближе 0.3 м к забору и не выходит за маску
  for (const Lw of lawns) {
    let min = Infinity;
    for (const s of segs) min = Math.min(min, rectSeg(Lw, s));
    if (min < 0.3 - 1e-3) out.push(`газон (${Lw.x},${Lw.z}) ближе 0.3 м к забору (${min.toFixed(2)})`);
    if (Math.abs(Lw.x) + Lw.w / 2 > 18 + EPS || Math.abs(Lw.z) + Lw.d / 2 > 16 + EPS) {
      out.push(`газон (${Lw.x},${Lw.z}) выходит за маску`);
    }
  }

  // 6. контур соседа не заходит на наш участок
  const our = { x: 0, z: 0, w: P.w, d: P.d };
  for (const nb of (P.neighbors || [])) {
    const c = Math.cos(nb.yaw || 0) >= 0 ? 1 : -1;
    for (const part of neighborParts(nb)) {
      const r = { x: nb.x + c * part.lx, z: nb.z + c * part.lz, w: part.w, d: part.d };
      if (ov(r, our) > EPS) {
        out.push(`соседский ${part.name} (${r.x.toFixed(1)},${r.z.toFixed(1)}) заходит на наш участок`);
      }
    }
  }
  return out;
}

function buildDecor(g, sink) {
  const hx = LAWN_W / 2, hz = LAWN_D / 2;
  if (plot.kind === 'suburb') { buildSuburb(g, sink); return; }
  if (plot.kind === 'stadium') { buildStadium(g, sink); return; }
  if (plot.kind === 'estate') { buildEstate(g, sink); return; }
  propGardenRing(g, { hx, hz });
  if (plotIndex === 1) {
    // садовый участок: дом за газоном, качели, кусты, дорога
    propHouse(g, sink, { x: 1.0, z: -hz - 3.6 - 2.8, w: 8.0, d: 5.6, h: 3.1, yaw: 0.03 });
    propSwing(g, sink, { x: hx + 2.9, z: -1.5, yaw: -0.34 });
    propTree(g, sink, { x: -hx - 3.0, z: -hz - 2.6, s: 1.05 });
    propTree(g, sink, { x: hx + 3.4, z: -hz - 1.4, s: 0.9 });
    propBush(g, sink, { x: -hx - 1.7, z: 2.0, s: 0.95 });
    propBush(g, sink, { x: -4.6, z: -hz - 1.6, s: 0.8 });
    propBush(g, sink, { x: 5.4, z: -hz - 1.6, s: 0.85 });
    propBench(g, sink, { x: -6.8, z: -hz - 1.7, yaw: 0 });
    propRoad(g, { hz, gap: 4.2, width: 5.2 });
  } else {
    // палисадник: дом вплотную, дорога, ящик, скамейка у забора
    propHouse(g, sink, { x: -0.4, z: -hz - 3.4 - 2.6, w: 9.0, d: 5.2, h: 3.0, yaw: 0 });
    propMailbox(g, sink, { x: -hx - 1.4, z: hz - 1.2, yaw: 0.2 });
    propBench(g, sink, { x: hx + 1.7, z: 0.4, yaw: -Math.PI / 2 });
    propBush(g, sink, { x: hx + 1.6, z: -hz - 1.4, s: 0.9 });
    propBush(g, sink, { x: -hx - 1.6, z: -hz - 1.4, s: 0.9 });
    propTree(g, sink, { x: hx + 3.8, z: -hz - 2.8, s: 0.95 });
    propRoad(g, { hz, gap: 3.4, width: 5.4 });
  }
}

// штакетник: одна штакетина = один инстанс, шаг 0.36 м; ворота — проём
function buildFenceInto(g, fx, fz, gate) {
  const picketPos = [];
  for (let x = -fx; x <= fx + 0.001; x += 0.36) {
    if (!(gate && x > gate.x0 && x < gate.x1)) picketPos.push([x, fz, 0]);
    picketPos.push([x, -fz, 0]);
  }
  for (let z = -fz + 0.36; z <= fz - 0.36 + 0.001; z += 0.36) {
    picketPos.push([fx, z, Math.PI / 2]);
    picketPos.push([-fx, z, Math.PI / 2]);
  }
  if (gate) {
    for (const gx of [gate.x0, gate.x1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.12, 0.16), matFence);
      post.position.set(gx, 0.53, fz);
      g.add(outlined(post));
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.24), matFence);
      cap.position.set(gx, 1.12, fz);
      g.add(outlined(cap));
    }
  }
  const fenceMesh = new THREE.InstancedMesh(picketGeo, matFence, picketPos.length);
  // контур всех штакетин одним инстанс-мешем — 1 draw call на весь забор
  const fenceOutline = new THREE.InstancedMesh(picketGeo, matOutlineInst, picketPos.length);
  picketPos.forEach(([x, z, ry], i) => {
    _e.set(0, ry, 0); _q.setFromEuler(_e); _v.set(x, 0, z);
    _m4.compose(_v, _q, _s);
    fenceMesh.setMatrixAt(i, _m4);
    fenceOutline.setMatrixAt(i, _m4);
  });
  fenceMesh.instanceMatrix.needsUpdate = true;
  fenceOutline.instanceMatrix.needsUpdate = true;
  fenceMesh.position.y = -0.03;
  fenceOutline.position.y = -0.03;
  g.add(fenceMesh, fenceOutline);

  const rails = new THREE.Group();
  const railPiece = (x0, x1, y, z) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), 0.07, 0.05), matFence);
    rail.position.set((x0 + x1) / 2, y, z);
    rails.add(rail);
  };
  for (const y of [0.25, 0.6]) {
    railPiece(-fx - 0.07, gate ? gate.x0 : fx + 0.07, y, fz);
    if (gate) railPiece(gate.x1, fx + 0.07, y, fz);
    const back = new THREE.Mesh(new THREE.BoxGeometry(fx * 2 + 0.14, 0.07, 0.05), matFence);
    back.position.set(0, y, -fz);
    rails.add(back);
    for (const sx of [fx, -fx]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, fz * 2 + 0.14), matFence);
      side.position.set(sx, y, 0);
      rails.add(side);
    }
  }
  rails.position.y = -0.03;
  g.add(rails);
  return { picketPos, fence: fenceMesh, rails };
}

// забор бледной копии: контурные штакетины одним мешем; сторона, которой
// сосед примыкает к нашему участку, не рисуется (забор к забору)
function buildGhostFence(g, fx, fz, gate, skipSide) {
  const geos = [];
  const addPicket = (x, z, ry) => {
    if (skipSide && Math.sign(x) === skipSide && Math.abs(Math.abs(x) - fx) < 0.01) return;
    const geo = picketGeo.clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, -0.03, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    geos.push(geo);
  };
  for (let x = -fx; x <= fx + 0.001; x += 0.24) {
    if (!(gate && x > gate.x0 && x < gate.x1)) addPicket(x, fz, 0);
    addPicket(x, -fz, 0);
  }
  for (let z = -fz + 0.24; z <= fz - 0.24 + 0.001; z += 0.24) {
    addPicket(fx, z, Math.PI / 2);
    addPicket(-fx, z, Math.PI / 2);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach(geo => geo.dispose());
  if (merged) g.add(new THREE.Mesh(merged, matGhostLine));
}

// бледная копия участка: тот же декор, без газонов и без дороги,
// всё залито цветом фона, контуры серые
function buildGhostYard(dx) {
  const g = new THREE.Group();
  g.position.x = dx;
  buildGhostFence(g, FX, FZ, plot.gate, dx < 0 ? 1 : -1);
  ghostBuild = true;
  buildEstate(g, []);
  ghostBuild = false;
  g.traverse(o => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh) o.material = matGhostPicket;
    else o.material = o.material === matOutline ? matGhostLine : matGhostFill;
  });
  return g;
}

function disposeGroup(group) {
  group.traverse(o => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
}

// ---------- соседи-призраки: контурные дома по улице (D1b) ----------
// След дома и гаража в локальных координатах: общий и для отрисовки, и для
// проверки, что чужой контур не лезет на наш участок.
function neighborParts(nb) {
  const parts = [{ name: 'дом', lx: 0, lz: 0, w: nb.w, d: nb.d, h: 2.8 * (nb.floors || 1), roof: nb.roof }];
  if (nb.garage === 'side') {
    const sx = nb.side === 'across' ? 1 : (nb.x < 0 ? 1 : -1);
    parts.push({ name: 'гараж', lx: sx * (nb.w / 2 + 3), lz: 0, w: 6, d: 7, h: 2.8, roof: 'side-gable' });
  } else if (nb.garage === 'front') {
    parts.push({ name: 'гараж', lx: -(nb.w / 2) + 3.8, lz: nb.d / 2 + 1.0, w: 6, d: 6, h: 2.8, roof: 'side-gable' });
  }
  return parts;
}

// коробка: заливка цветом фона (без света и теней) + контур по рёбрам
function ghostBox(g, w, h, d, x, y, z, lineMat) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const fill = new THREE.Mesh(geo, matGhostFill);
  fill.position.set(x, y, z);
  g.add(fill);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), lineMat);
  edges.position.set(x, y, z);
  g.add(edges);
}
function ghostLoop(g, pts, lineMat) {
  g.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
}
// рамка окна/двери на фасаде дома (локальные координаты группы дома)
function ghostRectXY(g, w, h, x, y, z, lineMat) {
  const hw = w / 2, hh = h / 2;
  ghostLoop(g, [
    new THREE.Vector3(x - hw, y - hh, z), new THREE.Vector3(x + hw, y - hh, z),
    new THREE.Vector3(x + hw, y + hh, z), new THREE.Vector3(x - hw, y + hh, z),
  ], lineMat);
}
function ghostRectGround(g, x, z, w, d, lineMat) {
  ghostLoop(g, [
    new THREE.Vector3(x - w / 2, 0.02, z - d / 2), new THREE.Vector3(x + w / 2, 0.02, z - d / 2),
    new THREE.Vector3(x + w / 2, 0.02, z + d / 2), new THREE.Vector3(x - w / 2, 0.02, z + d / 2),
  ], lineMat);
}
function ghostCircleGround(g, x, z, r, lineMat, n = 32) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    pts.push(new THREE.Vector3(x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r));
  }
  ghostLoop(g, pts, lineMat);
}

// контурный штакетник соседа — один прямой отрезок
function ghostPicketRun(g, x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.2) return;
  const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
  const ry = Math.atan2(-uz, ux);
  const geos = [];
  for (let t = 0.08; t <= len - 0.08; t += 0.24) {
    const geo = picketEdgesGeo.clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x0 + ux * t, -0.03, z0 + uz * t),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    geos.push(geo);
  }
  if (!geos.length) return;
  const merged = mergeGeometries(geos, false);
  geos.forEach(geo => geo.dispose());
  if (merged) g.add(new THREE.LineSegments(merged, matGhostNearLine));
}

// забор соседа вокруг его лота; сторона, обращённая к нашему участку, не рисуется
function buildNeighborFence(g, nb, lt) {
  const L = plot.lines;
  const dir = Math.cos(nb.yaw || 0) >= 0 ? 1 : -1;      // куда смотрит фасад (к улице)
  // у соседей по нашей стороне улицы — общая линия фасада, у домов через улицу — зеркальная
  const front = nb.side === 'across'
    ? L.curb + plot.street.width + (L.curb - L.property)
    : L.property;
  const back = nb.z - dir * (nb.d / 2 + 2.5);
  const cx = lt ? lt.x : nb.x, hw = lt ? lt.w / 2 : nb.w / 2;
  const x0 = cx - hw - 0.5, x1 = cx + hw + 0.5;
  ghostPicketRun(g, x0, front, x1, front);
  ghostPicketRun(g, x0, back, x1, back);
  // у левого соседа наш участок справа (+x), у правого — слева: этот бок не рисуем
  if (nb.side !== 'street' || cx < 0) ghostPicketRun(g, x0, front, x0, back);
  if (nb.side !== 'street' || cx > 0) ghostPicketRun(g, x1, front, x1, back);
}

function buildNeighbor(g, nb) {
  const lineMat = nb.side === 'across' ? matGhostFarLine : matGhostNearLine;
  const grp = new THREE.Group();
  grp.position.set(nb.x, 0, nb.z);
  grp.rotation.y = nb.yaw || 0;
  g.add(grp);
  for (const part of neighborParts(nb)) {
    ghostBox(grp, part.w, part.h, part.d, part.lx, part.h / 2, part.lz, lineMat);
    const rh = part.name === 'гараж' ? 0.7
      : Math.max(1.1, Math.min(2.2, Math.min(nb.w, nb.d) * 0.32));
    let rgeo;
    if (part.roof === 'hip') rgeo = hipRoofGeo(part.w, part.d, rh);
    else if (part.roof === 'side-gable') rgeo = sideGableRoofGeo(part.w, part.d, rh);
    else rgeo = frontGableRoofGeo(part.w, part.d, rh);
    const fill = new THREE.Mesh(rgeo, matGhostFill);
    fill.position.set(part.lx, part.h, part.lz);
    grp.add(fill);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(rgeo, 20), lineMat);
    edges.position.set(part.lx, part.h, part.lz);
    grp.add(edges);
  }
  // окна (2–4 на этаж) и дверь на фасаде; на первом этаже не ставим окна за гаражом
  const pf = nb.d / 2 + 0.03;
  const nWin = Math.max(2, Math.min(4, Math.round(nb.w / 3)));
  const doorX = nb.garage === 'front' ? nb.w * 0.22 : 0;
  const garages = neighborParts(nb).filter(p => p.name === 'гараж');
  for (let f = 0; f < (nb.floors || 1); f++) {
    const wy = 2.8 * f + 1.55;
    for (let i = 0; i < nWin; i++) {
      const wx = -nb.w / 2 + (i + 0.5) * nb.w / nWin;
      if (f === 0 && Math.abs(wx - doorX) < 0.9) continue;
      if (f === 0 && garages.some(ga => Math.abs(wx - ga.lx) < ga.w / 2 + 0.3)) continue;
      ghostRectXY(grp, 1.0, 1.3, wx, wy, pf, lineMat);
    }
  }
  ghostRectXY(grp, 1.0, 2.1, doorX, 1.05, pf, lineMat);

  if (nb.lawn) ghostRectGround(g, nb.lawn.x, nb.lawn.z, nb.lawn.w, nb.lawn.d, lineMat);
  if (nb.tree) {
    ghostCircleGround(g, nb.tree.x, nb.tree.z, nb.tree.canopy || 2.6, lineMat);
    ghostCircleGround(g, nb.tree.x, nb.tree.z, 0.13, lineMat, 10);   // точка ствола
  }
  buildNeighborFence(g, nb, nb.lawn);
}

function buildNeighbors(g) {
  for (const nb of (plot.neighbors || [])) buildNeighbor(g, nb);
}

// штакетник и глухой забор пригорода: инстансы штакетин, рейки и отрезки для теней
function buildSuburbFences(g) {
  const F = suburbFences();
  const pickets = [];   // [x, z, ry]
  const runs = [];
  const rails = new THREE.Group();
  g.add(rails);
  const span = (x0, z0, x1, z1, kind) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.06) return;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const ry = Math.atan2(-uz, ux);
    if (kind === 'wood') {
      // глухой деревянный забор 1.8 м: доски и столбы
      const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.8, 0.1), matWood);
      wall.position.set((x0 + x1) / 2, 0.9, (z0 + z1) / 2);
      wall.rotation.y = ry;
      g.add(outlined(wall));
      const n = Math.max(1, Math.round(len / 1.8));
      for (let i = 0; i <= n; i++) {
        const t = len * i / n;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, 0.14), matWoodDark);
        post.position.set(x0 + ux * t, 0.97, z0 + uz * t);
        g.add(post);
      }
      return;
    }
    const count = Math.max(1, Math.round(len / 0.36));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) * len / count;
      pickets.push([x0 + ux * t, z0 + uz * t, ry]);
    }
    // штакетник: две рейки на отрезок
    for (const y of [0.25, 0.6]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.05), matFence);
      rail.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      rail.rotation.y = ry;
      rails.add(rail);
    }
    runs.push({ x0, z0, x1, z1 });
  };

  for (const s of F.picket) span(s.x0, s.z0, s.x1, s.z1, 'picket');
  for (const s of F.wood) span(s.x0, s.z0, s.x1, s.z1, 'wood');
  // столбы у калитки и открытая створка внутрь двора
  for (const gt of F.gates) {
    for (const px of [gt.x0, gt.x1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.12, 0.16), matFence);
      post.position.set(px, 0.53, gt.z);
      g.add(post);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.24), matFence);
      cap.position.set(px, 1.12, gt.z);
      g.add(cap);
    }
  }
  for (const lf of F.leaves) span(lf.x0, lf.z0, lf.x1, lf.z1, 'picket');

  const fenceMesh = new THREE.InstancedMesh(picketGeo, matFence, pickets.length);
  pickets.forEach(([x, z, ry], i) => {
    _e.set(0, ry, 0); _q.setFromEuler(_e); _v.set(x, 0, z);
    _m4.compose(_v, _q, _s);
    fenceMesh.setMatrixAt(i, _m4);
  });
  fenceMesh.instanceMatrix.needsUpdate = true;
  fenceMesh.position.y = -0.03;
  g.add(fenceMesh);
  return { pickets, runs };
}

function buildYard() {
  if (yardGroup) { scene.remove(yardGroup); disposeGroup(yardGroup); }
  for (const c of fadeCrowns) { c.mat.dispose(); if (c.emat) c.emat.dispose(); }   // клоны материалов крон старого участка
  fadeCrowns.length = 0;
  for (const c of fadeStands) { c.mat.dispose(); if (c.emat) c.emat.dispose(); }
  fadeStands.length = 0;
  shadowSkip = [];
  const g = new THREE.Group();
  yardGroup = g;
  scene.add(g);

  const suburb = plot.kind === 'suburb';
  const stadium = plot.kind === 'stadium';
  if (suburb || stadium) {
    // пригород и стадион: плоский кремовый фон вокруг (за трибунами — кремовый)
    sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(400, 300), matGhostFill);
  } else {
    // тротуар вокруг двора: большая кремовая подложка с плиткой и швами
    sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), matSidewalk);
  }
  sidewalk.rotation.x = -Math.PI / 2;
  sidewalk.position.y = -0.12;   // ниже дна выреза газона (-LAWN_DROP), иначе подложка перекрывает скошенную траву
  g.add(sidewalk);

  let picketPos = [];
  let fenceRuns = null;
  fence = fenceRails = null;
  if (suburb) {
    const built = buildSuburbFences(g);
    picketPos = built.pickets;
    fenceRuns = built.runs;
  } else if (!stadium) {
    // штакетник по периметру (в бледной копии — тот же)
    const gate = plot.kind === 'estate' ? plot.gate : null;
    const built = buildFenceInto(g, FX, FZ, gate);
    picketPos = built.picketPos;
    fence = built.fence;
    fenceRails = built.rails;
    // бледные копии того же участка слева и справа вдоль улицы
    for (const dir of [-1, 1]) g.add(buildGhostYard(dir * (LAWN_W + YARD_PAD * 2)));
  }

  // ---------- тень штакетника: статический шейп вместо прохода тени ----------
  const shVerts = [];
  const pushQuad = (a, b, c, d) => { shVerts.push(a, b, c, a, c, d); };
  // тени реек: две непрерывные полосы вдоль каждого отрезка (связывают зубцы в гребёнку)
  const bands = [[0.02, 0.42], [0.50, 0.80]];
  if (fenceRuns) {
    for (const r of fenceRuns) for (const [t0, t1] of bands) {
      pushQuad([r.x0 + shOff.x * t0, r.z0 + shOff.y * t0], [r.x1 + shOff.x * t0, r.z1 + shOff.y * t0],
               [r.x1 + shOff.x * t1, r.z1 + shOff.y * t1], [r.x0 + shOff.x * t1, r.z0 + shOff.y * t1]);
    }
  } else if (!stadium) {
    for (const [t0, t1] of bands) {
      for (const sz of [FZ, -FZ]) {
        pushQuad([-FX + shOff.x * t0, sz + shOff.y * t0], [FX + shOff.x * t0, sz + shOff.y * t0],
                 [FX + shOff.x * t1, sz + shOff.y * t1], [-FX + shOff.x * t1, sz + shOff.y * t1]);
      }
      for (const sx of [FX, -FX]) {
        pushQuad([sx + shOff.x * t0, -FZ + shOff.y * t0], [sx + shOff.x * t0, FZ + shOff.y * t0],
                 [sx + shOff.x * t1, FZ + shOff.y * t1], [sx + shOff.x * t1, -FZ + shOff.y * t1]);
      }
    }
  }
  for (const [px, pz, ry] of picketPos) {
    const ux = Math.cos(ry), uz = -Math.sin(ry); // направление ширины штакетины в мире
    const prof = [[-0.07, 0], [0.07, 0], [0.07, 0.72], [0, 0.86], [-0.07, 0.72]];
    const pts = prof.map(([u, y]) => [px + ux * u + shOff.x * y, pz + uz * u + shOff.y * y]);
    for (let i = 1; i < 4; i++) shVerts.push(pts[0], pts[i], pts[i + 1]);
  }
  // окружение участка (дом/дорога/сад) — тени предметов идут отдельным шейпом
  const decorVerts = [];
  buildDecor(g, decorVerts);

  if (shVerts.length) {
    const combGeo = new THREE.BufferGeometry();
    combGeo.setAttribute('position',
      new THREE.Float32BufferAttribute(shVerts.flatMap(([x, z]) => [x, 0.05, z]), 3));
    fenceShadow = new THREE.Mesh(combGeo, matFenceShadow);
    // после всех opaque-мешей (земля/тротуар/забор/косилка/фигура — renderOrder 0):
    // буфер глубины уже содержит их силуэты, тень не перекрывает ни один из них
    fenceShadow.renderOrder = 5;
    fenceShadow.frustumCulled = false;
    g.add(fenceShadow);
  } else {
    fenceShadow = null;
  }

  if (decorVerts.length) {
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position',
      new THREE.Float32BufferAttribute(decorVerts.flatMap(([x, z]) => [x, 0.045, z]), 3));
    propShadow = new THREE.Mesh(dgeo, matPropShadow);
    propShadow.renderOrder = 4;      // до гребёнки: она читается поверх
    propShadow.frustumCulled = false;
    g.add(propShadow);
  } else {
    propShadow = null;
  }
  return g;
}

// ---------- тень фигуры: projected-silhouette меш вместо карты теней ----------
// Раньше манекен+косилка рендерились в ортографическую shadowRT (Nearest, 1024²
// на 18×14 м) — край выходил грубой лесенкой, а силуэт читался как мазок+петля.
// Теперь силуэт строится каждый кадр из позы: каждая часть (голова/торс/ноги/
// дека/рукоятка) проецируется вдоль SUN на землю, выпуклая оболочка проекции
// даёт гладкий контур (MSAA рендерера сглаживает край), всё сливается в один
// merged-меш = 1 draw call. Фигура больше не кастер в shadowRT (нет двойной тени).
const FS_Y = 0.06;                       // высота плоскости тени над землёй (выше гребёнки 0.05)
const FS_MAX = 16384;                    // запас вершин (неиндексированные треугольники + декали)
const fsPos = new Float32Array(FS_MAX * 3);
const figureShadowGeo = new THREE.BufferGeometry();
figureShadowGeo.setAttribute('position', new THREE.BufferAttribute(fsPos, 3));
figureShadowGeo.setDrawRange(0, 0);
const figureShadow = new THREE.Mesh(figureShadowGeo, new THREE.ShaderMaterial({
  uniforms: { uTint: { value: SH_TINT }, uAlpha: { value: SH_ALPHA } },
  vertexShader: shVert,
  fragmentShader: shFrag,
  side: THREE.DoubleSide,
  ...shBlend,
  // Трафарет: рисуем только где ref ≠ 1 и сами ставим ref=1 на пройденных
  // сэмплах. Эффект: (a) пиксели гребёнки (ref=1) НЕ умножаются повторно —
  // цвет перекрытия == цвет тени фигуры на чистом газоне (тот же tint/alpha);
  // (b) перекрывающиеся оболочки частей фигуры тоже затемняют сэмпл один раз.
  stencilWrite: true,
  stencilRef: 1,
  stencilFunc: THREE.NotEqualStencilFunc,
  stencilFail: THREE.KeepStencilOp,
  stencilZFail: THREE.KeepStencilOp,
  stencilZPass: THREE.ReplaceStencilOp,
}));
// ro=6 > гребёнки ro=5: фигура рисуется после неё; y=0.06 выше гребёнки (0.05),
// depthWrite:false у обеих — coplanar-боя нет, перекрытие разруливает трафарет
figureShadow.renderOrder = 6;
figureShadow.frustumCulled = false;
scene.add(figureShadow);

// базис плоскости, перпендикулярной SUN: терминатор сферы/капсулы лежит в ней
const _fsU = new THREE.Vector3().crossVectors(SUN, new THREE.Vector3(0, 1, 0)).normalize();
const _fsV = new THREE.Vector3().crossVectors(SUN, _fsU).normalize();
const _fsP = new THREE.Vector3(), _fsW = new THREE.Vector3();
let fsCount = 0;                          // счётчик вершин текущего кадра

// выпуклая оболочка 2D-точек (Andrew monotone chain), возвращает массив [x,z]
function fsHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
// веерная триангуляция оболочки в общий буфер; map(q) → мировые [x,y,z]
function fsEmit(hull, map) {
  if (hull.length < 3) return;
  for (let i = 1; i < hull.length - 1; i++) {
    if (fsCount + 3 > FS_MAX) return;
    for (const q of [hull[0], hull[i], hull[i + 1]]) {
      const v = map(q);
      fsPos[fsCount * 3] = v[0]; fsPos[fsCount * 3 + 1] = v[1]; fsPos[fsCount * 3 + 2] = v[2];
      fsCount++;
    }
  }
}
const fsGroundMap = q => [q[0], FS_Y, q[1]];
// вертикальные декали: внутренние грани правого забора (x=FX−0.0225, нормаль −X)
// и дальнего (z=−FZ+0.0225, нормаль +Z). ε перед гранью — декаль не тонет в
// штакетине/рейке; depthTest:true — фигура/косилка между камерой и гранью
// корректно перекрывают декаль. Всё в том же merged-буфере = 1 draw call.
const FS_EPS = 0.01;
const FS_RX = FX - 0.0225 - FS_EPS;      // плоскость правого забора
const FS_FZ = -FZ + 0.0225 + FS_EPS;     // плоскость дальнего забора
const fsRightMap = q => [FS_RX, q[1], q[0]];   // q = [z, y] грани
const fsFarMap = q => [q[0], q[1], FS_FZ];     // q = [x, y] грани
// горизонтальная декаль на крышке деки косилки (deckTop: локальный y=0.285,
// 0.44×0.56): тень фигуры/двигателя/рукоятки падает НА косилку, а не исчезает
// под ней. q = [lx, lz] в координатах косилки; ε над крышкой — без z-fight.
const FS_DY = 0.285;
const fsDeckMap = q => {
  const c = Math.cos(state.heading), s = Math.sin(state.heading);
  return [state.x + q[0] * c + q[1] * s, FS_DY + 0.006, state.z - q[0] * s + q[1] * c];
};
function fsInDeck(lx, lz) {
  const ax = Math.abs(lx) - (0.22 - 0.05), az = Math.abs(lz) - (0.28 - 0.05);
  if (Math.abs(lx) > 0.22 || Math.abs(lz) > 0.28) return false;
  return !(ax > 0 && az > 0 && ax * ax + az * az > 0.05 * 0.05);
}
// одна часть фигуры: оболочка проекции на землю + декали на гранях забора.
// Проекция вдоль −SUN: Q = P − s·SUN, s>0 только со стороны газона.
// KEEP: высота в пределах штакетины (мир y ∈ [−0.03, 0.83] = локальные 0…0.86)
// и координата вдоль грани в пределах пролёта забора.
function fsPart(pts) {
  const g = [], pr = [], pf = [], pd = [];
  const c = Math.cos(state.heading), s = Math.sin(state.heading);
  for (const p of pts) {
    g.push([p[0] + shOff.x * p[1], p[2] + shOff.y * p[1]]);
    const sr = (p[0] - FS_RX) / SUN.x;   // правый забор: t=(P.x−plane)/SUN.x
    if (sr > 0) {
      const y = p[1] - sr * SUN.y, z = p[2] - sr * SUN.z;
      if (y >= -0.03 && y <= 0.83 && Math.abs(z) <= FZ) pr.push([z, y]);
    }
    const sf = (p[2] - FS_FZ) / SUN.z;   // дальний забор: t=(P.z−plane)/SUN.z
    if (sf > 0) {
      const y = p[1] - sf * SUN.y, x = p[0] - sf * SUN.x;
      if (y >= -0.03 && y <= 0.83 && Math.abs(x) <= FX) pf.push([x, y]);
    }
    const sd = (p[1] - FS_DY) / SUN.y;   // крышка деки: t=(P.y−plane)/SUN.y
    if (sd > 0) {
      const dx = p[0] - sd * SUN.x - state.x, dz = p[2] - sd * SUN.z - state.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (fsInDeck(lx, lz)) pd.push([lx, lz]);
    }
  }
  fsEmit(fsHull(g), fsGroundMap);
  if (pr.length >= 3) fsEmit(fsHull(pr), fsRightMap);
  if (pf.length >= 3) fsEmit(fsHull(pf), fsFarMap);
  if (pd.length >= 3) fsEmit(fsHull(pd), fsDeckMap);
}
// тень сферы: терминатор (окружность ⊥ SUN) проецируется в эллипс
function fsSphere(center, r, n = 18) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    _fsP.copy(center).addScaledVector(_fsU, Math.cos(a) * r).addScaledVector(_fsV, Math.sin(a) * r);
    pts.push([_fsP.x, _fsP.y, _fsP.z]);
  }
  fsPart(pts);
}
// тень капсулы A→B: оболочка проекций терминаторов на обоих концах
function fsCapsule(a, b, r, n = 14) {
  const pts = [];
  for (const c of [a, b]) {
    for (let i = 0; i < n; i++) {
      const ang = i / n * Math.PI * 2;
      _fsP.copy(c).addScaledVector(_fsU, Math.cos(ang) * r).addScaledVector(_fsV, Math.sin(ang) * r);
      pts.push([_fsP.x, _fsP.y, _fsP.z]);
    }
  }
  fsPart(pts);
}
// тень скруглённого бокса: контуры верхней и нижней граней, спроецированные вместе
function fsRoundedBox(cx, cy, cz, w, h, d, r, yaw) {
  const pts = [];
  const hx = w / 2 - r, hz = d / 2 - r;
  const corners = [[hx, hz, 0], [-hx, hz, Math.PI / 2], [-hx, -hz, Math.PI], [hx, -hz, Math.PI * 1.5]];
  const cy0 = cy - h / 2, cy1 = cy + h / 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const yy of [cy0, cy1]) {
    for (const [ox, oz, a0] of corners) {
      for (let i = 0; i <= 4; i++) {
        const a = a0 + i / 4 * Math.PI / 2;
        const lx = ox + Math.cos(a) * r, lz = oz + Math.sin(a) * r;
        _fsP.set(cx + lx * c + lz * s, yy, cz - lx * s + lz * c);
        pts.push([_fsP.x, _fsP.y, _fsP.z]);
      }
    }
  }
  fsPart(pts);
}
const _fsA = new THREE.Vector3(), _fsB = new THREE.Vector3(), _fsC = new THREE.Vector3();
const _fsAnk = [new THREE.Vector3(), new THREE.Vector3()];
function charToWorld(v, out) { return out.copy(v).applyMatrix4(charGroup.matrixWorld); }
function mowerToWorld(x, y, z, out) { return out.set(x, y, z).applyMatrix4(mowerRoot.matrixWorld); }

function updateFigureShadow() {
  mowerRoot.updateMatrixWorld(true);
  fsCount = 0;
  // --- человек: голова/торс/таз/плечи/руки/ноги/стопы ---
  head.getWorldPosition(_fsA);
  fsSphere(_fsA, 0.125);                                             // голова+шапка
  charToWorld(pelvis.position, _fsA); neck.getWorldPosition(_fsB);
  fsCapsule(_fsA, _fsB, 0.16);                                       // торс
  fsSphere(charToWorld(pelvis.position, _fsA), 0.16);                // таз
  shoulderL.getWorldPosition(_fsA); fsSphere(_fsA, 0.08);
  shoulderR.getWorldPosition(_fsA); fsSphere(_fsA, 0.08);
  for (const side of [-1, 1]) {
    const sh = side < 0 ? shoulderL : shoulderR;
    const el = side < 0 ? elbowL : elbowR, ha = side < 0 ? handL : handR;
    sh.getWorldPosition(_fsA);
    charToWorld(el.position, _fsB); charToWorld(ha.position, _fsC);
    fsCapsule(_fsA, _fsB, 0.055);                                    // плечо
    fsCapsule(_fsB, _fsC, 0.05);                                     // предплечье
    fsSphere(_fsC, 0.065);                                           // кисть
    const leg = side < 0 ? legL : legR;
    const f = gait.feet[side < 0 ? 0 : 1];
    leg.hip.getWorldPosition(_fsA); leg.knee.getWorldPosition(_fsB);
    _fsAnk[side < 0 ? 0 : 1].set(f.sole.x, f.sole.y + ANKLE_H, f.sole.z);
    fsCapsule(_fsA, _fsB, 0.07);                                     // бедро
    fsCapsule(_fsB, _fsAnk[side < 0 ? 0 : 1], 0.06);                 // голень
    fsSphere(_fsB, 0.07);                                            // колено
    _fsA.set(f.sole.x, f.sole.y + 0.03, f.sole.z);
    fsSphere(_fsA, 0.09);                                            // стопа
  }
  // --- косилка: дека/двигатель/рукоятка ---
  fsRoundedBox(state.x, 0.16, state.z, 0.56, 0.17, 0.74, 0.06, state.heading); // дека
  mowerToWorld(0, 0.255, -0.10, _fsA); mowerToWorld(0, 0.405, -0.10, _fsB);
  fsCapsule(_fsA, _fsB, 0.12);                                       // двигатель
  mowerToWorld(-0.20, 0.26, -0.30, _fsA); mowerToWorld(-0.20, 0.95, -0.68, _fsB);
  fsCapsule(_fsA, _fsB, 0.024);                                      // левая стойка рукоятки
  mowerToWorld(0.20, 0.26, -0.30, _fsA); mowerToWorld(0.20, 0.95, -0.68, _fsB);
  fsCapsule(_fsA, _fsB, 0.024);                                      // правая стойка
  mowerToWorld(-0.24, 0.95, -0.68, _fsA); mowerToWorld(0.24, 0.95, -0.68, _fsB);
  fsCapsule(_fsA, _fsB, 0.024);                                      // перекладина грипа
  // колёса не добавляем: они под декой, а их выступы дают острые углы на контуре
  figureShadowGeo.attributes.position.needsUpdate = true;
  figureShadowGeo.setDrawRange(0, fsCount);
}

let shadowSkip = [];   // плоские декорации стадиона: их тень уже есть в shBox-декалях
function renderShadowPass() {
  for (const m of shadowSkip) m.visible = false;
  shadowCam.position.set(state.x, 0, state.z).addScaledVector(SUN, 45);
  shadowCam.lookAt(state.x, 0, state.z);
  shadowCam.updateMatrixWorld();
  shadowMat4.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
  const bg = scene.background;
  scene.background = null;
  renderer.setRenderTarget(shadowRT);
  renderer.setClearColor(0xffffff, 1);
  scene.overrideMaterial = shOverride;
  renderer.render(scene, shadowCam);
  scene.overrideMaterial = null;
  renderer.setRenderTarget(null);
  scene.background = bg;
  for (const m of shadowSkip) m.visible = true;
}

// ---------- отладочная проекция: корпус / нож / отпечаток в маске ----------
let debugOn = false;
const dbgGroup = new THREE.Group();
dbgGroup.visible = false;
scene.add(dbgGroup);
const deckPts = [];
{
  const w = 0.56 / 2, d = 0.74 / 2, r = 0.06;
  const corners = [[w - r, d - r, 0], [-w + r, d - r, Math.PI / 2],
                   [-w + r, -d + r, Math.PI], [w - r, -d + r, Math.PI * 1.5]];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= 8; i++) {
      const a = i / 8 * Math.PI / 2;
      deckPts.push(new THREE.Vector3(cx + Math.cos(a0 + a) * r, 0.31, cz + Math.sin(a0 + a) * r));
    }
  }
}
const deckLine = new THREE.LineLoop(
  new THREE.BufferGeometry().setFromPoints(deckPts),
  new THREE.LineBasicMaterial({ color: 0xff8800, transparent: true }));
deckLine.renderOrder = 2;
deckLine.visible = false;
mowerRoot.add(deckLine);
const bladeGeo = new THREE.BufferGeometry();
bladeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(66 * 3), 3));
const bladeLine = new THREE.Line(bladeGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true }));
bladeLine.renderOrder = 2;
dbgGroup.add(bladeLine);
const dbgCanvas = document.createElement('canvas');
dbgCanvas.width = dbgCanvas.height = 128;
const dctx = dbgCanvas.getContext('2d');
const dbgTex = new THREE.CanvasTexture(dbgCanvas);
dbgTex.minFilter = dbgTex.magFilter = THREE.LinearFilter;
dbgTex.generateMipmaps = false;
const dbgPlane = new THREE.Mesh(new THREE.PlaneGeometry(6, 6),
  new THREE.MeshBasicMaterial({ map: dbgTex, transparent: true, opacity: 0.5, color: 0xff5544, depthWrite: false }));
dbgPlane.rotation.x = -Math.PI / 2;
dbgGroup.add(dbgPlane);
function updateDebug() {
  const s = lastStamp || { x0: state.x, z0: state.z, x1: state.x, z1: state.z };
  const th = Math.atan2(s.z1 - s.z0, s.x1 - s.x0);
  const R = BLADE_W / 2;
  const P = bladeGeo.attributes.position.array;
  let k = 0;
  for (let i = 0; i <= 32; i++) {
    const a = th - Math.PI / 2 + (i / 32) * Math.PI;
    P[k++] = s.x1 + Math.cos(a) * R; P[k++] = 0.33; P[k++] = s.z1 + Math.sin(a) * R;
  }
  for (let i = 0; i <= 32; i++) {
    const a = th + Math.PI / 2 + (i / 32) * Math.PI;
    P[k++] = s.x0 + Math.cos(a) * R; P[k++] = 0.33; P[k++] = s.z0 + Math.sin(a) * R;
  }
  bladeGeo.attributes.position.needsUpdate = true;
  bladeGeo.computeBoundingSphere();
  dctx.clearRect(0, 0, 128, 128);
  const [dmx, dmy] = worldToMask(state.x - 3, state.z - 3);
  dctx.drawImage(maskCanvas, dmx, dmy, 6 * mask.ppm, 6 * mask.ppm, 0, 0, 128, 128);
  dbgTex.needsUpdate = true;
  dbgPlane.position.set(state.x, 0.045, state.z); // выше высокой травы, иначе проекция скрыта
}

let shadowEnabled = true; // для замера стоимости прохода тени
let renderEnabled = true; // QA: можно гонять симуляцию без отрисовки (в софт-рендере кадр дорогой)
let shWhiteTex = null;    // белая заглушка: честный baseline «без тени»
function renderFrame() {
  if (!renderEnabled) return;
  if (fenceShadow) fenceShadow.visible = shadowEnabled;
  if (propShadow) propShadow.visible = shadowEnabled;
  figureShadow.visible = shadowEnabled;
  if (shadowEnabled) renderShadowPass();
  if (debugOn) updateDebug();
  flushMask();
  renderer.render(scene, camera);
}

// ---------- прогресс ----------
// знаменатель — косимая площадь: весь газон (BORDER = 0, нож достаёт до кромки),
// углы скруглены вылетом ножа (туда нож дотягивается при развороте)
const PROG_W = 208, PROG_H = 144;
const progCanvas = document.createElement('canvas');
progCanvas.width = PROG_W; progCanvas.height = PROG_H;
const pctx = progCanvas.getContext('2d', { willReadFrequently: true });
const mowRegion = new Uint8Array(PROG_W * PROG_H);
let MOW_PIXELS = 0;
// знаменатель — объединение газонов участка (у каждого углы скруглены вылетом ножа)
function buildProgressRegion() {
  mowRegion.fill(0);
  MOW_PIXELS = 0;
  for (let py = 0; py < PROG_H; py++) {
    for (let px = 0; px < PROG_W; px++) {
      const x = (px + 0.5) / PROG_W * LAWN_W - LAWN_W / 2;
      const z = (py + 0.5) / PROG_H * LAWN_D - LAWN_D / 2;
      let inside = false;
      for (const L of LAWNS) {
        const dx = Math.abs(x - L.x), dz = Math.abs(z - L.z);
        const hx = L.w / 2, hz = L.d / 2;
        if (dx > hx || dz > hz) continue;
        if (dx > hx - BLADE_REACH && dz > hz - BLADE_REACH) {
          const ex = dx - (hx - BLADE_REACH), ez = dz - (hz - BLADE_REACH);
          if (ex * ex + ez * ez > BLADE_REACH * BLADE_REACH) continue;
        }
        inside = true;
        break;
      }
      // лунки и клумбы внутри газона не косятся (мульча/клумба-остров)
      if (inside) for (const h of (plot.holes || [])) {
        const hx = x - h.x, hz = z - h.z;
        if (hx * hx + hz * hz <= h.r * h.r) { inside = false; break; }
      }
      if (inside) { mowRegion[py * PROG_W + px] = 1; MOW_PIXELS++; }
    }
  }
}
buildProgressRegion();
// ---------- экран «готово» (F12) ----------
const YARD_ORDER = YARD_CATALOG.map(y => y.id);
const NEXT_YARD = Object.fromEntries(YARD_ORDER.map((id, i) => [id, YARD_ORDER[(i + 1) % YARD_ORDER.length]]));
let doneShown = false;
function hideDone() { menuUI.hideDone(); }
function resetDone() { doneShown = false; hideDone(); }
function showDone() {
  if (doneShown || yardPickerPending || transitionBusy || !menuUI.hasDone || menu.open || startPending) return;
  doneShown = true;
  clearKeys();
  menuUI.showDone();
}
let lastProgress = '';
// маска одна на все участки: в прогресс берём прямоугольник текущего газона
function drawMaskToProgress() {
  pctx.clearRect(0, 0, PROG_W, PROG_H);
  pctx.drawImage(maskCanvas,
    ...worldToMask(-LAWN_W / 2, -LAWN_D / 2), LAWN_W * mask.ppm, LAWN_D * mask.ppm,
    0, 0, PROG_W, PROG_H);
}
function mowedFraction() {
  drawMaskToProgress();
  const d = pctx.getImageData(0, 0, PROG_W, PROG_H).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    // перекрытие проходов считается один раз: пиксель либо тронут ножом, либо нет
    if (d[i] > 0 && mowRegion[i >> 2]) n++;
  }
  return n / MOW_PIXELS;
}
function updateProgress(force) {
  const f = mowedFraction();
  const n = Math.round(f * MOW_PIXELS);
  let label;
  if (n === 0) label = '0';
  // 99.5% — уже «всё»: охота за последними одинокими пикселями не медитация
  else if (n >= MOW_PIXELS * 0.995) label = '100';
  else if (f * 100 < 1) label = '<1';
  else label = String(Math.floor(f * 100));
  const txt = `${label}% mowed`;
  if (force || txt !== lastProgress) {
    menuUI.setProgress(txt, label === '100' ? 1 : f);
    lastProgress = txt;
  }
  if (label === '100') showDone();
}

// ---------- меню (F7) ----------
const menuUI = createMenuUI({
  yards: YARD_CATALOG,
  getState: () => ({ menu, plot, plotIndex, progressFor: id => savedMasks.get(id)?.pct ?? 0 }),
  actions: {
    close: closeMenu,
    toggle: () => (menu.open ? closeMenu() : openMenu('button')),
    switchPlot: plotSwitch,
    resetPlot: reset,
    nextPlot: () => plotSwitch(NEXT_YARD[plotIndex]),
    again: reset,
    updateProgress
  }
});
function refreshMenu() { menuUI.refresh(); }
function openMenu(reason = 'button') {
  if (menu.open || menuUI.doneOpen || yardPickerPending) return;
  menu.open = true;
  menu.reason = reason;
  keys.up = keys.down = keys.left = keys.right = false;
  menuUI.opened(reason);
}
function closeMenu() {
  if (!menu.open) return;
  menu.open = false;
  menuUI.closed();
  const dist = lawnDistance(state.x, state.z);
  offLawnDist = dist;
  menu.armed = plot.kind === 'suburb' ? false : dist < OFF_LAWN_M;
  if (menuZoneAt(state.x, state.z) || dist > OFF_LAWN_M) { returnToYard(); return; }
  if (dist > 0.6) {
    let bx = 0, bz = 0, bd = 1e9;
    for (const L of LAWNS) {
      const px = THREE.MathUtils.clamp(state.x, L.x - L.w / 2, L.x + L.w / 2);
      const pz = THREE.MathUtils.clamp(state.z, L.z - L.d / 2, L.z + L.d / 2);
      const d = Math.hypot(px - state.x, pz - state.z);
      if (d < bd) { bd = d; bx = px; bz = pz; }
    }
    if (bd > 0.15) state.heading = Math.atan2(bx - state.x, bz - state.z);
  }
}

let yardPickerPending = false;
const chooseYardBtn = document.getElementById('chooseYard');
if (chooseYardBtn) chooseYardBtn.addEventListener('click', () => {
  if (!menu.open || yardPickerPending) return;
  clearKeys();
  // Leave the mower exactly where it is while the picker is open.
  menu.open = false;
  menuUI.closed();
  yardPickerPending = true;
  const fractions = Object.fromEntries(YARD_ORDER.map(id => [id, id === plotIndex ? mowedFraction() : savedMasks.get(id)?.pct ?? 0]));
  window.showYardPicker(plotIndex, fractions);
});

// переходы (F9b): затемнение до кремового → смена → проявление
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const reduceMotion = motionPreference.matches;
let transitionBusy = false;
const fadeEl = document.getElementById('fade');
function fadeTo(op, ms, ease = 'ease-in') {
  return new Promise(res => {
    if (!fadeEl) { res(); return; }
    fadeEl.style.transition = `opacity ${ms}ms ${ease}`;
    void fadeEl.offsetWidth;                 // сброс перехода
    fadeEl.style.opacity = String(op);
    setTimeout(res, ms + 20);
  });
}
function plotSwitch(index) {
  if (transitionBusy) return;
  if (index === plotIndex) { closeMenu(); return; }
  transitionBusy = true;
  closeMenu();
  (async () => {
    await fadeTo(1, reduceMotion ? 150 : 350, 'ease-in');
    applyPlot(index);
    renderFrame();
    await fadeTo(0, reduceMotion ? 150 : 500, 'ease-out');
    transitionBusy = false;
  })();
}
// ближайшая точка газона, сдвинутая внутрь на 0.8 м
function nearestLawnPoint() {
  let best = null;
  for (const L of LAWNS) {
    const x = THREE.MathUtils.clamp(state.x, L.x - L.w / 2 + 0.8, L.x + L.w / 2 - 0.8);
    const z = THREE.MathUtils.clamp(state.z, L.z - L.d / 2 + 0.8, L.z + L.d / 2 - 0.8);
    const d = Math.hypot(x - state.x, z - state.z);
    if (!best || d < best.d) best = { x, z, d, L };
  }
  return best;
}
function returnToYard() {
  if (transitionBusy) return;
  transitionBusy = true;
  (async () => {
    await fadeTo(1, reduceMotion ? 150 : 250, 'ease-in');
    const t = nearestLawnPoint();
    if (t) {
      state.x = t.x; state.z = t.z; state.speed = 0;
      state.heading = Math.atan2(t.L.x - t.x, t.L.z - t.z);   // смотрит к центру ближайшего газона
      offLawnDist = lawnDistance(state.x, state.z);
      mowGuide = null; guidePause = 0; prevBlade = null;
      stampHere();
      reinitGait();
      syncVisuals(0.016);
      renderFrame();
    }
    menu.armed = true;                       // снова уйдёшь со двора — снова откроется
    await fadeTo(0, reduceMotion ? 150 : 350, 'ease-out');
    transitionBusy = false;
  })();
}

function applyPlot(index) {
  if (plotApplied) saveMask(plotIndex);   // скошенное старого участка — в хранилище
  plotIndex = Math.max(0, Math.min(PLOTS.length - 1, index | 0));
  if (PLOTS[plotIndex] !== plot) {
    plot = PLOTS[plotIndex];
    applyPlotMetrics();
  }
  // газоны участка — в юниформы шейдера
  const arr = groundUniforms.uLawn.value;
  for (let i = 0; i < arr.length; i++) {
    const L = LAWNS[i];
    if (L) arr[i].set(L.x, L.z, L.w / 2, L.d / 2);
    else arr[i].set(0, 0, 0, 0);
  }
  groundUniforms.uLawnCount.value = LAWNS.length;
  groundUniforms.uSuburb.value = plot.kind === 'suburb';
  buildGround();
  buildYard();
  configureMask(plot);
  buildProgressRegion();
  clearMask();
  resetDone();
  restoreMask(plotIndex);   // уже новый участок: возвращаем его скошенное
  state.x = START.x; state.z = START.z; state.heading = START.heading;
  state.speed = 0; state.distance = 0; state.walkPhase = 0;
  mowGuide = null; guidePause = 0; prevBlade = null;
  camOverride = null;
  camTarget.set(START.x, 0, START.z);
  reinitGait();
  syncVisuals(0.016);
  renderFrame();
  updateProgress(true);
  refreshMenu();
  menu.armed = true;
  plotApplied = true;
}

// ---------- ввод ----------
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};
addEventListener('keydown', e => {
  if (MOTION_LAB || startPending || yardPickerPending || e.defaultPrevented) return;  // lab and picker are externally controlled
  if (transitionBusy) return;
  // меню открыто: клавиши игре не принадлежат (Tab по кнопкам должен работать)
  if (menu.open && e.code !== 'KeyM' && e.code !== 'Escape') return;
  // если фокус остался на кнопке HUD, пробел нажал бы её вместо пуска
  const ae = document.activeElement;
  if (ae && ae.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) ae.blur();
  if ((e.code === 'Space' || e.code === 'KeyE') && !e.repeat) {
    setEngine(!motor.on);      // пробел/E — пуск и остановка двигателя
    e.preventDefault();
    return;
  }
  if ((e.code === 'KeyM' || e.code === 'Escape') && !e.repeat) {
    if (menu.open) closeMenu(); else openMenu('button');
    e.preventDefault();
    return;
  }
  if (DEBUG && /^(Digit|Numpad)[123]$/.test(e.code) && !e.repeat) {
    applyPlot(Number(e.code.slice(-1)) - 1);   // 1/2/3 — участки
    e.preventDefault();
    return;
  }
  const k = KEYMAP[e.code];
  if (k) { keys[k] = true; e.preventDefault(); }
});
addEventListener('keyup', e => {
  if (MOTION_LAB) return;
  if (yardPickerPending) { clearKeys(); return; }
  const k = KEYMAP[e.code];
  if (k) { keys[k] = false; e.preventDefault(); }
});
for (const [id, k] of [['t-up', 'up'], ['t-down', 'down'], ['t-left', 'left'], ['t-right', 'right']]) {
  const el = document.getElementById(id);
  const on = e => { e.preventDefault(); if (!MOTION_LAB && !yardPickerPending) keys[k] = true; };
  const off = e => { e.preventDefault(); keys[k] = false; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
}
// меню: кнопка в HUD и клавиши M / Esc (обработчик ниже, клавиатура — в keydown)

// ---------- двигатель: кнопка, пуск/остановка, звук ----------
let lastToggleAt = -1e9;
function setEngine(on) {
  on = !!on;
  // двойной клик/дребезг тача не должен переключать двигатель дважды
  const now = performance.now();
  if (now - lastToggleAt < 260) return motor.on;
  lastToggleAt = now;
  if (on === motor.on) return motor.on;
  motor.on = on;
  freshCut = 0;
  motor.crank = on ? ENGINE_CRANK : 0;   // пуск: дергуч, тяги и ножа ещё нет
  prevBlade = null;                      // срез не тянется через паузу с двигателем
  mowGuide = null;
  guidePause = on ? 0 : GUIDE_RELEASE;
  updateEngineUI();
  if (on) SFX.start(); else SFX.stop();
  return motor.on;
}

// Звук: живой мотор (петля motor_idle) + тихий фон (птицы/пригород).
// Файлы — assets/sounds/game/ + sounds.json (loop_start/loop_end для OGG и M4A свои).
// Звук не обязателен для игры: любая ошибка — прототип работает молча.
// Read the leading arc once before painting. Samples span the cutting width
// so overlapping a previous lane only loads the uncovered part of the deck.
const cuttings = MOTION_LAB || reduceMotion ? null : createCuttings(scene);
let freshCut = 0;
const arc = [-0.8, -0.4, 0, 0.4, 0.8].map(side => ({
  side: side * BLADE_W / 2,
  ahead: Math.sqrt(1 - side * side) * BLADE_W / 2,
}));
function sampleFreshCut(x, z, dx, dz) {
  const pad = 1 / mask.ppm;
  if (lawnDistance(x, z) > BLADE_W / 2 + pad) return 0;
  const [px, py] = worldToMask(x, z);
  const half = Math.ceil(BLADE_W * mask.ppm / 2) + 2;
  const left = Math.floor(px) - half, top = Math.floor(py) - half;
  const size = half * 2 + 1;
  const pixels = mctx.getImageData(left, top, size, size).data;
  let fresh = 0;
  for (const { side, ahead } of arc) {
    const sx = x + dx * (ahead + pad) + dz * side;
    const sz = z + dz * (ahead + pad) - dx * side;
    if (lawnDistance(sx, sz) > 0) continue;
    const ix = Math.floor((sx - mask.minX) * mask.ppm) - left;
    const iy = Math.floor((sz - mask.minZ) * mask.ppm) - top;
    if (pixels[4 * (iy * size + ix)] < 128) fresh++;
  }
  return fresh / arc.length;
}

const SFX = (() => {
  const DIR = 'assets/sounds/game/';
  const OLD = { stop: 'assets/sounds/petrol_stop.mp3' };   // start — новый короткий файл ниже
  const buf = { start: null, stop: null };
  const loops = {};                // motor_idle/birds/suburb → { buf, loopStart, loopEnd }
  const status = { ready: false, error: null, format: null, idle: false, starts: 0, muted: false,
                   motor: { rate: 1, gain: 0 }, nature: false, ctx: '' };
  let ctx = null, master = null, motorBus = null, natureBus = null, natureFade = null;
  let motorSrc = null, motorGain = null;
  let birdSrc = null, suburbSrc = null;
  let loading = null, startTimer = 0, natureOn = false, startAt = 0;
  let volMotor = 1, volNature = 0.7;
  const VOL_IDLE = 0.80, VOL_DRIVE = 1.00;
  readVols();

  // Safari на старых iOS не умеет Vorbis — тогда AAC
  function pickFormat() {
    try {
      const a = new Audio();
      return a.canPlayType('audio/ogg; codecs="vorbis"') ? 'ogg' : 'm4a';
    } catch (e) { return 'm4a'; }
  }

  function readVols() {
    try {
      const m = parseFloat(localStorage.getItem('lawn.vol.motor'));
      const n = parseFloat(localStorage.getItem('lawn.vol.nature'));
      if (isFinite(m)) volMotor = Math.min(1, Math.max(0, m));
      if (isFinite(n)) volNature = Math.min(1, Math.max(0, n));
    } catch (e) { /* приватный режим — дефолты */ }
  }

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { status.error = 'no AudioContext'; return null; }
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    motorBus = ctx.createGain();
    motorBus.gain.value = volMotor;
    motorBus.connect(master);
    natureBus = ctx.createGain();
    natureBus.gain.value = volNature;
    natureBus.connect(master);
    natureFade = ctx.createGain();
    natureFade.gain.value = 0;
    natureFade.connect(natureBus);
    status.ctx = ctx.state;
    const fmt = pickFormat();
    status.format = fmt;
    loading = (async () => {
      const man = await (await fetch(DIR + 'sounds.json')).json();
      for (const name of ['motor_idle', 'birds', 'suburb']) {
        const entry = man[name] && man[name][fmt];
        if (!entry) continue;
        const r = await fetch(DIR + name + '.' + fmt);
        if (!r.ok) throw new Error('нет ' + name + '.' + fmt);
        loops[name] = { buf: await ctx.decodeAudioData(await r.arrayBuffer()),
                        loopStart: entry.loop_start, loopEnd: entry.loop_end };
      }
      for (const [k, f] of Object.entries(OLD)) {
        try {
          const r = await fetch(f);
          if (r.ok) buf[k] = await ctx.decodeAudioData(await r.arrayBuffer());
        } catch (e) { /* без пуска/остановки игра всё равно работает */ }
      }
      try {
        const r = await fetch(DIR + 'start.' + fmt);     // короткий пуск (F9b)
        if (r.ok) buf.start = await ctx.decodeAudioData(await r.arrayBuffer());
      } catch (e) { /* без пуска игра работает */ }
      status.ready = !!loops.motor_idle;
      if (!status.ready) throw new Error('нет motor_idle');
    })().catch(e => { status.error = String((e && e.message) || e); });
    return ctx;
  }

  function loopNode(name, gain, bus) {
    const L = loops[name];
    if (!L) return null;
    const src = ctx.createBufferSource();
    src.buffer = L.buf;
    src.loop = true;
    src.loopStart = L.loopStart;
    src.loopEnd = L.loopEnd;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g); g.connect(bus);
    src.start(0, L.loopStart);
    return { src, g };
  }

  function startMotorLoop() {
    if (motorSrc || !loops.motor_idle || !motor.on) return;
    const node = loopNode('motor_idle', 0, motorBus);
    if (!node) return;
    const t = ctx.currentTime;
    node.g.gain.setValueAtTime(0.0001, t);
    node.g.gain.setTargetAtTime(VOL_IDLE, t, 0.35 / 3);   // кроссфейд ~0.35 с
    motorSrc = node.src; motorGain = node.g;
    status.idle = true;
  }
  function stopMotorLoop(fade) {
    if (!motorSrc) return;
    const src = motorSrc, g = motorGain;
    motorSrc = null; motorGain = null;
    status.idle = false;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0.0001, t, Math.max(0.05, fade) / 3);
    setTimeout(() => { try { src.stop(); } catch (e) { /* уже остановлен */ } }, (fade + 0.2) * 1000);
  }

  // фон: птицы 0.55 + пригород 0.35, нарастание 4 с, играет всегда
  function startNature() {
    if (natureOn || !ctx || !loops.birds) return;
    natureOn = true;
    birdSrc = loopNode('birds', 0.55, natureFade);
    suburbSrc = loopNode('suburb', 0.25, natureFade);
    natureFade.gain.setValueAtTime(0.0001, ctx.currentTime);
    natureFade.gain.linearRampToValueAtTime(1, ctx.currentTime + 4);
    status.nature = true;
  }

  function playOne(k, gain) {
    if (!buf[k]) return;
    const src = ctx.createBufferSource();
    src.buffer = buf[k];
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g); g.connect(motorBus);
    src.start();
  }
  async function unlocked() {
    if (!ensure()) return false;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (loading) await loading;
    status.ctx = ctx.state;
    return status.ready;
  }

  function playStart() {
    if (!ctx) return;
    clearTimeout(startTimer);
    stopMotorLoop(0.08);
    playOne('start', 0.6);
    status.starts++;
    // холостой подхватываем через 0.9 с после начала пуска, кроссфейд 0.35 с
    startAt = performance.now();
    startTimer = setTimeout(() => {
      startMotorLoop();
      status.idleMs = Math.round(performance.now() - startAt);
    }, 900);
  }
  function playStop() {
    clearTimeout(startTimer);
    stopMotorLoop(0.16);
    playOne('stop', 0.5);
  }
  let muted = false;
  const isLive = () => !!ctx && status.ready && ctx.state === 'running';

  return {
    status,
    isMuted: () => muted,
    setMuted(m) {
      muted = !!m;
      status.muted = muted;
      if (master) master.gain.value = muted ? 0.0001 : 0.55;
    },
    setMotorVol(v) {
      volMotor = Math.min(1, Math.max(0, v));
      if (motorBus) motorBus.gain.setTargetAtTime(volMotor, ctx.currentTime, 0.05);
      try { localStorage.setItem('lawn.vol.motor', String(volMotor)); } catch (e) { /* приватный режим */ }
    },
    setNatureVol(v) {
      volNature = Math.min(1, Math.max(0, v));
      if (natureBus) natureBus.gain.setTargetAtTime(volNature, ctx.currentTime, 0.05);
      try { localStorage.setItem('lawn.vol.nature', String(volNature)); } catch (e) { /* приватный режим */ }
    },
    get vols() { return { motor: volMotor, nature: volNature }; },
    suspend() { if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); status.ctx = ctx ? ctx.state : ''; },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); status.ctx = ctx ? ctx.state : ''; },
    // прогрев на первом жесте: контекст, декодирование, фон
    // декодирование разрешено и до жеста (контекст просто «suspended») — грузим сразу при загрузке
    preload() { try { ensure(); } catch (e) { /* без звука игра работает молча */ } },
    prime() {
      if (!ensure()) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      unlocked().then(ok => { if (ok) { startNature(); if (motor.on) startMotorLoop(); } });
    },
    start() {
      if (isLive()) { playStart(); startNature(); return; }
      unlocked().then(ok => { if (ok && motor.on) { playStart(); startNature(); } });
    },
    stop() {
      if (isLive()) { playStop(); return; }
      unlocked().then(ok => { if (ok) playStop(); });
    },
    resumeIdle() {
      if (isLive()) { startMotorLoop(); startNature(); return; }
      unlocked().then(ok => { if (ok) { startMotorLoop(); startNature(); } });
    },
    // каждый кадр: живой тон мотора и состояние контекста для тестов
    update() {
      if (!ctx) return;
      status.ctx = ctx.state;
      if (!motorSrc) return;
      const drive = motor.on && !menu.open && !yardPickerPending && !menuUI.doneOpen && Math.abs(state.speed) > 0.02;
      const load = drive ? freshCut : 0;
      const rate = drive ? 1.01 - 0.04 * load : 1;
      const gain = drive ? VOL_DRIVE * (0.91 + 0.09 * load) : VOL_IDLE;
      const t = ctx.currentTime;
      motorSrc.playbackRate.setTargetAtTime(rate, t, 0.14);
      motorGain.gain.setTargetAtTime(gain, t, 0.18);
      status.motor = { rate: +motorSrc.playbackRate.value.toFixed(4), gain: +gain.toFixed(2), tall: load > 0, load };
    },
  };
})();

if (!MOTION_LAB) SFX.preload();    // lab mode never initializes audio assets
const { updateEngineUI, updateMuteUI } = MOTION_LAB
  ? { updateEngineUI() {}, updateMuteUI() {} }
  : createHUD({ motor, toggleEngine: () => setEngine(!motor.on), sound: SFX });

// вкладка скрыта — звук на паузу, вернулись — обратно
document.addEventListener('visibilitychange', () => {
  if (!SFX.status.format) return;      // контекст ещё не создан
  if (document.hidden) SFX.suspend(); else SFX.resume();
});
// любая кнопка HUD отдаёт фокус: пробел должен заводить двигатель, а не жать кнопку
document.addEventListener('click', e => {
  const b = e.target && e.target.closest && e.target.closest('button');
  if (b) b.blur();
});
let audioUnlocked = false;
function unlockAudio() {
  SFX.prime();                      // контекст + декодирование заранее
  if (audioUnlocked) return;
  audioUnlocked = true;
  if (motor.on) SFX.resumeIdle();
}
if (!MOTION_LAB) {
  addEventListener('pointerdown', unlockAudio);
  addEventListener('keydown', unlockAudio);
}
updateEngineUI();
// потеря фокуса / скрытие вкладки: сбрасываем удержания, иначе пропущенный keyup
// оставил бы косилку продолжать движение
function clearKeys() { keys.up = keys.down = keys.left = keys.right = false; }
addEventListener('blur', clearKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  layoutCamera();
});

// ---------- главный цикл ----------
let last = performance.now(), acc = 0, frame = 0;
const FIXED = 1 / 60;
function tick(now) {
  requestAnimationFrame(tick);
  let dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (yardPickerPending) {
    SFX.update();
    renderFrame();
    return;
  }
  acc += dt;
  while (acc >= FIXED) { physicsStep(FIXED); acc -= FIXED; }
  SFX.update();
  syncVisuals(dt);
  renderFrame();
  if (++frame % 20 === 0) updateProgress(false);
  if (!window.__READY) window.__READY = true;
}

let labYaw = 0, labZoom = 1, labFixed = false;
function labView(yaw, zoom, draw = true) {
  labYaw = Number.isFinite(yaw) ? yaw : -Math.PI / 2;
  labZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const aspect = innerWidth / Math.max(1, innerHeight);
  camera.far = 14;  // Exclude the distant stands from the inspection view.
  viewHalfH = Math.max(1.55 / labZoom, 1.65 / aspect);
  layoutCamera();
  camOverride = null;
  camSide = { yaw: labYaw, up: 1.15, fixed: labFixed };
  syncVisuals(0);
  if (draw) renderFrame();
  return { yaw: labYaw, zoom: labZoom, halfHeight: viewHalfH };
}

// ---------- стартовый экран и вход в игру (F11/F12) ----------
// Карточки участков и загрузочный слой живут в index.html (видны до загрузки модуля);
// модуль читает выбор из window.__BOOT и входит в игру через enterGame(i).
const startEl = document.getElementById('start');
const LAB_STADIUM_ID = YARD_CATALOG.find(y => y.key === 'stadium')?.id ?? YARD_CATALOG.at(-1)?.id ?? 0;
const BOOT = MOTION_LAB ? { pick: LAB_STADIUM_ID, chosen: false }
  : (window.__BOOT || { pick: YARD_CATALOG[0].id, chosen: false });
let startPending = !MOTION_LAB && !!startEl;
if (MOTION_LAB) {
  const bootEl = document.getElementById('boot');
  if (startEl) { startEl.inert = true; startEl.classList.add('gone'); }
  if (bootEl) { bootEl.inert = true; bootEl.classList.add('gone'); }
  motor.on = false; motor.crank = 0;
}
function startGame() {
  if (!startPending) return;
  startPending = false;
  SFX.prime();                                  // контекст + декодирование + фон
  if (startEl && startEl.isConnected) {
    startEl.classList.add('gone');
    startEl.inert = true;
  }
  setTimeout(() => setEngine(true), 300);       // пуск со звуком, после жеста
}
function enterGame(i) {
  const idx = Number.isFinite(i) ? i : (BOOT.pick ?? YARD_CATALOG[0].id);
  if (idx !== plotIndex) applyPlot(idx);
  yardPickerPending = false;
  clearKeys();
  try { localStorage.setItem('lawn.plot', String(plotIndex)); } catch (e) { /* приватный режим */ }
  startGame();
  const boot = document.getElementById('boot');
  if (boot) { boot.classList.add('gone'); setTimeout(() => boot.remove(), 500); }
}
if (!MOTION_LAB && startEl) {
  // пока карточка на экране — мотор выключен (заглушён), хотя игра рисуется
  motor.on = false;
  motor.crank = 1;
}
applyPlot(Object.prototype.hasOwnProperty.call(BOOT, 'pick') ? BOOT.pick : YARD_CATALOG[0].id);
if (MOTION_LAB) labView(labYaw, labZoom, false);
if (startEl) updateEngineUI();
// участок выбрали, пока грузился модуль — входим сразу
if (BOOT.chosen) enterGame(BOOT.pick);
if (!MOTION_LAB) requestAnimationFrame(tick);

// ---------- хуки для приёмки ----------
window.__MOW = {
  // маска: геометрия и принудительная полная заливка (для сверки частичной)
  get mask() { return { ...mask }; },
  maskFullUpload() { maskFullUpload(); renderFrame(); },
  get state() { return { ...state }; },
  // диагностика коллизий: препятствия текущего участка (копии)
  get obstacles() { return OBSTACLES.map(o => ({ ...o })); },
  keys,
  get cutting() { return { fresh: freshCut, count: cuttings?.count ?? 0 }; },
  get motor() { return { on: motor.on, crank: +motor.crank.toFixed(3), sound: { ...SFX.status } }; },
  sfx: SFX,
  mute: (m) => { SFX.setMuted(m === undefined ? !SFX.isMuted() : m); updateMuteUI(); return SFX.isMuted(); },
  setEngine,
  get plot() { return { index: plotIndex, name: plot.name, w: LAWN_W, d: LAWN_D, count: PLOTS.length,
    kind: plot.kind, lawns: LAWNS.map(L => ({ ...L })) }; },
  setPlot: applyPlot,
  plots: PLOTS,
  get guide() { return mowGuide ? { ...mowGuide } : null; },
  get menuState() { return { ...menu, dist: +offLawnDist.toFixed(3) }; },
  openMenu, closeMenu,
  lawnDistance,
  checkLayout: layoutProblems,
  renderer,
  scene,
  camera,
  screenToWorld(px, py) {
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2((px - r.left) / r.width * 2 - 1, -((py - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    const t = -rc.ray.origin.y / rc.ray.direction.y;
    const p = rc.ray.origin.clone().addScaledVector(rc.ray.direction, t);
    return [p.x, p.z];
  },
  shadows() { return { mode: 'shadow-map', res: SHADOW_RES,
    sun: SUN.toArray().map(n => +n.toFixed(3)),
    casters: 1 /* fence */ + 1 /* mowerRoot со всей позой манекена */,
    debug: debugOn }; },
  debug(on) {
    debugOn = !!on;
    dbgGroup.visible = debugOn;
    deckLine.visible = debugOn;
    if (debugOn) { updateDebug(); renderFrame(); }
    return debugOn;
  },
  setKeys(partial) { Object.assign(keys, partial); },
  simulate(seconds, keysOverride) {
    const saved = { ...keys };
    if (keysOverride) Object.assign(keys, keysOverride);
    const steps = Math.round(seconds / FIXED);
    for (let i = 0; i < steps; i++) physicsStep(FIXED);
    if (keysOverride) Object.assign(keys, saved);
    syncVisuals(0.016);
    renderFrame();
    updateProgress(true);
    return { ...state };
  },
  teleport(x, z, heading) {
    freshCut = 0; cuttings?.clear();
    state.x = x; state.z = z; state.heading = heading; state.speed = 0;
    mowGuide = null; guidePause = 0;
    stampHere();
    syncVisuals(0.016);
    renderFrame();
  },
  sampleMask(x, z) {
    const [px, py] = worldToMask(x, z);
    const d = mctx.getImageData(Math.round(px), Math.round(py), 1, 1).data;
    return d[0] / 255;
  },
  mowedFraction,
  guideLanes: () => ({ x: guideLanes('x'), z: guideLanes('z') }),
  // диагностика покрытия: где знаменатель считает площадь косимой, а маска пустая
  uncovered(maxPoints = 60) {
    drawMaskToProgress();
    const d = pctx.getImageData(0, 0, PROG_W, PROG_H).data;
    const pts = [];
    let bad = 0;
    for (let py = 0; py < PROG_H; py++) {
      for (let px = 0; px < PROG_W; px++) {
        const i = py * PROG_W + px;
        if (!mowRegion[i] || d[i * 4] > 0) continue;
        bad++;
        if (pts.length < maxPoints) {
          pts.push([+((px + 0.5) / PROG_W * LAWN_W - LAWN_W / 2).toFixed(2),
                    +((py + 0.5) / PROG_H * LAWN_D - LAWN_D / 2).toFixed(2)]);
        }
      }
    }
    return { bad, total: MOW_PIXELS, pts };
  },
  reset,
  probePixel(x, z) {
    renderFrame(); // без preserveDrawingBuffer буфер живёт только внутри задачи
    const v = new THREE.Vector3(x, TALL_H * 0.5, z).project(camera);
    const c = renderer.domElement;
    const gl = renderer.getContext();
    const buf = new Uint8Array(4);
    gl.readPixels(Math.round((v.x * 0.5 + 0.5) * c.width), Math.round((v.y * 0.5 + 0.5) * c.height),
      1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    return [buf[0], buf[1], buf[2]];
  },
  probeBlock(x, z, px) {
    renderFrame();
    const v = new THREE.Vector3(x, 0, z).project(camera);
    const c = renderer.domElement;
    const gl = renderer.getContext();
    const cx = Math.round((v.x * 0.5 + 0.5) * c.width);
    const cy = Math.round((v.y * 0.5 + 0.5) * c.height);
    const buf = new Uint8Array(px * px * 4);
    gl.readPixels(cx - (px >> 1), cy - (px >> 1), px, px, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const g = [];
    for (let i = 1; i < buf.length; i += 4) g.push(buf[i]);
    g.sort((a, b) => a - b);
    const med = g[g.length >> 1];
    let dark = 0, light = 0;
    for (const q of g) { if (q < med - 25) dark++; if (q > med + 25) light++; }
    return { med, dark, light, total: g.length };
  },
  pump(now) { tick(now ?? performance.now()); },
  // QA: отключить отрисовку (симуляция остаётся), потом вернуть — так прогоны
  // покрытия на софт-рендере не упираются в таймаут
  noRender(on) {
    renderEnabled = !on;
    if (!on) { syncVisuals(0.016); renderFrame(); }
    return !renderEnabled;
  },
  setShadow(on) {
    shadowEnabled = !!on;
    if (!shWhiteTex) {
      shWhiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      shWhiteTex.needsUpdate = true;
    }
    groundUniforms.uShadow.value = on ? shadowRT.texture : shWhiteTex;
    return shadowEnabled;
  },
  // временный просмотр содержимого карты теней на отладочной плоскости
  shadowView(on) {
    debugOn = !!on; dbgGroup.visible = !!on;
    deckLine.visible = false; bladeLine.visible = false;
    dbgPlane.material.map = on ? shadowRT.texture : dbgTex;
    dbgPlane.material.color.set(on ? 0xffffff : 0xff5544);
    dbgPlane.material.opacity = on ? 1.0 : 0.5;
    dbgPlane.scale.set(on ? 3 : 1, on ? 7 / 3 : 1, 1);
    dbgPlane.material.needsUpdate = true;
  },
  sideCam(on, yaw = 0, up = 0) { camSide = on ? { yaw, up } : null; syncVisuals(0.016); renderFrame(); },
  setView(x, z, halfH) {
    camOverride = (x === null) ? null : { x, z };
    if (halfH) { viewHalfH = halfH; layoutCamera(); }
    if (camOverride) { camTarget.set(x, 0, z); syncVisuals(0.016); renderFrame(); }
  },
  // --- хуки походки и разворота (приёмка задач A/B) ---
  footWorld(side) {
    const f = gait.feet[side === 'left' ? 0 : 1];
    return { x: f.sole.x, y: f.sole.y, z: f.sole.z, yaw: f.yaw, mode: f.mode };
  },
  get gait() {
    return { phase: gait.phase, steps: gait.steps, stepLen: gait.L,
      stance: gait.steps % 2 === 0 ? 'left' : 'right',
      charSpeed: gait.charSpeed, yawRate: gait.yawRate, settle: gait.settle,
      poseMode: pose.mode, beta: pose.beta, twist: gait.twist,
      relaxing: gait.relaxing, settled: gait.settled,
      clipOn: !!CLIP.data, clipName: CLIP.gen && CLIP.gen.name,
      clipBlend: +CLIP.blend.toFixed(2), clipBob: +CLIP.bob.toFixed(3),
      clipRate: CLIP.gen && +CLIP.gen.rate.toFixed(2), clipKL: CLIP.gen && +CLIP.gen.kL.toFixed(2),
      clipT: CLIP.gen ? +CLIP.gen.t.toFixed(4) : 0, clipDur: CLIP.gen ? +CLIP.gen.clip.dur.toFixed(3) : 0 };
  },
  charWorld() {
    const [x, z] = charWorldXZ();
    return { x, z, angle: pose.angle, radius: Math.hypot(pose.localX, pose.localZ),
      dx: x - state.x, dz: z - state.z };
  },
  // руки: кисть должна стоять ровно на грипе (F8)
  handsDebug() {
    mowerRoot.updateMatrixWorld(true);
    const w = o => { const v = new THREE.Vector3(); o.getWorldPosition(v); return { x: v.x, y: v.y, z: v.z }; };
    const hL = w(handL), hR = w(handR);
    const gL = new THREE.Vector3().copy(gripL); mowerRoot.localToWorld(gL);
    const gR = new THREE.Vector3().copy(gripR); mowerRoot.localToWorld(gR);
    return { left: Math.hypot(hL.x - gL.x, hL.y - gL.y, hL.z - gL.z),
             right: Math.hypot(hR.x - gR.x, hR.y - gR.y, hR.z - gR.z) };
  },
  // диагностика IK: мировые позиции бедра/колена/лодыжки (проверка сгиба вперёд)
  legDebug(side) {
    const leg = side === 'left' ? legL : legR;
    mowerRoot.updateMatrixWorld(true);
    const w = o => { const v = new THREE.Vector3(); o.getWorldPosition(v); return { x: v.x, y: v.y, z: v.z }; };
    const hip = w(leg.hip), knee = w(leg.knee), foot = w(leg.foot);
    const f = gait.feet[side === 'left' ? 0 : 1];
    // колено должно быть выше лодыжки и ниже бедра, и смещено вперёд по курсу фигуры
    const fwd = { x: Math.sin(pose.angle), z: Math.cos(pose.angle) };
    const chord = { x: f.sole.x - hip.x, z: f.sole.z - hip.z };
    const kneeOff = { x: knee.x - hip.x, z: knee.z - hip.z };
    const forwardDot = kneeOff.x * fwd.x + kneeOff.z * fwd.z;
    // сгиб вперёд относительно хорды бедро→лодыжка (анterior, не вывернуто назад):
    // в сагиттальной плоскости (z вперёд, y вверх) передняя нормаль хорды = (-Cy, Cz)
    const Cy = f.sole.y - hip.y, Cz = chord.x * fwd.x + chord.z * fwd.z;
    const Kz = forwardDot, Ky = knee.y - hip.y;
    const anteriorDot = -Kz * Cy + Ky * Cz;
    // строгая проверка в локальной системе фигуры (полюс IK = +z, h>=0):
    const hl = charGroup.worldToLocal(new THREE.Vector3(hip.x, hip.y, hip.z));
    const kl = charGroup.worldToLocal(new THREE.Vector3(knee.x, knee.y, knee.z));
    const al = charGroup.worldToLocal(new THREE.Vector3(
      f.sole.x - Math.sin(f.yaw) * ANKLE_OFF, f.sole.y + ANKLE_H,
      f.sole.z - Math.cos(f.yaw) * ANKLE_OFF));
    const lCy = al.y - hl.y, lCz = al.z - hl.z;
    const lKz = kl.z - hl.z, lKy = kl.y - hl.y;
    const anteriorLocal = -lKz * lCy + lKy * lCz;
    const sl = charGroup.worldToLocal(new THREE.Vector3(f.sole.x, f.sole.y, f.sole.z));
    return { hip, knee, foot, soleY: f.sole.y, mode: f.mode, yaw: f.yaw,
      soleLocalX: sl.x, soleLocalZ: sl.z,
      kneeAboveAnkle: knee.y > f.sole.y, kneeBelowHip: knee.y < hip.y,
      kneeForwardDot: forwardDot, anteriorDot, anteriorLocal };
  },
  // simulate с покадровым логом стоп/фазы для числовых ассертов
  enterGame,
  ...(MOTION_LAB ? { lab: {
    get error() { return CLIP.error; },
    reset() {
      clearKeys();
      yardPickerPending = false; menu.open = false; transitionBusy = false;
      motor.on = false; motor.crank = 0;
      // Only the operator moves in the lab. Keep the stadium geometry and mask.
      Object.assign(state, START, { speed: 0, walkPhase: 0, distance: 0 });
      for (const key of Object.keys(sec)) sec[key] = 0;
      for (const wheel of wheels) wheel.rotation.x = 0;
      mowGuide = null; guidePause = 0; prevBlade = null;
      reinitGait();
      labView(labYaw, labZoom);
      return { ...state };
    },
    step(stepKeys = {}, frames = 1, draw = true) {
      if (CLIP.status === 'error') throw new Error(`Motion clips failed to load: ${CLIP.error}`);
      if (CLIP.status !== 'ready') throw new Error('Motion clips are still loading');
      clearKeys();
      Object.assign(keys, stepKeys || {});
      const count = Math.max(0, Math.floor(Number.isFinite(frames) ? frames : 1));
      for (let i = 0; i < count; i++) {
        physicsStep(FIXED);
        syncVisuals(FIXED);
      }
      if (draw) renderFrame();
      return { ...state };
    },
    view(yaw = 0, zoom = 1, fixed = false) { labFixed = fixed; return labView(yaw, zoom); }
  } } : {}),
  // приёмка: прокрасить газоны целиком (для проверки экрана «готово»)
  mowAll() {
    for (const L of LAWNS) {
      // полосами: штрих нулевой длины canvas не рисует
      for (let z = L.z - L.d / 2; z <= L.z + L.d / 2; z += 0.2) stampBlade(L.x - L.w / 2, z, L.x + L.w / 2, z);
    }
    maskFullUpload();
    updateProgress(true);
    syncVisuals(0.016); renderFrame();
    return mowedFraction();
  },
  setSecondary(on) { SECONDARY_ON = !!on; syncVisuals(0.016); renderFrame(); return SECONDARY_ON; },
  setMaxSpeed(v) { MAX_SPEED = Math.max(0.2, +v || 1.3); return MAX_SPEED; },
  get side() { return gait.side; },
  gaitRun(seconds, keysOverride, every = 2) {
    const saved = { ...keys };
    if (keysOverride) Object.assign(keys, keysOverride);
    const n = Math.round(seconds / FIXED), log = [];
    for (let i = 0; i < n; i++) {
      physicsStep(FIXED);
      if (i % every === 0) {
        const [cx, cz] = charWorldXZ();
        const L = gait.feet[0], R = gait.feet[1];
        log.push({ t: +((i + 1) * FIXED).toFixed(4), ph: gait.phase, st: gait.steps,
          sl: gait.L, cs: gait.charSpeed,
          lx: L.sole.x, ly: L.sole.y, lz: L.sole.z, lm: L.mode,
          rx: R.sole.x, ry: R.sole.y, rz: R.sole.z, rm: R.mode,
          cx, cz, h: state.heading, mx: state.x, mz: state.z });
      }
    }
    if (keysOverride) Object.assign(keys, saved);
    syncVisuals(0.016); renderFrame(); updateProgress(true);
    return log;
  },
};
