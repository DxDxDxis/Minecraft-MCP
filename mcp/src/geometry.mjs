import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { expandComponent } from './residence.mjs';
import { transformState } from './transforms.mjs';

// Only data enters this compiler. Operands are earlier named sets, never JavaScript expressions.
export const xyz = z.array(z.int().min(-60000000).max(60000000)).length(3);
const half = z.array(z.number().min(-60000000).max(60000000).multipleOf(0.5)).length(3);
const name = z.string().min(1).max(128);
const block = z
  .string()
  .max(256)
  .regex(/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/);
const state = z.record(z.string().regex(/^[a-z0-9_]+$/), name);
export const angle = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export const mirror = z.enum(['none', 'x', 'z']);
export const boxSchema = z.strictObject({ from: xyz, to: xyz, reason: z.string().optional() });
export const targetSchema = z.strictObject({ name, at: xyz, kind: name.optional() });
const axis = z.enum(['x', 'y', 'z']);
const choice = z.strictObject({ use: block, weight: z.number().positive().optional() });
const mixture = z.strictObject({
  weighted: z.array(choice).min(1).optional(),
  gradient: z.array(block).min(1).optional(),
  axis: axis.optional(),
  range: z.array(z.number()).length(2).optional(),
  block: block.optional(),
  state: state.optional(),
});
const material = z.union([block, mixture]);
const rawEdit = z.strictObject({
  at: xyz,
  use: material.optional(),
  block: block.optional(),
  state: state.optional(),
  phase: name.optional(),
  group: name.optional(),
  replacePlan: z.boolean().optional(),
});
const opNames = [
  'put',
  'line',
  'plane',
  'box',
  'outline',
  'shell',
  'corners',
  'ellipse',
  'ellipsoid',
  'clip',
  'polyline',
  'arc',
  'bezier',
  'sweep',
  'polygon',
  'extrude',
  'group',
  'copy',
  'translate',
  'rotate',
  'mirror',
  'array',
  'union',
  'subtract',
  'intersect',
  'mask',
  'pair',
  'attach',
  'orient',
  'clear',
  'components',
  'edits',
];
const required = (at, condition, message) => {
  if (!condition)
    throw Object.assign(new Error(`${at}: ${message}`), { code: 'invalid_program', details: { path: at } });
};
const fields = {
  id: name,
  op: z.enum(opNames),
  use: material,
  block,
  state,
  phase: name,
  group: name,
  replacePlan: z.boolean(),
  alsoMirrorX: z.number().multipleOf(0.5),
  at: xyz,
  from: xyz,
  to: xyz,
  axis,
  faces: z.union([
    z.enum(['sides', 'all']),
    z.array(z.enum(['north', 'east', 'south', 'west', 'top', 'bottom'])).min(1),
  ]),
  thickness: z.int().positive(),
  center: half,
  radius: z.union([z.number().positive(), z.array(z.number().positive()).min(2).max(3)]),
  radii: z.array(z.number().positive()).min(2).max(3),
  start: z.number(),
  end: z.number(),
  steps: z.int().positive(),
  path: z.array(xyz).min(2),
  points: z.array(xyz).min(2),
  rings: z.array(z.array(xyz).min(3)).min(1),
  holes: z.array(z.array(xyz).min(3)),
  section: z.array(xyz).min(1),
  vector: xyz,
  offset: xyz,
  pivot: half,
  source: name,
  refs: z.array(name).min(1),
  count: z.int().positive(),
  spacing: xyz,
  rotation: angle,
  mirror,
  anchor: name,
  emit: z.boolean(),
  connected: z.boolean(),
  edits: z.array(rawEdit).min(1),
  components: z.array(z.record(z.string(), z.unknown())).min(1),
  facing: z.enum(['north', 'east', 'south', 'west', 'up', 'down']),
  face: z.enum(['north', 'east', 'south', 'west', 'up', 'down']),
  keepClear: z.array(boxSchema),
  supports: z.array(xyz),
  targets: z.array(targetSchema),
  preserve: z.array(boxSchema),
  protect: z.array(boxSchema),
  anchors: z.record(name, xyz),
};
const operation = z.strictObject(
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, k === 'op' ? v : v.optional()])),
);
export const programSchema = z.strictObject({
  version: z.literal(1),
  seed: z.union([z.int(), name]).optional(),
  palette: z.record(block, material).optional(),
  anchors: z.record(name, xyz).optional(),
  ops: z.array(operation).min(1).optional(),
  components: fields.components.optional(),
  edits: fields.edits.optional(),
});
export const constraintSchema = z.strictObject({
  supports: z
    .union([z.array(xyz), z.strictObject({ select: z.literal('planned_bottom_faces'), y: z.int().optional() })])
    .optional(),
  keepClear: z.array(boxSchema).optional(),
  preserve: z.array(boxSchema).optional(),
  protect: z.array(boxSchema).optional(),
  localProtect: z.array(boxSchema).optional(),
  adjustable: z
    .strictObject({
      allowRotations: z.array(angle).min(1).optional(),
      allowSupports: z.boolean().optional(),
      maxRise: z.int().nonnegative().optional(),
      supportMaterial: block.optional(),
    })
    .optional(),
  replaceAtWrites: z.array(block).optional(),
});
export const checksSchema = z.strictObject({
  entry: xyz.optional(),
  approach: xyz.optional(),
  targets: z.array(targetSchema).optional(),
  paths: z.boolean().optional(),
  visual: z.boolean().optional(),
  interactions: z.boolean().optional(),
  mechanical: z.boolean().optional(),
  reference: z.boolean().optional(),
});
export const briefSchema = z.union([
  z.string(),
  z.strictObject({
    intent: z.string().optional(),
    sources: z.array(z.string()).optional(),
    observed: z.array(z.string()).optional(),
    inferred: z.array(z.string()).optional(),
    changes: z.array(z.string()).optional(),
    creative: z.array(z.string()).optional(),
  }),
]);
const zero = [0, 0, 0],
  axes = ['x', 'y', 'z'];
const dirs = {
  north: [0, 0, -1],
  east: [1, 0, 0],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
};
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, n) => a.map((v) => v * n);
const key = (at) => at.join(',');
const tag = (b) => (b.includes(':') ? b : 'minecraft:' + b);
const bounds = (a, b) => ({ from: a.map((v, i) => Math.min(v, b[i])), to: a.map((v, i) => Math.max(v, b[i])) });
export const inside = (p, r) =>
  p.every((v, i) => v >= Math.min(r.from[i], r.to[i]) && v <= Math.max(r.from[i], r.to[i]));
const degrees = (deg) => (deg * Math.PI) / 180;
const normalizedState = (s) => Object.fromEntries(Object.entries(s ?? {}).sort(([a], [b]) => a.localeCompare(b)));
function noise(seed, op, p) {
  let n = 2166136261;
  for (const c of `${seed}|${op}|${key(p)}`) n = Math.imul(n ^ c.codePointAt(0), 16777619);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function choose(use, p, ctx, seen = new Set()) {
  if (typeof use === 'string') {
    if (!Object.hasOwn(ctx.palette, use)) return { block: tag(use) };
    required(ctx.path, !seen.has(use), `cyclic material reference ${use}`);
    seen.add(use);
    return choose(ctx.palette[use], p, ctx, seen);
  }
  required(
    ctx.path,
    !!use && [use.block, use.weighted, use.gradient].filter(Boolean).length === 1,
    'specify one block, gradient or weighted material',
  );
  if (use.block) return { block: tag(use.block), state: use.state };
  if (use.gradient) {
    const axis = axes.indexOf(use.axis ?? 'y'),
      [a, b] = use.range ?? [ctx.op.from?.[axis], ctx.op.to?.[axis]];
    required(ctx.path, Number.isFinite(a) && Number.isFinite(b), 'gradient needs range:[start,end] or from/to');
    const t = Math.max(0, Math.min(1, (p[axis] - a) / (b - a || 1)));
    return choose(use.gradient[Math.round(t * (use.gradient.length - 1))], p, ctx, seen);
  }
  let pick = noise(ctx.seed, ctx.id, p) * use.weighted.reduce((n, s) => n + (s.weight ?? 1), 0);
  for (const item of use.weighted) if ((pick -= item.weight ?? 1) < 0) return choose(item.use, p, ctx, seen);
  return choose(use.weighted.at(-1).use, p, ctx, seen);
}
function* line(a, b, connected = false) {
  const diff = sub(b, a),
    n = Math.max(...diff.map(Math.abs));
  yield a;
  let prev = a;
  for (let i = 1; i <= n; i++) {
    const next = a.map((v, k) => Math.round(v + (i * diff[k]) / n));
    if (connected) {
      for (let j = 0; j < 3; j++)
        if (next[j] !== prev[j]) {
          prev = [...prev];
          prev[j] = next[j];
          yield prev;
        }
    } else yield next;
  }
}
function* chain(points, connected) {
  for (let i = 1; i < points.length; i++) yield* line(points[i - 1], points[i], connected);
}
function* box(a, b) {
  const {
    from: [x, y, z],
    to: [X, Y, Z],
  } = bounds(a, b);
  for (let j = y; j <= Y; j++) for (let i = x; i <= X; i++) for (let k = z; k <= Z; k++) yield [i, j, k];
}
function* planes(op, path) {
  const { from: a, to: b } = bounds(op.from, op.to),
    dims = a.map((v, i) => b[i] - v + 1),
    flat = dims.findIndex((v) => v === 1),
    t = op.thickness ?? 1;
  if (op.op === 'plane' || op.op === 'outline') required(path, flat >= 0, 'expected a flat plane');
  if (op.op === 'corners') {
    for (const x of new Set([a[0], b[0]]))
      for (const z of new Set([a[2], b[2]])) yield* line([x, a[1], z], [x, b[1], z]);
    return;
  }
  if (op.op === 'shell' || op.op === 'outline') {
    const faces = op.op === 'outline' ? null : (op.faces ?? 'all');
    for (const [i, labels] of [
      ['west', 'east'],
      ['bottom', 'top'],
      ['north', 'south'],
    ].entries()) {
      if ((faces === null && flat === i) || (faces === 'sides' && i === 1)) continue;
      for (const side of [0, 1]) {
        if (Array.isArray(faces) && !faces.includes(labels[side])) continue;
        const lo = a.slice(),
          hi = b.slice();
        if (side) lo[i] = Math.max(a[i], b[i] - t + 1);
        else hi[i] = Math.min(b[i], a[i] + t - 1);
        yield* box(lo, hi);
      }
    }
  } else yield* box(a, b);
}
function* circular(op, path) {
  required(path, op.center && (op.radii || op.radius), 'center and radius are required');
  const is3D = op.op === 'ellipsoid',
    normal = axes.indexOf(op.axis ?? 'y'),
    r = op.radii ?? op.radius,
    ax = [0, 1, 2].filter((i) => is3D || i !== normal);
  const rs = typeof r === 'number' ? ax.map(() => r) : r;
  required(path, rs.length === ax.length, 'one positive radius per active axis');
  if (!is3D) required(path, Number.isInteger(op.center[normal]), 'plane position must be integral');
  const point = (v) => {
    const p = [...op.center];
    ax.forEach((i, n) => (p[i] = Math.round(op.center[i] + v[n] * rs[n])));
    return p;
  };
  if (op.op === 'arc') {
    const start = degrees(op.start ?? 0),
      sweep = degrees((op.end ?? 360) - (op.start ?? 0));
    const n = op.steps ?? Math.ceil(Math.max(1, Math.abs(sweep) * Math.max(...rs) * 2));
    required(path, Number.isSafeInteger(n) && n < 20_000_000, 'arc sampling is too large for one region');
    let prior;
    for (let i = 0; i <= n; i++) {
      let a = start + (sweep * i) / n;
      const p = point([Math.cos(a), Math.sin(a)]);
      if (prior) yield* line(prior, p, op.connected);
      prior = p;
    }
    return;
  }
  const low = [...op.center],
    high = [...op.center];
  ax.forEach((i, n) => {
    low[i] = Math.ceil(op.center[i] - rs[n]);
    high[i] = Math.floor(op.center[i] + rs[n]);
  });
  capacity(low, high, path);
  for (const p of box(low, high)) {
    const d = (radius) => ax.reduce((n, i, j) => n + ((p[i] - op.center[i]) / radius[j]) ** 2, 0);
    if (d(rs) > 1 + 1e-10) continue;
    if (op.thickness && rs.every((v) => v > op.thickness) && d(rs.map((v) => v - op.thickness)) < 1 - 1e-10)
      continue;
    yield p;
  }
}
function capacity(a, b, path) {
  const count = a.reduce((n, v, i) => n * (Math.abs(v - b[i]) + 1), 1);
  if (!Number.isSafeInteger(count) || count > 12_000_000)
    throw Object.assign(new Error(`${path}: split the operation into independent regions or use a streamed box`), {
      code: 'region_required',
      details: { path, estimate: count },
    });
}
function* polygon(op, path) {
  const rings = op.rings ?? [op.points ?? op.path, ...(op.holes ?? [])];
  const axis = axes.indexOf(op.axis ?? 'y'),
    [u, v] = [0, 1, 2].filter((i) => i !== axis),
    c = rings[0]?.[0];
  required(
    path,
    c && rings.every((r) => r.length >= 3 && r.every((p) => p[axis] === c[axis])),
    'polygon requires coplanar rings of 3+ points',
  );
  const [lo, hi] = rings[0].reduce(
    ([lo, hi], p) => [lo.map((x, i) => Math.min(x, p[i])), hi.map((x, i) => Math.max(x, p[i]))],
    [[...c], [...c]],
  );
  capacity(lo, hi, path);
  function contains(p, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j],
        b = ring[i];
      if (
        (b[u] - a[u]) * (p[v] - a[v]) === (b[v] - a[v]) * (p[u] - a[u]) &&
        p[u] >= Math.min(a[u], b[u]) &&
        p[u] <= Math.max(a[u], b[u]) &&
        p[v] >= Math.min(a[v], b[v]) &&
        p[v] <= Math.max(a[v], b[v])
      )
        return true;
      if (a[v] > p[v] !== b[v] > p[v] && p[u] < ((b[u] - a[u]) * (p[v] - a[v])) / (b[v] - a[v]) + a[u])
        inside = !inside;
    }
    return inside;
  }
  for (const p of box(lo, hi))
    if (contains(p, rings[0]) && !rings.slice(1).some((r) => contains(p, r))) {
      if (op.op === 'extrude') {
        required(path, op.vector, 'extrude needs vector');
        yield* line(p, add(p, op.vector), op.connected);
      } else yield p;
    }
}
function* points(op, path) {
  switch (op.op) {
    case 'put':
    case 'attach':
    case 'orient':
    case 'pair':
      required(path, op.at, 'at is required');
      yield op.at;
      return;
    case 'clear':
      if (op.at) {
        yield op.at;
        return;
      }
    case 'line':
    case 'plane':
    case 'box':
    case 'shell':
    case 'outline':
    case 'corners':
      required(path, op.from && op.to, 'from and to are required');
      if (op.op === 'line') yield* line(op.from, op.to, op.connected);
      else yield* planes(op, path);
      return;
    case 'arc':
    case 'ellipse':
    case 'ellipsoid':
      yield* circular(op, path);
      return;
    case 'polygon':
    case 'extrude':
      yield* polygon(op, path);
      return;
    case 'polyline':
    case 'sweep': {
      const route = op.path ?? op.points;
      required(path, route, 'path is required');
      if (op.op === 'sweep') required(path, op.section, 'section is required');
      for (const p of chain(route, op.connected)) for (const delta of op.section ?? [zero]) yield add(p, delta);
      return;
    }
    case 'bezier': {
      const controls = op.points ?? op.path;
      required(path, controls && controls.length <= 64, 'expected 2 to 64 control points');
      const n =
        op.steps ??
        Math.ceil(
          controls.slice(1).reduce((sum, p, i) => sum + Math.max(...sub(p, controls[i]).map(Math.abs)), 1) * 2,
        );
      required(path, n < 20_000_000, 'split this curve into shorter segments');
      let prev;
      for (let i = 0; i <= n; i++) {
        let t = i / n,
          v = controls;
        while (v.length > 1) v = v.slice(1).map((p, j) => p.map((c, k) => v[j][k] * (1 - t) + c * t));
        const p = v[0].map(Math.round);
        if (prev) yield* line(prev, p, op.connected);
        prev = p;
      }
      return;
    }
    default:
      required(path, false, `unsupported operation ${op.op}`);
  }
}
function transform(op, ctx, n = 0) {
  const pivot = op.pivot ?? zero,
    rotation = op.rotation ?? 0,
    m = op.mirror ?? (op.op === 'mirror' ? (op.axis ?? 'x') : 'none');
  required(ctx.path, m !== 'y', 'mirror only supports x or z');
  let shift = add(op.offset ?? op.vector ?? zero, mul(op.spacing ?? zero, n));
  if (op.anchor) {
    required(ctx.path, ctx.anchors.has(op.anchor), `unknown anchor ${op.anchor}`);
    shift = add(shift, ctx.anchors.get(op.anchor));
  }
  const pos = (p) => {
    let [x, y, z] = sub(p, pivot);
    if (m === 'x') x = -x;
    if (m === 'z') z = -z;
    const q =
      rotation === 90 ? [-z, y, x] : rotation === 180 ? [-x, y, -z] : rotation === 270 ? [z, y, -x] : [x, y, z];
    const at = add(add(q, pivot), shift);
    required(ctx.path, at.every(Number.isSafeInteger), 'transform moves blocks off the integer lattice');
    return at;
  };
  return { pos, state: (s) => transformState(s, rotation, m), id: `${ctx.id}:${n}` };
}
const metaKeys = ['keepClear', 'supports', 'targets', 'preserve', 'protect', 'attachments', 'anchors'];
function emptySet() {
  return {
    cells: new Map(),
    keepClear: [],
    supports: [],
    targets: [],
    preserve: [],
    protect: [],
    attachments: [],
    anchors: {},
  };
}
function mergeMeta(dest, source, pos = (p) => p) {
  for (const k of metaKeys) {
    if (k === 'anchors') {
      for (const [name, at] of Object.entries(source.anchors ?? {})) dest.anchors[name] = pos(at);
      continue;
    }
    for (const v of source[k] ?? [])
      dest[k].push(
        k === 'supports'
          ? pos(v)
          : k === 'attachments'
            ? { at: pos(v.at), support: pos(v.support) }
            : k === 'targets'
              ? { ...v, at: pos(v.at) }
              : { ...v, ...bounds(pos(v.from), pos(v.to)) },
      );
  }
}
function merge(set, cell, replace, path) {
  if (set.cells.size >= 650000 && !set.cells.has(key(cell.at)))
    throw Object.assign(new Error(`${path}: split a composite design into independent regions`), {
      code: 'region_required',
    });
  const k = key(cell.at),
    old = set.cells.get(k);
  if (old && !replace) {
    if (old.signature === cell.signature) return;
    throw Object.assign(
      new Error(`${path}: conflicting design cells at ${k}. Use replacePlan to override the plan.`),
      { code: 'overlapping_edits', details: { at: cell.at, earlier: old.opId, operation: cell.opId } },
    );
  }
  if (!cell.at.every(Number.isSafeInteger)) required(path, false, 'unsafe coordinates');
  set.cells.set(k, cell);
}
function stamp(dest, source, tr, ctx, replace = false) {
  for (const c of source.cells.values()) {
    const state = normalizedState(tr.state(c.material.state));
    const material = Object.keys(state).length ? { block: c.material.block, state } : { block: c.material.block };
    merge(
      dest,
      {
        ...c,
        at: tr.pos(c.at),
        material,
        signature: JSON.stringify(material),
        opId: ctx.id,
        ...(c.group ? { group: `${tr.id}:${c.group}` } : {}),
      },
      replace,
      ctx.path,
    );
  }
  mergeMeta(dest, source, tr.pos);
}
function expand(op, ctx, sets) {
  const out = emptySet();
  out.anchors = { ...(op.anchors ?? {}) };
  const get = (id) => {
    required(ctx.path, sets.has(id), `unknown or forward set reference ${id}`);
    return sets.get(id);
  };
  const put = (
    at,
    use = op.use ?? op.block,
    state = op.state,
    group = op.group,
    phase = op.phase,
    replace = false,
  ) => {
    const selected = choose(use, at, ctx),
      props = normalizedState({ ...selected.state, ...state });
    const material = { block: selected.block, ...(Object.keys(props).length ? { state: props } : {}) };
    merge(
      out,
      {
        at,
        material,
        signature: JSON.stringify(material),
        phase: phase ?? 'custom',
        opId: ctx.id,
        ...(op.op === 'clear' ? { clear: true } : {}),
        ...(group ? { group } : {}),
      },
      replace,
      ctx.path,
    );
  };
  if (
    [
      'group',
      'copy',
      'translate',
      'rotate',
      'mirror',
      'array',
      'union',
      'subtract',
      'intersect',
      'mask',
      'clip',
    ].includes(op.op)
  ) {
    const refs = op.refs ?? (op.source ? [op.source] : []);
    required(ctx.path, refs.length, 'use source or refs with earlier named operations');
    const sources = refs.map(get);
    if (['subtract', 'intersect', 'clip', 'mask'].includes(op.op)) {
      const first = sources[0],
        others = sources.slice(1);
      if (op.op === 'clip') required(ctx.path, op.from && op.to, 'clip needs from/to');
      else required(ctx.path, others.length, 'at least two refs are required');
      for (const [k, c] of first.cells) {
        const keep =
          op.op === 'clip'
            ? inside(c.at, op)
            : op.op === 'subtract'
              ? !others.some((s) => s.cells.has(k))
              : others.every((s) => s.cells.has(k));
        if (keep) out.cells.set(k, { ...c, opId: ctx.id });
      }
      mergeMeta(out, first);
    } else {
      const count = op.op === 'array' ? op.count : 1;
      required(ctx.path, count && (!op.count || op.spacing), 'array requires count and spacing');
      const cost = sources.reduce((n, s) => n + s.cells.size, 0) * count;
      if (!Number.isSafeInteger(cost) || cost > 650_000)
        throw Object.assign(
          new Error('Array exceeds one materialized region. Use a streamed array or smaller independent regions.'),
          { code: 'region_required', details: { operation: ctx.id, cost } },
        );
      for (let i = 0; i < count; i++)
        for (const source of sources) stamp(out, source, transform(op, ctx, i), ctx, op.replacePlan);
    }
  } else if (op.op === 'edits') {
    required(ctx.path, op.edits, 'edits are required');
    for (const e of op.edits) {
      put(e.at, e.use ?? e.block, e.state, e.group, e.phase, e.replacePlan);
      if (e.replacePlan) out.cells.get(key(e.at)).replacePlan = true;
    }
  } else if (op.op === 'components') {
    required(ctx.path, op.components, 'components are required');
    const cutouts = new Set();
    const builder = {
      plan: { ...out, size: [60000000, 60000000, 60000000] },
      put,
      cutout: (p) => cutouts.add(key(p)),
      reserved: (p) => cutouts.has(key(p)),
      has: (p) => out.cells.has(key(p)),
      reserve: (from, to, reason) => {
        capacity(from, to, ctx.path);
        if (from.reduce((n, v, i) => n * (1 + Math.abs(to[i] - v)), 1) > 250000)
          required(ctx.path, false, 'split this clearance into independent regions');
        out.keepClear.push({ ...bounds(from, to), reason });
        for (const p of box(from, to)) cutouts.add(key(p));
      },
      visit: (from, to, fn) => {
        capacity(from, to, ctx.path);
        for (const p of box(from, to)) fn(p);
      },
    };
    builder.put = (at, block, phase, state, group) => put(at, block, state, group, phase);
    const parts = op.components.map((c) => ctx.component.parse(c));
    const carve = (c) => ['opening', 'door', 'window', 'stairs', 'skylight'].includes(c.type);
    for (const c of [...parts.filter(carve), ...parts.filter((c) => !carve(c))]) expandComponent(builder, c);
  } else {
    if (op.op === 'pair') {
      required(ctx.path, op.at, 'pair needs at');
      const material = choose(op.use ?? op.block, op.at, ctx),
        facing = op.state?.facing ?? op.facing ?? 'north',
        group = op.group ?? `pair:${ctx.id}`;
      required(
        ctx.path,
        op.at && ['north', 'east', 'south', 'west'].includes(facing),
        'pair requires at and horizontal facing',
      );
      const props = { ...material.state, ...op.state, facing };
      if (material.block.endsWith('_door')) {
        for (const half of ['lower', 'upper'])
          put(
            half === 'lower' ? op.at : add(op.at, dirs.up),
            { block: material.block },
            { ...props, half },
            group,
          );
      } else if (material.block.endsWith('_bed')) {
        for (const part of ['foot', 'head'])
          put(
            part === 'foot' ? op.at : add(op.at, dirs[facing]),
            { block: material.block },
            { ...props, part },
            group,
          );
      } else required(ctx.path, false, 'pair expects a door or bed');
    } else
      for (const p of points(op, ctx.path)) {
        if (out.cells.size >= 650000)
          throw Object.assign(new Error('This composed operation needs a smaller compilation region.'), {
            code: 'region_required',
            details: { operation: ctx.id },
          });
        const state = { ...op.state };
        if (op.facing && !state.facing) state.facing = op.facing;
        if (op.op === 'attach') {
          const face = op.face ?? op.facing ?? state.facing;
          required(ctx.path, Object.hasOwn(dirs, face), 'attach needs a valid face');
          const support = add(p, mul(dirs[face], -1));
          out.attachments ??= [];
          out.attachments.push({ at: p, support, face });
          if (face === 'up') out.supports.push(p);
          else if (face !== 'down') state.facing ??= face;
        }
        put(p, op.op === 'clear' ? 'minecraft:air' : (op.use ?? op.block), state);
      }
  }
  mergeMeta(out, op);
  for (const [name, p] of Object.entries(out.anchors ?? {})) ctx.anchors.set(name, p);
  if (op.alsoMirrorX != null) {
    const original = { ...out, cells: new Map(out.cells) };
    for (const k of metaKeys) original[k] = k === 'anchors' ? { ...out[k] } : out[k].slice();
    stamp(out, original, transform({ mirror: 'x', pivot: [op.alsoMirrorX, 0, 0] }, ctx), ctx, op.replacePlan);
  }
  return out;
}
export const canonical = (value) =>
  value === undefined
    ? ''
    : value === null || typeof value !== 'object'
      ? JSON.stringify(value)
      : Array.isArray(value)
        ? `[${value.map(canonical).join(',')}]`
        : `{${Object.keys(value)
            .sort()
            .filter((k) => value[k] !== undefined)
            .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
            .join(',')}}`;
function finalize(plan, ctx, args) {
  if (!plan.cells.size)
    throw Object.assign(new Error('No operations produce a world edit.'), { code: 'empty_blueprint' });
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { at } of plan.cells.values())
    at.forEach((v, i) => {
      lo[i] = Math.min(lo[i], v);
      hi[i] = Math.max(hi[i], v);
    });
  const local = (p) => sub(p, lo),
    size = hi.map((v, i) => v - lo[i] + 1),
    palette = [],
    indices = new Map(),
    edits = [];
  const constraints = args.constraints ?? {},
    checks = args.checks ?? {};
  const supportRules = constraints.supports;
  const supports = new Map();
  for (const c of plan.cells.values()) {
    if (!indices.has(c.signature)) {
      indices.set(c.signature, palette.length);
      palette.push(c.material);
    }
    const at = local(c.at);
    edits.push({
      at,
      paletteIndex: indices.get(c.signature),
      phase: c.phase,
      opId: c.opId,
      ...(c.clear ? { clear: true } : {}),
      ...(c.group ? { group: c.group } : {}),
    });
    if (
      supportRules?.select &&
      !c.material.block.endsWith(':air') &&
      (supportRules.y == null || c.at[1] === supportRules.y) &&
      !plan.cells.has(key(add(c.at, dirs.down)))
    )
      supports.set(key(at), at);
  }
  const meta = emptySet();
  for (const [name, at] of Object.entries(args.program?.anchors ?? {})) meta.anchors[name] = local(at);
  mergeMeta(meta, plan, local);
  mergeMeta(
    meta,
    {
      keepClear: constraints.keepClear,
      preserve: constraints.preserve,
      protect: constraints.localProtect,
      targets: checks.targets,
      supports: Array.isArray(supportRules) ? supportRules : [],
    },
    local,
  );
  for (const p of meta.supports) supports.set(key(p), p);
  const b = {
    schemaVersion: 1,
    compiler: 'free-1',
    seed: ctx.seed,
    offset: lo,
    size,
    palette,
    edits,
    rooms: [],
    supports: [...supports.values()],
    keepClear: meta.keepClear,
    preserve: meta.preserve,
    localProtect: meta.protect,
    attachments: meta.attachments,
    targets: meta.targets,
    anchors: Object.fromEntries(Object.entries(meta.anchors).map(([k, p]) => [k, p])),
    ...(checks.entry ? { entry: local(checks.entry) } : {}),
    ...(checks.approach ? { approach: local(checks.approach) } : {}),
    checks,
    brief: args.brief,
    constraints,
  };
  if (checks.paths && (!(b.entry || b.approach) || !(b.targets.length || (b.entry && b.approach))))
    required('checks.paths', false, 'entry, approach or targets are missing');
  return b;
}
export function compileProgram(args, component) {
  const program = programSchema.parse(args.program),
    root = emptySet(),
    sets = new Map();
  const ctx = {
    palette: program.palette ?? {},
    seed: program.seed ?? randomUUID(),
    anchors: new Map(Object.entries(program.anchors ?? {})),
    component,
  };
  const ops = [...(program.ops ?? [])];
  if (program.components) ops.push({ op: 'components', components: program.components });
  if (program.edits) ops.push({ op: 'edits', edits: program.edits });
  required('program.ops', ops.length, 'provide ops, components or edits');
  const streamed = streamedProgram(args, program, ctx, ops);
  if (streamed) return streamed;
  for (const [i, op] of ops.entries()) {
    ctx.op = op;
    ctx.id = op.id ?? `#${i}`;
    ctx.path = `program.ops[${i}]`;
    required(ctx.path, !sets.has(ctx.id), `duplicate id ${ctx.id}`);
    required(ctx.path, !(op.block && op.use), 'use and block are mutually exclusive');
    if (op.op === 'clear')
      required(
        ctx.path,
        !op.block && !op.use && !op.state && !(op.at && (op.from || op.to)),
        'clear needs exactly one at or a from/to box and no material',
      );
    if (['box', 'plane', 'line', 'clear'].includes(op.op) && op.from && op.to) {
      const dimensions = op.from.map((v, i) => 1 + Math.abs(v - op.to[i]));
      const estimate = op.op === 'line' ? Math.max(...dimensions) : dimensions.reduce((n, v) => n * v, 1);
      if (!Number.isSafeInteger(estimate) || estimate > 650000)
        throw Object.assign(new Error(ctx.path + ': split this composite region before expansion'), {
          code: 'region_required',
          details: { estimate },
        });
    }
    const output = expand(op, ctx, sets);
    if (op.id) sets.set(op.id, output);
    if (op.emit !== false) {
      for (const c of output.cells.values()) merge(root, c, op.replacePlan || c.replacePlan, ctx.path);
      mergeMeta(root, output);
    }
  }
  return finalize(root, ctx, args);
}

// A dense primitive has an exact index-to-coordinate mapping. Persist only the
// descriptor and seed, then materialize consecutive sections for reports or jobs.
// Composite sets still go through the overlap and pairing checks above.
function streamedProgram(args, program, ctx, ops) {
  let op = ops[0],
    lo,
    hi,
    count,
    kind,
    spacing,
    source,
    origin;
  if (!op) return;
  if (ops.length === 1 && ['plane', 'box', 'line'].includes(op.op) && op.from && op.to && !op.connected) {
    const r = bounds(op.from, op.to);
    lo = r.from;
    hi = r.to;
    const dims = hi.map((v, i) => v - lo[i] + 1);
    if (op.op === 'plane') required('program.ops[0]', dims.includes(1), 'expected a flat plane');
    kind = op.op === 'line' ? 'line' : 'box';
    count = kind === 'box' ? dims.reduce((n, v) => n * v, 1) : Math.max(...dims);
  } else if (
    ops.length === 2 &&
    op.op === 'put' &&
    op.at &&
    op.id &&
    op.emit === false &&
    ops[1].op === 'array' &&
    ops[1].source === op.id &&
    ops[1].count &&
    ops[1].spacing
  ) {
    const array = ops[1];
    if (
      array.refs ||
      array.anchor ||
      array.pivot ||
      array.mirror ||
      array.rotation ||
      array.vector ||
      array.offset ||
      array.emit === false ||
      array.group ||
      array.alsoMirrorX != null ||
      array.supports ||
      array.targets ||
      array.keepClear ||
      array.protect ||
      array.preserve ||
      array.anchors
    )
      return;
    count = array.count;
    spacing = array.spacing;
    source = array.id ?? '#1';
    origin = op.at;
    if (!spacing.some(Boolean)) return;
    const end = add(origin, mul(spacing, count - 1));
    const r = bounds(origin, end);
    lo = r.from;
    hi = r.to;
    kind = 'array';
  } else return;
  if (count <= 100000) return;
  required('program.ops[0]', !(op.use && op.block), 'use and block are mutually exclusive');
  if (
    !Number.isSafeInteger(count) ||
    ![...lo, ...hi].every((v) => Number.isSafeInteger(v) && Math.abs(v) <= 60000000)
  )
    throw Object.assign(new Error('Estimated output exceeds safe index or coordinate range.'), {
      code: 'invalid_extent',
    });
  if (
    op.group ||
    op.alsoMirrorX != null ||
    op.supports ||
    op.keepClear ||
    op.targets ||
    op.protect ||
    op.preserve ||
    op.anchors ||
    (op.emit === false && kind !== 'array') ||
    args.constraints?.keepClear?.length ||
    args.constraints?.preserve?.length ||
    args.constraints?.localProtect?.length ||
    args.constraints?.supports ||
    args.checks?.entry ||
    args.checks?.targets ||
    args.checks?.approach ||
    args.checks?.paths
  )
    return;
  ctx.path = 'program.ops[0]';
  ctx.id = op.id ?? '#0';
  ctx.op = op;
  // Enumerate material leaves once, including every branch, to reject cycles and
  // unpaired stateful blocks before the first region can be submitted.
  const visit = (use, seen = new Set()) => {
    if (typeof use === 'string' && Object.hasOwn(ctx.palette, use)) {
      required(ctx.path, !seen.has(use), 'cyclic palette');
      visit(ctx.palette[use], new Set([...seen, use]));
      return;
    }
    if (use?.gradient) {
      for (const item of use.gradient) visit(item, seen);
      return;
    }
    if (use?.weighted) {
      for (const item of use.weighted) visit(item.use, seen);
      return;
    }
    const m = choose(use, lo, ctx);
    required(ctx.path, !/_(bed|door)$/.test(m.block), 'use explicit pair operations for doors or beds');
  };
  visit(op.use ?? op.block);
  choose(op.use ?? op.block, lo, ctx);
  const size = hi.map((v, i) => v - lo[i] + 1);
  return {
    schemaVersion: 1,
    compiler: 'free-1',
    seed: ctx.seed,
    offset: lo,
    size,
    palette: [],
    edits: [],
    rooms: [],
    targets: [],
    supports: [],
    keepClear: [],
    preserve: [],
    localProtect: [],
    attachments: [],
    anchors: Object.fromEntries([...ctx.anchors].map(([k, p]) => [k, sub(p, lo)])),
    constraints: args.constraints ?? {},
    checks: args.checks ?? {},
    brief: args.brief,
    stream: { kind, count, op, source, origin, spacing, palette: ctx.palette },
  };
}
function boxIndex(i, [w, h, d]) {
  // x/z chunks with 16-tall sections inside. Edge sections may be narrower.
  const bx = Math.floor(i / (16 * h * d)) * 16,
    wx = Math.min(16, w - bx);
  i -= bx * h * d;
  const bz = Math.floor(i / (wx * h * 16)) * 16,
    dz = Math.min(16, d - bz);
  i -= bz * wx * h;
  const by = Math.floor(i / (wx * dz * 16)) * 16,
    hy = Math.min(16, h - by);
  i -= by * wx * dz;
  return [bx + Math.floor(i / (hy * dz)), by + (Math.floor(i / dz) % hy), bz + (i % dz)];
}
export function materialize(b, cursor, limit) {
  if (!b.stream) return b;
  const { stream, ...rest } = b,
    { op, count, kind, spacing, source, origin } = stream;
  const ctx = { op, id: op.id ?? '#0', path: 'program.ops[0]', seed: b.seed, palette: stream.palette };
  const palette = [],
    edits = [],
    indices = new Map();
  for (let i = cursor; i < Math.min(count, cursor + limit); i++) {
    const at =
      kind === 'box'
        ? boxIndex(i, b.size)
        : kind === 'array'
          ? sub(add(origin, mul(spacing, i)), b.offset)
          : op.from.map((v, k) => Math.round(v + ((op.to[k] - v) * i) / (count - 1)) - b.offset[k]);
    const m = choose(op.use ?? op.block, kind === 'array' ? origin : add(at, b.offset), ctx);
    const state = normalizedState({ ...m.state, ...op.state });
    if (op.facing && !state.facing) state.facing = op.facing;
    const spec = { block: m.block, ...(Object.keys(state).length ? { state } : {}) },
      sig = JSON.stringify(spec);
    if (!indices.has(sig)) indices.set(sig, palette.push(spec) - 1);
    edits.push({ at, opId: source ?? ctx.id, phase: op.phase ?? 'custom', paletteIndex: indices.get(sig) });
  }
  return { ...rest, palette, edits };
}
