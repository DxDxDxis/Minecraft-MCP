import { transformState } from './transforms.mjs';
export { transformState } from './transforms.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { compileProgram, programSchema, constraintSchema, checksSchema, briefSchema } from './geometry.mjs';
import { buildResidence, expandComponent } from './residence.mjs';

// A homogeneous array keeps `items` a single schema for MCP clients such as Codex.
const coords = z.array(z.int()).length(3);
const size = z.array(z.int().min(1).max(4096)).length(3);
const id = z.string().min(1).max(120);
const state = z.record(z.string().regex(/^[a-z0-9_]+$/), z.string().min(1).max(128));
const material = z.strictObject({
  block: z
    .string()
    .max(256)
    .regex(/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/),
  state: state.optional(),
});
const region = z.strictObject({ from: coords, to: coords, reason: z.string().optional() });
const target = z.strictObject({ at: coords, name: id, kind: z.string().optional() });
const room = region.extend({ name: id, at: coords, floor: z.int().positive() });
const edit = z.strictObject({
  at: coords,
  paletteIndex: z.int().nonnegative(),
  phase: id.optional(),
  group: id.optional(),
});
const design = z.strictObject({
  style: z.enum(['cabin', 'japanese', 'villa']).optional(),
  floors: z.int().min(1).max(8).optional(),
  width: z.int().positive().max(96).optional(),
  depth: z.int().positive().max(96).optional(),
  storyHeight: z.int().min(4).max(8).optional(),
  roof: z.enum(['gable', 'flat']).optional(),
  studyFloor: z.int().min(1).max(8).optional(),
  materials: z
    .strictObject(
      Object.fromEntries(
        ['wall', 'floor', 'frame', 'stair', 'roof', 'glass', 'door', 'rail', 'base'].map((k) => [
          k,
          material.shape.block.optional(),
        ]),
      ),
    )
    .optional(),
});
const reference = z.strictObject({
  sources: z.array(id).max(128).optional(),
  observed: z.array(z.string()).optional(),
  inferred: z.array(z.string()).optional(),
  design: design.optional(),
});
export const component = z.strictObject({
  type: z.enum([
    'line',
    'plane',
    'wall',
    'column',
    'floor',
    'foundation',
    'box',
    'opening',
    'window',
    'door',
    'stairs',
    'platform',
    'rail',
    'gable',
    'flat',
    'skylight',
    'balcony',
    'planter',
    'pool',
  ]),
  from: coords,
  to: coords.optional(),
  block: material.shape.block.optional(),
  state: state.optional(),
  phase: id.optional(),
  facing: z.enum(['north', 'east', 'south', 'west']).optional(),
  rise: z.int().positive().max(256).optional(),
  width: z.int().min(1).max(32).optional(),
  turn: z.enum(['left', 'right']).optional(),
  turnAfter: z.int().positive().optional(),
  headroom: z.int().min(2).max(8).optional(),
});
const metadata = {
  entry: coords.optional(),
  approach: coords.optional(),
  targets: z.array(target).max(1024).optional(),
  rooms: z.array(room).max(256).optional(),
  supports: z.array(coords).max(100000).optional(),
  keepClear: z.array(region).max(100000).optional(),
};
const raw = z.strictObject({
  checks: checksSchema.optional(),
  constraints: constraintSchema.optional(),
  preserve: z.array(region).optional(),
  localProtect: z.array(region).optional(),
  brief: briefSchema.optional(),
  requireFoundation: z.boolean().optional(),
  schemaVersion: z.literal(1).optional(),
  blueprintId: id.optional(),
  revision: z.int().positive().optional(),
  size,
  palette: z.array(material).min(1).max(100000),
  edits: z.array(edit).min(1).max(100000),
  ...metadata,
  design: design.optional(),
  reference: reference.optional(),
  prompt: z.string().optional(),
});
export const blueprintSchema = {
  program: programSchema.optional(),
  constraints: constraintSchema.optional(),
  checks: checksSchema.optional(),
  brief: briefSchema.optional(),
  requireFoundation: z
    .boolean()
    .optional()
    .describe(
      'Bind this design to an existing foundation. A later missing or ambiguous match must remain read-only.',
    ),
  blueprintId: id.optional().describe('Reuse this ID to publish a new immutable revision.'),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(10000)
    .optional()
    .describe('Text brief, e.g. 在我旁边建一栋温馨的两层木屋。'),
  design: design
    .optional()
    .describe('Host-resolved choices. Style, floors, width, depth, storyHeight, roof, studyFloor and materials.'),
  reference: reference
    .optional()
    .describe(
      'Host-extracted observations, source labels and design dimensions. Separate observed and inferred details.',
    ),
  blueprint: raw
    .optional()
    .describe('Import a local-coordinate schemaVersion 1 blueprint. Unlisted positions stay untouched.'),
  components: z.array(component).min(1).max(10000).optional(),
  size: size.optional(),
  ...metadata,
};
const documents = new Map();
let retainedEdits = 0;
const directions = ['north', 'east', 'south', 'west'];
const directionVector = [
  [0, 0, -1],
  [1, 0, 0],
  [0, 0, 1],
  [-1, 0, 0],
];
const key = (p) => p.join(',');
const air = (s) => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(s.block);
const tag = (block) => (block.includes(':') ? block : 'minecraft:' + block);
const fail = (error, message, details) => {
  throw Object.assign(new Error(message), { code: error, details });
};
const sortCorners = (p, q) => ({
  from: p.map((n, i) => Math.min(n, q[i])),
  to: p.map((n, i) => Math.max(n, q[i])),
});
const normalized = ({ block, state }) => ({
  block: tag(block),
  ...(state && Object.keys(state).length
    ? { state: Object.fromEntries(Object.entries(state).sort(([a], [b]) => a.localeCompare(b))) }
    : {}),
});

function newPlan(dimensions) {
  const blocks = new Map(),
    palette = [],
    lookup = new Map(),
    reserved = new Map(),
    cutouts = new Set();
  const plan = {
    schemaVersion: 1,
    size: dimensions,
    palette,
    edits: [],
    keepClear: [],
    targets: [],
    rooms: [],
    supports: [],
  };
  function check(at) {
    if (!at.every((v, i) => Number.isSafeInteger(v) && v >= 0 && v < dimensions[i]))
      fail('outside_blueprint', `Position ${key(at)} outside ${dimensions.join('×')}`, { at });
  }
  function reserve(from, to, reason) {
    check(from);
    check(to);
    const bounds = sortCorners(from, to);
    visit(bounds.from, bounds.to, (at) => {
      if (reserved.size >= 100000) fail('limit_exceeded', 'Too many reserved cells');
      reserved.set(key(at), reason);
    });
    plan.keepClear.push({ ...bounds, reason });
  }
  let visited = 0,
    writes = 0;
  function visit(from, to, fn) {
    check(from);
    check(to);
    const { from: a, to: b } = sortCorners(from, to);
    for (let y = a[1]; y <= b[1]; y++)
      for (let x = a[0]; x <= b[0]; x++)
        for (let z = a[2]; z <= b[2]; z++) {
          if (++visited > 500000) fail('limit_exceeded', 'Component expansion exceeds 500000 cell visits');
          fn([x, y, z]);
        }
  }
  function put(at, block, phase, state, group) {
    if (++writes > 500000) fail('limit_exceeded', 'Component expansion exceeds 500000 placement attempts');
    check(at);
    const p = normalized({ block, state }),
      k = key(at),
      canonical = JSON.stringify(p);
    if (!lookup.has(canonical)) {
      lookup.set(canonical, palette.length);
      palette.push(p);
    }
    const paletteIndex = lookup.get(canonical),
      earlier = blocks.get(k);
    if (earlier && earlier.paletteIndex !== paletteIndex)
      fail('overlapping_edits', `Conflicting components at ${k}`, { at, earlier, next: p });
    if (!earlier) blocks.set(k, { at, paletteIndex, phase, ...(group ? { group } : {}) });
    if (blocks.size > 100000) fail('limit_exceeded', 'A blueprint can contain at most 100000 edits');
  }
  function finish() {
    const phases = ['foundation', 'frame', 'floor', 'stairs', 'walls', 'windows', 'roof', 'interior', 'garden'];
    const rank = (e) => (phases.includes(e.phase) ? phases.indexOf(e.phase) : phases.length);
    plan.edits = [...blocks.values()].sort((a, b) => rank(a) - rank(b));
    if (!plan.edits.length)
      fail('empty_blueprint', 'No edits. Opening components reserve space and do not remove existing blocks.');
    return plan;
  }
  return {
    plan,
    put,
    visit,
    reserve,
    finish,
    has: (at) => blocks.has(key(at)),
    cutout: (at) => {
      check(at);
      cutouts.add(key(at));
    },
    reserved: (at) => reserved.has(key(at)) || cutouts.has(key(at)),
  };
}

function interpret({ prompt = '', design: override = {}, reference }) {
  const base = reference?.design ?? {},
    text = {};
  const floors = prompt.match(
    /(?<!第)([一二两三四五六七八九十]|\d+)\s*层(?!\s*(?:改|设|做|用|为|作为|添加|增加|加装))|\b(one|two|three|four|five|six|seven|eight|\d+)[ -](?:stor(?:ey|y|ies)|floors?)\b/iu,
  );
  if (floors) {
    const n = (floors[1] ?? floors[2]).toLowerCase();
    text.floors =
      {
        一: 1,
        二: 2,
        两: 2,
        三: 3,
        四: 4,
        五: 5,
        六: 6,
        七: 7,
        八: 8,
        九: 9,
        十: 10,
        one: 1,
        two: 2,
        three: 3,
        four: 4,
        five: 5,
        six: 6,
        seven: 7,
        eight: 8,
      }[n] ?? Number(n);
  }
  if (/日式|和风|japanese/i.test(prompt)) text.style = 'japanese';
  else if (/别墅|villa/i.test(prompt)) text.style = 'villa';
  else if (/木屋|cabin|cottage/i.test(prompt)) text.style = 'cabin';
  if (/书房|study|library/i.test(prompt)) {
    const named = prompt.match(
      /(?:第)?([一二两三四五六七八1-8])(?:楼|层)(?:改|设|做|用|为|作为|添加|增加|加装).{0,8}书房/,
    );
    text.studyFloor = named
      ? ({ 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8 }[named[1]] ?? Number(named[1]))
      : /一楼|首层|first floor/i.test(prompt)
        ? 1
        : 2;
  }
  if (/平顶|平屋顶|flat roof/i.test(prompt)) text.roof = 'flat';
  if (/双坡|人字|gable/i.test(prompt)) text.roof = 'gable';
  const dimensions = prompt.match(/(\d+)\s*[×xX*]\s*(\d+)/);
  if (dimensions) {
    text.width = Number(dimensions[1]);
    text.depth = Number(dimensions[2]);
  }
  const style = override.style ?? text.style ?? base.style ?? 'cabin',
    villa = style === 'villa';
  const choice = design.parse({
    style,
    floors: villa ? 3 : 2,
    width: villa ? 25 : 15,
    depth: villa ? 21 : 15,
    storyHeight: 4,
    roof: villa ? 'flat' : 'gable',
    ...base,
    ...text,
    ...override,
    materials: { ...base.materials, ...override.materials },
  });
  if (
    choice.floors === 1 &&
    !override.studyFloor &&
    !base.studyFloor &&
    !/二楼|二层|第二|second floor/i.test(prompt) &&
    text.studyFloor
  )
    choice.studyFloor = 1;
  if (choice.studyFloor > choice.floors)
    fail('missing_floor', `Study requires floor ${choice.studyFloor}, design has ${choice.floors}`);
  return choice;
}

function generate(args) {
  if (args.program) {
    if (
      args.components ||
      args.blueprint ||
      args.prompt ||
      args.design ||
      args.size ||
      Object.keys(metadata).some((k) => args[k])
    )
      fail('mixed_blueprint_input', 'Program, components and blueprint are separate inputs.');
    return compileProgram(args, component);
  }
  if (!args.blueprint && !args.components && (args.checks || args.constraints || args.brief))
    fail('design_required', 'Supply a program, components or a blueprint.');
  if (args.blueprint) {
    if (
      args.components ||
      args.design ||
      args.prompt ||
      args.reference ||
      args.size ||
      Object.keys(metadata).some((k) => args[k])
    )
      fail('mixed_blueprint_input', 'Import a complete blueprint alone, or supply design inputs.');
    const b = structuredClone(args.blueprint);
    b.palette = b.palette.map(normalized);
    for (const k of ['targets', 'rooms', 'supports', 'keepClear', 'preserve', 'localProtect']) b[k] ??= [];
    b.constraints ??= {};
    b.checks ??= {};
    b.edits = b.edits.map((e) => ({ phase: 'custom', ...e }));
    return b;
  }
  if (args.components) {
    for (const c of args.components)
      for (const at of [c.from, c.to].filter(Boolean)) {
        if (args.size && at.some((v, i) => v < 0 || v >= args.size[i]))
          fail('outside_blueprint', `Component extent ${at} is outside ${args.size}`);
      }
    if (!args.size) fail('size_required', 'Component designs require a bounding size [width,height,depth]');
    if (args.design) fail('mixed_blueprint_input', 'Components define their own geometry and materials.');
    const builder = newPlan(args.size);
    for (const r of args.keepClear ?? []) builder.reserve(r.from, r.to, r.reason ?? 'clearance');
    const carve = ['opening', 'door', 'window', 'stairs', 'skylight'];
    for (const c of args.components.filter((c) => carve.includes(c.type))) expandComponent(builder, c);
    for (const c of args.components.filter((c) => !carve.includes(c.type))) expandComponent(builder, c);
    for (const k of ['entry', 'approach', 'targets', 'rooms', 'supports']) if (args[k]) builder.plan[k] = args[k];
    return builder.finish();
  }
  if (args.size || Object.keys(metadata).some((k) => args[k]))
    fail('components_required', 'Use size and spatial metadata with components, or import a complete blueprint.');
  return buildResidence(newPlan, interpret(args));
}

// A floor-to-floor graph rejects impossible plans before contacting the game. The live verifier
// still has to use the actual voxel shapes, door swing and neighboring world state.
function designRoutes(b, occupied) {
  if (!b.entry || !b.targets.length) return { status: 'no_route_specified' };
  const free = (p) => {
    const m = occupied.get(key(p));
    return !m || air(m) || (m.block.endsWith('_door') && m.block !== 'minecraft:iron_door');
  };
  const surfaces = new Map();
  for (const {
    at: [x, y, z],
    paletteIndex,
  } of b.edits) {
    const cell = b.palette[paletteIndex];
    if (air(cell) || /(_door|_fence|_wall|water|lava|lantern|_bed)$/.test(cell.block)) continue;
    const p = [x, y + 1, z];
    if (free(p) && free([x, y + 2, z])) surfaces.set(key(p), cell);
  }
  const seen = new Set(),
    queue = [];
  if (surfaces.has(key(b.entry))) {
    queue.push(b.entry);
    seen.add(key(b.entry));
  }
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i],
      here = surfaces.get(key(at));
    for (const [n, delta] of directionVector.entries())
      for (const rise of [0, 1, -1]) {
        const next = [at[0] + delta[0], at[1] + rise, at[2] + delta[2]],
          k = key(next),
          there = surfaces.get(k);
        if (!there || seen.has(k)) continue;
        if (rise) {
          const step = rise > 0 ? there : here,
            lower = rise > 0 ? at : next;
          if (
            !step.block.endsWith('_stairs') ||
            step.state?.half === 'top' ||
            step.state?.facing !== directions[(n + (rise > 0 ? 0 : 2)) % 4]
          )
            continue;
          if (!free([lower[0], lower[1] + 2, lower[2]])) continue;
        }
        queue.push(next);
        seen.add(k);
      }
  }
  const unreachable = b.targets.filter((t) => !seen.has(key(t.at)));
  if (unreachable.length && b.design)
    fail('unreachable_design', 'No designed walking route to all declared targets', unreachable);
  return {
    status: unreachable.length ? 'incomplete' : 'connected',
    targetCount: b.targets.length,
    unreachable,
    model: 'local floor and straight stair graph',
  };
}

function validate(b) {
  if (b.stream)
    return {
      ok: true,
      streamed: true,
      estimatedEdits: b.stream.count,
      clearanceCells: 0,
      worldChecked: false,
      livePathsChecked: false,
    };
  const occupied = new Map(),
    issues = [];
  const check = (p) => {
    if (!p.every((v, i) => Number.isSafeInteger(v) && v >= 0 && v < b.size[i]))
      fail('outside_blueprint', `Position ${key(p)} outside ${b.size.join('×')}`, { at: p });
  };
  const issue = (code, at, detail) => {
    if (issues.length < 64) issues.push({ code, at, detail });
  };
  for (const e of b.edits) {
    check(e.at);
    if (!b.palette[e.paletteIndex]) fail('invalid_palette_index', `No material ${e.paletteIndex}`, { at: e.at });
    if (occupied.has(key(e.at))) fail('duplicate_position', `Duplicate edit at ${key(e.at)}`);
    occupied.set(key(e.at), b.palette[e.paletteIndex]);
  }
  let checks = 0;
  const needsAir = (p, reason) => {
    if (!b.compiler) check(p);
    const cell = occupied.get(key(p));
    if (cell && !air(cell)) issue('clearance_blocked', p, reason);
  };
  for (const r of b.keepClear) {
    if (!b.compiler) {
      check(r.from);
      check(r.to);
    }
    Object.assign(r, sortCorners(r.from, r.to));
    for (let y = r.from[1]; y <= r.to[1]; y++)
      for (let x = r.from[0]; x <= r.to[0]; x++)
        for (let z = r.from[2]; z <= r.to[2]; z++) {
          if (++checks > 250000) fail('limit_exceeded', 'Excessive clearance volume');
          needsAir([x, y, z], r.reason);
        }
  }
  for (const p of b.supports) {
    check(p);
    const cell = occupied.get(key(p));
    if (!cell || air(cell)) issue('missing_foundation', p, 'No foundation material at required support');
  }
  for (const room of b.rooms) {
    check(room.from);
    check(room.to);
    check(room.at);
    Object.assign(room, sortCorners(room.from, room.to));
    if (room.at.some((value, i) => value < room.from[i] || value > room.to[i]))
      issue('room_target_outside', room.at, room.name);
  }
  for (const { at, name } of [...b.targets, ...(b.entry ? [{ at: b.entry, name: 'entry' }] : [])]) {
    needsAir(at, name);
    needsAir([at[0], at[1] + 1, at[2]], name);
    const below = occupied.get(key([at[0], at[1] - 1, at[2]]));
    if (b.design && (!below || air(below))) issue('no_floor', at, name);
  }
  for (const e of b.edits) {
    const { block, state = {} } = b.palette[e.paletteIndex],
      isDoor = block.endsWith('_door'),
      isBed = block.endsWith('_bed');
    if (!isDoor && !isBed) continue;
    const [x, y, z] = e.at,
      dir = directionVector[directions.indexOf(state.facing ?? 'north')],
      feet = state.part === 'foot',
      lower = state.half === 'lower';
    const pair = isDoor ? [x, y + (lower ? 1 : -1), z] : dir?.map((q, i) => e.at[i] + (feet ? 1 : -1) * q);
    const other = pair && occupied.get(key(pair));
    if (
      !other ||
      other.block !== block ||
      other.state?.facing !== state.facing ||
      (isDoor
        ? !['upper', 'lower'].includes(state.half) ||
          other.state?.half !== (lower ? 'upper' : 'lower') ||
          state.hinge !== other.state?.hinge
        : !['head', 'foot'].includes(state.part) || other.state?.part !== (feet ? 'head' : 'foot'))
    )
      issue('unpaired_block', e.at, block);
  }
  if (issues.length) fail('blueprint_conflict', 'Local design checks failed', issues);
  return {
    ok: true,
    checkedEdits: b.edits.length,
    clearanceCells: checks,
    designRoutes: designRoutes(b, occupied),
    worldChecked: false,
    livePathsChecked: false,
  };
}

// Prefer a read-only ambiguity over moving a requested build to a different patch of land.
export function requiresExistingFoundation(prompt = '') {
  const normalized = prompt.replace(/\s+/gu, ' ').toLowerCase();
  const cn = normalized.replaceAll(' ', '');
  return (
    /(?:复用|沿用|利用|保留|指定|已有|既有|现有|之前|做好的|建好的|铺好的|打好的|搭好的|原来|原有|上次|刚才|这个|那个|这块|那块|这片|那片|我的|我做|我建|我铺|我打|我搭|找到|找出|定位|标记).{0,12}(?:地基|基座|地台|平台|底座)|(?:地基|基座|地台|平台|底座)(?:上|周围|旁边|里|内|不要动|别动|保持|不动)/u.test(
      cn,
    ) ||
    /\b(?:existing|previous|original|my|this|that|marked|specified|reuse|locate|find|keep|preserve)\b.{0,32}\b(?:foundation|base|platform|footprint)\b|\b(?:on|at|around) the (?:foundation|platform|base)\b/i.test(
      normalized,
    )
  );
}

export function createBlueprint(input = {}) {
  try {
    const args = z.strictObject(blueprintSchema).parse(input);
    const b = generate(args),
      blueprintId = args.blueprintId ?? b.blueprintId ?? randomUUID();
    const revision = (documents.get(blueprintId)?.at(-1)?.revision ?? 0) + 1;
    Object.assign(b, { schemaVersion: 1, blueprintId, revision });
    if (
      !args.program &&
      (args.constraints || args.checks || args.brief || args.blueprint?.constraints || args.blueprint?.checks)
    ) {
      const incomingConstraints = args.constraints ?? {},
        incomingChecks = args.checks ?? {};
      const existingConstraints = b.constraints ?? {},
        existingChecks = b.checks ?? {};
      const mergeRegions = (left, right) => {
        const seen = new Set(),
          out = [];
        for (const v of [...(left ?? []), ...(right ?? [])]) {
          const k = JSON.stringify(v);
          if (!seen.has(k)) {
            seen.add(k);
            out.push(v);
          }
        }
        return out;
      };
      const mergeTargets = (left, right) => {
        const out = [...(left ?? [])];
        for (const t of right ?? []) {
          const same = out.find((x) => x.name === t.name);
          if (same && JSON.stringify(same) !== JSON.stringify(t))
            fail('metadata_conflict', 'Conflicting target ' + t.name, { target: t });
          if (!same) out.push(t);
        }
        return out;
      };
      const c = { ...existingConstraints, ...incomingConstraints };
      for (const k of ['keepClear', 'preserve', 'protect', 'localProtect'])
        c[k] = mergeRegions(existingConstraints[k], incomingConstraints[k]);
      if (existingConstraints.adjustable || incomingConstraints.adjustable)
        c.adjustable = { ...(existingConstraints.adjustable ?? {}), ...(incomingConstraints.adjustable ?? {}) };
      const checks = { ...existingChecks, ...incomingChecks };
      checks.targets = mergeTargets(existingChecks.targets, incomingChecks.targets);
      if (c.supports?.select) {
        const occupied = new Set(b.edits.map((e) => key(e.at)));
        b.supports = b.edits
          .filter(
            ({ at: [x, y, z], paletteIndex }) =>
              (c.supports.y == null || c.supports.y === y) &&
              !air(b.palette[paletteIndex]) &&
              !occupied.has(key([x, y - 1, z])),
          )
          .map((e) => e.at);
      } else if (c.supports) b.supports = mergeRegions(b.supports, c.supports);
      b.keepClear = mergeRegions(b.keepClear, c.keepClear);
      b.preserve = mergeRegions(b.preserve, c.preserve);
      b.localProtect = mergeRegions(b.localProtect, c.localProtect);
      for (const k of ['targets', 'entry', 'approach'])
        if (checks[k]) b[k] = k === 'targets' ? mergeTargets(b.targets, checks.targets) : checks[k];
      Object.assign(b, { checks, constraints: c, brief: args.brief ?? b.brief });
    }
    if (args.prompt) b.prompt = args.prompt;
    if (
      args.requireFoundation ||
      b.requireFoundation ||
      requiresExistingFoundation(b.prompt) ||
      requiresExistingFoundation(typeof b.brief === 'string' ? b.brief : b.brief?.intent)
    )
      b.requireFoundation = true;
    if (args.reference) b.reference = args.reference;
    const checks = validate(b);
    const versions = documents.get(blueprintId) ?? [];
    if (retainedEdits + b.edits.length > 1500000 || (documents.size >= 1024 && !versions.length))
      fail(
        'blueprint_store_full',
        'In-memory design storage is full. Export needed designs before restarting MCP.',
      );
    versions.push(structuredClone(b));
    documents.set(blueprintId, versions);
    retainedEdits += b.edits.length;
    return {
      ok: true,
      blueprintId,
      revision,
      seed: b.seed,
      offset: b.offset,
      supportCount: b.supports.length,
      requireFoundation: !!b.requireFoundation,
      size: b.size,
      estimatedEdits: b.stream?.count ?? b.edits.length,
      streamed: !!b.stream,
      design: b.design,
      entry: b.entry,
      approach: b.approach,
      targets: b.targets,
      checks,
      ...(b.reference ? { reference: b.reference } : {}),
      front: 'south',
      originConvention: 'minimum corner, local floor y=0, place one above supporting ground',
    };
  } catch (e) {
    return { ok: false, error: e.code ?? 'invalid_blueprint', message: e.message, details: e.details ?? e.issues };
  }
}

export function getBlueprint(blueprintId, revision) {
  const versions = documents.get(blueprintId),
    b = revision == null ? versions?.at(-1) : versions?.find((b) => b.revision === revision);
  if (!b) fail('blueprint_not_found', `Unknown blueprint ${blueprintId} revision ${revision ?? 'latest'}`);
  return structuredClone(b);
}

export function placeBlueprint(blueprint, { origin, rotation = 0, mirror = 'none' } = {}) {
  if (
    !origin ||
    ![origin.x, origin.y, origin.z].every(Number.isSafeInteger) ||
    ![0, 90, 180, 270].includes(rotation) ||
    !['x', 'z', 'none'].includes(mirror)
  )
    fail('invalid_transform', 'Expected integer origin {x,y,z}, rotation 0/90/180/270 and mirror none/x/z');
  if (blueprint.stream)
    fail('streaming_build_required', 'Use minecraft_build with fixed placement for streamed designs');
  const b = structuredClone(blueprint),
    [w, h, d] = b.size;
  const pos = ([x, y, z]) => {
    if (mirror === 'x') x = w - 1 - x;
    if (mirror === 'z') z = d - 1 - z;
    const [a, c] =
      rotation === 90
        ? [d - 1 - z, x]
        : rotation === 180
          ? [w - 1 - x, d - 1 - z]
          : rotation === 270
            ? [z, w - 1 - x]
            : [x, z];
    return [a + origin.x, y + origin.y, c + origin.z];
  };
  b.palette = b.palette.map((m) => (m.state ? { ...m, state: transformState(m.state, rotation, mirror) } : m));
  b.edits = b.edits.map((e) => ({ ...e, at: pos(e.at) }));
  b.keepClear = (b.keepClear ?? []).map((r) => ({ ...r, ...sortCorners(pos(r.from), pos(r.to)) }));
  b.supports = (b.supports ?? []).map(pos);
  for (const k of ['preserve', 'localProtect'])
    b[k] = (b[k] ?? []).map((r) => ({ ...r, ...sortCorners(pos(r.from), pos(r.to)) }));
  b.anchors = Object.fromEntries(Object.entries(b.anchors ?? {}).map(([k, p]) => [k, pos(p)]));
  b.attachments = (b.attachments ?? []).map((a) => ({ ...a, at: pos(a.at), support: pos(a.support) }));
  b.rooms = (b.rooms ?? []).map((r) => ({ ...r, ...sortCorners(pos(r.from), pos(r.to)), at: pos(r.at) }));
  b.targets = (b.targets ?? []).map((t) => ({ ...t, at: pos(t.at) }));
  if (b.entry) b.entry = pos(b.entry);
  if (b.approach) b.approach = pos(b.approach);
  b.size = rotation % 180 ? [d, h, w] : [w, h, d];
  b.origin = [origin.x, origin.y, origin.z];
  b.rotation = rotation;
  b.mirror = mirror;
  b.front = transformState({ facing: 'south' }, rotation, mirror).facing;
  return b;
}

const symbol = (m) => {
  if (!m) return ' ';
  if (air(m)) return '.';
  for (const [pattern, s] of [
    [/_stairs$/, '>'],
    [/_door$/, 'D'],
    [/glass/, '='],
    [/_bed$/, 'B'],
    [/bookshelf/, 'S'],
    [/water/, '~'],
    [/barrel|chest/, 'C'],
    [/lantern|light|glowstone/, '*'],
    [/_log|_wood/, '+'],
    [/leaves|flower|azalea/, 'o'],
    [/fence|wall$/, '|'],
  ])
    if (pattern.test(m.block)) return s;
  return '#';
};
export function previewBlueprint(blueprint) {
  const b = structuredClone(blueprint),
    checks = validate(b),
    [w, h, d] = b.size;
  if (b.stream)
    return {
      ok: true,
      blueprintId: b.blueprintId,
      revision: b.revision,
      seed: b.seed,
      size: b.size,
      checks,
      estimatedEdits: b.stream.count,
      streamed: true,
      mapsOmitted: 'Use minecraft_build_report with section=design for pages.',
    };
  const materials = Object.create(null),
    phases = Object.create(null),
    position = new Map(),
    top = new Map();
  for (const e of b.edits) {
    const m = b.palette[e.paletteIndex];
    materials[m.block] = (materials[m.block] ?? 0) + 1;
    phases[e.phase] = (phases[e.phase] ?? 0) + 1;
    position.set(key(e.at), m);
    const [x, y, z] = e.at,
      k = `${x},${z}`;
    if (!air(m) && (!top.has(k) || top.get(k).y < y)) top.set(k, { y, m });
  }
  const levels = [
    ...new Set([
      ...b.rooms.map((r) => r.at[1]),
      ...b.targets.filter((t) => t.kind === 'garden').map((t) => t.at[1]),
      ...(b.entry ? [b.entry[1]] : []),
    ]),
  ].sort((a, b) => a - b);
  const sectionX =
    b.edits.find((e) => e.phase === 'stairs' && b.palette[e.paletteIndex].block.endsWith('_stairs') && e.at[1] > 0)
      ?.at[0] ?? Math.floor(w / 2);
  const roomDetails = b.rooms.map((r) => ({
    ...r,
    interiorSize: r.to.map((n, i) => n - r.from[i] + 1),
    uses: b.targets
      .filter((t) => t.kind === 'interaction' && t.at.every((v, i) => v >= r.from[i] && v <= r.to[i]))
      .map((t) => t.name),
  }));
  const gridsFit = w * d * (Math.max(1, levels.length) + 1) + h * d <= 200000;
  const grid = (cols, rows, lookup) =>
    Array.from({ length: rows }, (_, j) => Array.from({ length: cols }, (_, i) => symbol(lookup(i, j))).join(''));
  return {
    ok: true,
    blueprintId: b.blueprintId,
    revision: b.revision,
    requireFoundation: !!b.requireFoundation,
    size: b.size,
    estimatedEdits: b.edits.length,
    checks,
    materials,
    phases,
    design: b.design,
    reference: b.reference,
    entry: b.entry,
    approach: b.approach,
    targets: b.targets,
    rooms: roomDetails,
    keepClearRegions: b.keepClear.length,
    legend:
      'N ↑  + post  # solid  = glass  > stair  D door  B bed  S shelf  C storage  * light  ~ water  o plant  | rail  . clear  space untouched',
    ...(gridsFit
      ? {
          topView: grid(w, d, (x, z) => top.get(`${x},${z}`)?.m),
          floorPlans: (levels.length ? levels : [0]).map((y) => ({
            y,
            rows: grid(w, d, (x, z) => position.get(key([x, y, z]))),
          })),
          section: {
            axis: 'x',
            at: sectionX,
            rows: grid(d, h, (z, row) => position.get(key([sectionX, h - 1 - row, z]))),
          },
        }
      : { mapsOmitted: 'Projection exceeds 200000 cells. Use the blueprint edits for a smaller cross-section.' }),
  };
}
