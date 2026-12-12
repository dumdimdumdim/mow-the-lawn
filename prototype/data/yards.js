import layouts from './plots-v2.js';

// Keep the early picker independent of the larger geometry module.
export function buildYards(catalog) {
  const plots = new Array(catalog.length);
  const byKey = new Map(layouts.map(layout => [layout.key, layout]));
  for (const { id, key, name } of catalog) {
    if (!Number.isInteger(id) || id < 0 || id >= plots.length || plots[id]) {
      throw new Error(`Invalid or duplicate yard ID: ${id}`);
    }
    const layout = byKey.get(key);
    if (!layout) throw new Error(`Missing or duplicate yard layout: ${key}`);
    plots[id] = fromV2(layout, name);
    byKey.delete(key);
  }
  return plots;
}

function fromV2(v, name) {
  return {
    key: v.key,
    name,
    kind: v.kind || 'suburb',
    w: v.w,
    d: v.d,
    start: { ...v.start },
    lines: { ...v.lines },
    street: { ...v.street },
    sidewalk: { ...v.sidewalk },
    verge: { ...v.verge },
    house: v.house ? { ...v.house } : null,
    garages: (v.garages || []).map(ga => ({ ...ga })),
    drive: v.drive ? { ...v.drive } : null,
    walks: (v.walks || []).map(r => ({ ...r })),
    lawns: (v.lawns || []).map(r => ({ x: r.x, z: r.z, w: r.w, d: r.d })),
    beds: (v.beds || []).map(r => ({ ...r })),
    trees: (v.trees || []).map(t => ({ ...t })),
    bushes: (v.bushes || []).map(b => ({ ...b })),
    holes: (v.holes || []).map(h => ({ ...h })),
    mailbox: v.mailbox ? { ...v.mailbox } : null,
    porch: v.porch ? { ...v.porch } : null,
    front_fence: v.front_fence ? { ...v.front_fence } : null,
    fence: v.fence ? { ...v.fence } : null,
    menu_zones: (v.menu_zones || []).map(zn => ({ ...zn })),
    neighbors: (v.neighbors || []).map(nb => ({ ...nb })),
    // стадион (D2)
    pitch: v.pitch ? { ...v.pitch } : null,
    boards: v.boards ? { ...v.boards } : null,
    stands: (v.stands || []).map(st => ({ ...st })),
    goals: (v.goals || []).map(gl => ({ ...gl })),
    goal_spec: v.goal_spec ? { ...v.goal_spec } : null,
    corner_flags: v.corner_flags ? { ...v.corner_flags } : null,
    markings: v.markings ? { ...v.markings } : null,
    // поля старого формата: новые участки их не используют
    gravel: [], patio: null, apron: v.apron ? { ...v.apron } : null, gate: null, path: null,
    bbq: null, table: null, bench: null, ghosts: [], ghostTrees: [],
  };
}
