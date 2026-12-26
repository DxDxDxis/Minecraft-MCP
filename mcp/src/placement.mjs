import { placeBlueprint } from './blueprints.mjs';
import { scanRegion, scanTerrain, detectFoundation, checkPaths } from './spatial.mjs';
import { call } from './bridge.mjs';
import { inside, canonical } from './geometry.mjs';

export const key = (p) => p.join(',');
export const point = ([x, y, z]) => ({ x, y, z });
const full = (id) => (id.includes(':') ? id : `minecraft:${id}`);
export const air = (c) => !!c && (c.air || /^minecraft:(air|cave_air|void_air)$/.test(c.block));
export const matches = (target, c) =>
  !!c && target.block === c.block && Object.entries(target.state ?? {}).every(([k, v]) => c.state?.[k] === v);
export const state = (c) => c && { block: c.block, state: c.state ?? {} };
const err = (error, more = {}) => ({ ok: false, error, ...more });
const dirs = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const sum = (a, b) => a.map((v, i) => v + b[i]);
const below = ([x, y, z]) => [x, y - 1, z];
const sizeOf = (lo, hi) => hi.reduce((n, v, i) => n * (v - lo[i] + 1), 1);
export function* range(r) {
  const a = r.from.map((v, i) => Math.min(v, r.to[i])),
    b = r.from.map((v, i) => Math.max(v, r.to[i]));
  if (sizeOf(a, b) > 2_000_000)
    throw Object.assign(new Error('Split oversized protected volumes into independent regions.'), {
      code: 'region_required',
    });
  for (let x = a[0]; x <= b[0]; x++)
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) yield [x, y, z];
}
function bounds() {
  return { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
}
function include(b, p) {
  for (let i = 0; i < 3; i++) {
    b.lo[i] = Math.min(b.lo[i], p[i]);
    b.hi[i] = Math.max(b.hi[i], p[i]);
  }
}
const bucket = (p) => p.map((v) => Math.floor(v / 16)).join(',');
const worldInfo = (s, d) => s.capabilities.dimensions?.find((v) => v.id === d) ?? { minY: -64, maxY: 319 };
const risk = (b) =>
  /(redstone|repeater|comparator|piston|observer|tripwire|rail|lever|torch|water|lava|sand|gravel|concrete_powder|_fence|_wall|_pane|_door|_bed|ladder|lantern|_sign|chest)/.test(
    b,
  );
const circuitry = (b) => /(redstone|repeater|comparator|piston|observer|tripwire)/.test(b);
function touches(player, at) {
  const [x, y, z] = player.position,
    b = player.bounds ?? [x, y, z, x + 1, y + 2, z + 1];
  return !player.spectator && at.every((v, i) => v < b[i + 3] && v + 1 > b[i]);
}
export function summaryBounds(b) {
  const box = b.edits.reduce((acc, e) => {
    include(acc, e.at);
    return acc;
  }, bounds());
  return { from: box.lo, to: box.hi };
}
// A single fresh acquisition feeds block comparison, support tests and the collision walker.
// Sparse corridors retain only occupied sections, including negative chunk coordinates.
async function readCoverage(s, b, d, extra = []) {
  const all = bounds(),
    tiles = new Map(),
    { minY, maxY } = worldInfo(s, d);
  const plus = (p) => {
    if (p[1] < minY || p[1] > maxY) return;
    include(all, p);
    const k = bucket(p);
    if (!tiles.has(k)) tiles.set(k, bounds());
    include(tiles.get(k), p);
  };
  const walk = !!(b.approach || b.entry) && !!(b.targets.length || (b.approach && b.entry));
  for (const e of b.edits) {
    plus(e.at);
    if (walk) {
      plus(below(e.at));
      plus(sum(e.at, [0, 2, 0]));
    }
    if (
      b.edits.length <= 512 ||
      risk(b.palette[e.paletteIndex].block) ||
      e.replaceExpected ||
      air(b.palette[e.paletteIndex])
    )
      for (const v of dirs) plus(sum(e.at, v));
  }
  for (const p of b.supports) plus(below(p));
  for (const a of b.attachments ?? []) plus(a.support);
  for (const r of [...b.keepClear, ...b.preserve]) for (const p of range(r)) plus(p);
  for (const p of [b.entry, b.approach, ...b.targets.map((t) => t.at)].filter(Boolean)) {
    plus(below(p));
    plus(p);
    plus(sum(p, [0, 2, 0]));
  }
  for (const p of extra) plus(p);
  if (!Number.isFinite(all.lo[0])) return err('outside_world');
  const volume = sizeOf(all.lo, all.hi),
    sparse = volume > 524288 || volume > Math.max(8192, b.edits.length * 12);
  const scan = ({ lo, hi }) => scanRegion(s, call, { dimension: d, from: point(lo), to: point(hi) });
  if (!sparse) {
    const snap = await scan(all);
    return { ...snap, strategy: 'compact', sections: tiles.size };
  }
  const parts = new Map(),
    missing = new Map(),
    ticks = [];
  let known = 0,
    count = 0,
    requests = 0;
  const work = [...tiles],
    workers = s.capabilities.performance?.p95Mspt > 45 ? 1 : 4;
  let index = 0,
    failure;
  await Promise.all(
    Array.from({ length: Math.min(workers, work.length) }, async () => {
      while (index < work.length && !failure) {
        const [id, box] = work[index++],
          v = await scan(box);
        if (!v.ok) {
          failure = v;
          return;
        }
        parts.set(id, v);
        known += v.known;
        count += v.count;
        requests += v.requests;
        for (const c of v.missingChunks) missing.set(key(c), c);
        if (v.sampledTicks) ticks.push(...v.sampledTicks);
      }
    }),
  );
  return (
    failure ?? {
      ok: true,
      ...all,
      get: (...p) => parts.get(bucket(p))?.get(...p),
      known,
      count,
      requests,
      sections: parts.size,
      strategy: 'sparse_sections',
      missingChunks: [...missing.values()],
      sampledTicks: ticks.length
        ? [ticks.reduce((a, b) => Math.min(a, b)), ticks.reduce((a, b) => Math.max(a, b))]
        : null,
    }
  );
}
export function bind(raw, placement, origin, rotation = 0, anchorPlayer) {
  const b = placeBlueprint(raw, { origin, rotation, mirror: placement.mirror });
  b.protect = [...b.localProtect, ...(raw.constraints?.protect ?? []), ...(placement.protect ?? [])];
  b.preserve.push(...(placement.preserve ?? []));
  b.replaceAtWrites = [
    ...new Set((placement.replaceAtWrites ?? raw.constraints?.replaceAtWrites ?? []).map(full)),
  ];
  b.anchorPlayer = anchorPlayer;
  return b;
}
// Before a patch, `base` contains both the prior plan and the exact, verified post-write states.
export async function assessFree(s, b, d, { players = [], base, verify = false, frozen, extra = [] } = {}) {
  const snapshot = await readCoverage(s, b, d, extra);
  if (!snapshot.ok) return snapshot;
  const { known, count, missingChunks, sampledTicks, requests, strategy, sections } = snapshot;
  const coverage = {
    known,
    total: count,
    unknown: count - known,
    missingChunks,
    sampledTicks,
    requests,
    strategy,
    sections,
  };
  const conflicts = [],
    changes = [],
    expectedPalette = [],
    states = new Map(),
    observed = new Map(),
    preserved = new Map(),
    edits = [],
    actuals = new Map();
  const index = (c) => {
    const k = canonical(c);
    if (!states.has(k)) states.set(k, expectedPalette.push(c) - 1);
    return states.get(k);
  };
  const protectedAt = (p) => b.protect.some((r) => inside(p, r)) || b.preserve.some((r) => inside(p, r));
  const planned = new Map(b.edits.map((e) => [key(e.at), b.palette[e.paletteIndex]]));
  const flag = (at, reason, more = {}) => conflicts.push({ at, reason, ...more });
  const prior = base?.targets;
  let matched = 0,
    correct = 0,
    grass = 0,
    clearance = 0,
    supported = 0,
    unknown = 0;
  for (const e of b.edits) {
    const { at, opId } = e,
      k = key(at),
      c = snapshot.get(...at),
      target = b.palette[e.paletteIndex],
      before = state(c),
      a = prior?.get(k);
    if (!c) {
      unknown++;
      flag(at, 'unknown', { opId });
      continue;
    }
    actuals.set(k, c);
    observed.set(k, before);
    const edit = { ...e, expectedIndex: index(before) };
    if (matches(target, c)) {
      matched++;
      correct++;
      edits.push(edit);
      continue;
    }
    let reason;
    if (verify) reason = 'readback_mismatch';
    else if (frozen?.observed.has(k) && canonical(before) !== canonical(frozen.observed.get(k)))
      reason = 'preview_changed';
    else if (protectedAt(at)) reason = 'protected_area';
    else if (c.blockEntity) reason = 'protected_block_entity';
    else if (c.fluid) reason = 'fluid';
    else if (players.some((p) => p.dimension === d && touches(p, at))) reason = 'player_occupied';
    else if (a) {
      if (canonical(a) === canonical(target)) reason = 'changed_after_build';
      else if (!matches(a, c) || canonical(base.observed.get(k)) !== canonical(before)) reason = 'external_change';
      else edit.replaceExpected = true;
    } else if (!air(c)) {
      if (e.clear === true) edit.replaceExpected = true;
      else if (
        !c.replaceable ||
        !b.replaceAtWrites.includes(c.block) ||
        /:(tall_grass|large_fern|sunflower|rose_bush|peony|lilac|pitcher_plant)$/.test(c.block)
      )
        reason = 'occupied';
      else if (c.block === 'minecraft:short_grass' || c.block === 'minecraft:grass') grass++;
    }
    if (edit.replaceExpected && !s.capabilities.buildFeatures?.perEditExpected)
      reason = 'per_edit_expected_unsupported';
    if (!verify && !reason)
      for (const delta of dirs) {
        const p = sum(at, delta),
          neighbor = snapshot.get(...p);
        if (!neighbor || planned.has(key(p))) continue;
        if (circuitry(neighbor.block) || (protectedAt(p) && risk(neighbor.block))) {
          reason = 'neighbor_review_required';
          break;
        }
      }
    const detail = { at, before, after: target, phase: e.phase, opId };
    if (reason) flag(at, reason, { ...detail });
    changes.push(detail);
    edits.push(edit);
  }
  for (const p of b.supports) {
    const at = below(p),
      c = snapshot.get(...at),
      plan = planned.get(key(at));
    if (!verify && plan && !air(plan)) {
      supported++;
      continue;
    }
    if (!c?.sturdy || c.fluid) flag(at, c ? 'support_missing' : 'unknown');
    else supported++;
  }
  for (const a of b.attachments ?? []) {
    const c = snapshot.get(...a.support),
      plan = planned.get(key(a.support));
    if (!verify && plan && !air(plan)) continue;
    if (!c || air(c) || c.fluid || !c.collision?.length)
      flag(a.support, c ? 'attachment_unsupported' : 'unknown', { atBlock: a.at });
  }
  for (const r of b.keepClear)
    for (const p of range(r)) {
      clearance++;
      const c = (!verify && planned.get(key(p))) || snapshot.get(...p);
      if (!air(c)) flag(p, c ? 'clearance_blocked' : 'unknown', { actual: state(c), target: r.reason });
    }
  for (const r of b.preserve)
    for (const p of range(r)) {
      const c = state(snapshot.get(...p)),
        k = key(p);
      if (!c) flag(p, 'unknown');
      else if (frozen?.preserved.has(k) && canonical(c) !== canonical(frozen.preserved.get(k)))
        flag(p, 'preserve_changed');
      preserved.set(k, c);
    }
  for (const p of [b.approach, b.entry, ...b.targets.map((t) => t.at)].filter(Boolean))
    for (const q of [p, sum(p, [0, 1, 0])]) {
      const c = snapshot.get(...q);
      if (!c) flag(q, 'unknown');
      else if (!verify && !planned.has(key(q)) && (c.fluid || (c.collision?.length && !c.openCollision)))
        flag(q, 'access_blocked');
    }
  if (known !== count && !conflicts.some((c) => c.reason === 'unknown')) flag(null, 'unknown', { missingChunks });
  let routes;
  if (verify) {
    const targets = [...b.targets];
    if (b.entry && b.approach) targets.unshift({ name: 'entry', at: b.entry, kind: 'entry' });
    routes = checkPaths(snapshot, b.approach ?? b.entry, targets);
    for (const issue of routes.issues) conflicts.push({ ...issue, check: 'paths' });
  }
  return {
    ok: true,
    edits,
    changes,
    expectedPalette,
    observed,
    preserved,
    conflicts,
    coverage,
    matched,
    correct,
    grass,
    clearance,
    supported,
    unknown,
    routes,
    snapshot,
    actuals,
  };
}
function rankCandidates(raw, p, anchor, player, terrain, dimension, s) {
  const ranked = [],
    rejected = {},
    adjust = raw.constraints?.adjustable ?? {},
    allow = p.allowSupports ?? adjust.allowSupports,
    limit = allow ? (p.maxRise ?? adjust.maxRise ?? 2) : 0;
  const rotations = p.rotation != null ? [p.rotation] : (p.allowRotations ?? adjust.allowRotations ?? [0]);
  const reject = (reason) => (rejected[reason] = (rejected[reason] ?? 0) + 1);
  const { maxY } = worldInfo(s, dimension);
  for (const rotation of new Set(rotations)) {
    const b = bind(raw, p, { x: 0, y: 0, z: 0 }, rotation),
      [w, h, d] = b.size;
    const support = b.supports,
      access = b.approach ?? b.entry ?? [Math.floor(w / 2), 0, Math.floor(d / 2)];
    const footprint = new Map();
    for (const { at } of b.edits) {
      const k = `${at[0]},${at[2]}`;
      if (!footprint.has(k) || at[1] < footprint.get(k)[1]) footprint.set(k, at);
    }
    const baseMask = support.length ? support : [...footprint.values()];
    for (let x = terrain.lo[0]; x + w - 1 <= terrain.hi[0]; x++)
      for (let z = terrain.lo[2]; z + d - 1 <= terrain.hi[2]; z++) {
        if (player && anchor.x >= x && anchor.x < x + w && anchor.z >= z && anchor.z < z + d) {
          reject('player_overlap');
          continue;
        }
        const dx = x + access[0] - anchor.x,
          dz = z + access[2] - anchor.z,
          dist = Math.hypot(dx, dz);
        let y = -Infinity,
          low = Infinity,
          reason,
          grass = 0;
        for (const [u, v, t] of baseMask) {
          const c = terrain.get(x + u, 0, z + t);
          if (!c || c.unknown || !Number.isInteger(c.surfaceY)) {
            reason = 'unknown';
            break;
          }
          if (c.fluidY != null || c.canopyY != null || c.obstructionY != null || c.topBlockEntity) {
            reason = 'obstacle';
            break;
          }
          if (c.vegetationY != null) {
            if (
              c.topBlock &&
              (!b.replaceAtWrites.includes(c.topBlock) || c.topReplaceable === false || c.topFluid)
            ) {
              reason = 'vegetation';
              break;
            }
            grass++;
          }
          const base = c.surfaceY + 1 - (support.length ? v : 0);
          y = Math.max(y, base);
          low = Math.min(low, base);
          if (support.length && y - low > limit) {
            reason = 'slope';
            break;
          }
        }
        if (reason || !Number.isFinite(y) || y + h - 1 > maxY) {
          reject(reason ?? 'height');
          continue;
        }
        if (b.approach) {
          const c = terrain.get(x + access[0], 0, z + access[2]);
          if (!c || c.surfaceY !== y + access[1] - 1 || c.fluidY != null || c.obstructionY != null) {
            reject('approach');
            continue;
          }
        }
        const yaw = ((player?.yaw ?? 0) * Math.PI) / 180,
          view = player && dist ? (-Math.sin(yaw) * dx + Math.cos(yaw) * dz) / dist : 0;
        const score = dist + grass * 0.015 + (y - low) * 3 - view * 2;
        ranked.push({ origin: { x, y, z }, rotation, score, grass });
      }
  }
  ranked.sort((a, b) => a.score - b.score);
  return { ranked, rejected };
}
function extendSupports(b, p, terrain) {
  const palette = new Map(b.palette.map((m, i) => [m.block, i])),
    cells = new Map(b.edits.map((e) => [key(e.at), e])),
    extra = [];
  for (const [x, y, z] of b.supports) {
    const surface = terrain.get(x, 0, z).surfaceY;
    const spec = p.supportMaterial ?? b.constraints?.adjustable?.supportMaterial;
    let paletteIndex = cells.get(key([x, y, z]))?.paletteIndex;
    if (spec) {
      const block = full(spec);
      if (!palette.has(block)) palette.set(block, b.palette.push({ block }) - 1);
      paletteIndex = palette.get(block);
    }
    for (let h = surface + 1; h < y; h++)
      if (!cells.has(key([x, h, z])))
        extra.push({ at: [x, h, z], paletteIndex, phase: 'foundation', opId: 'support' });
  }
  b.edits.unshift(...extra);
  b.supports.push(...extra.map((e) => e.at));
  return extra.length;
}
export async function resolveSite(s, raw, args, base, frozen) {
  const p =
    args.placement ??
    frozen?.placement ??
    (base
      ? { kind: 'fixed', origin: point(base.b.origin), rotation: base.b.rotation, mirror: base.b.mirror }
      : { kind: 'near_player' });
  if (base && args.placement && args.placement.kind !== 'fixed') return err('fixed_patch_required');
  if (p.kind !== 'fixed' && p.origin) return err('fixed_placement_required');
  if (p.kind !== 'foundation' && (raw.requireFoundation || p.hit || p.materials?.length))
    return err('foundation_required');
  if (p.rotation != null && p.allowRotations && !p.allowRotations.includes(p.rotation))
    return err('rotation_not_allowed');
  if (
    raw.constraints?.adjustable?.allowRotations &&
    (p.allowRotations ?? (p.rotation != null ? [p.rotation] : raw.constraints.adjustable.allowRotations)).some(
      (v) => !raw.constraints.adjustable.allowRotations.includes(v),
    )
  )
    return err('rotation_not_allowed');
  const info = await call(s, '/v1/state', {});
  if (!info.ok) return info;
  const players = info.players ?? [],
    matching = players.filter(
      (v) =>
        (!args.player || v.name === args.player || v.uuid === args.player) &&
        (!args.dimension || args.dimension === v.dimension),
    );
  const needsPlayer = !frozen && (p.kind === 'near_player' || (p.kind === 'foundation' && !p.anchor && !p.hit));
  if (needsPlayer && matching.length !== 1)
    return err('anchor_required', { players: matching.map((v) => v.name) });
  const player = needsPlayer ? matching[0] : undefined,
    d = args.dimension ?? frozen?.dimension ?? base?.dimension ?? player?.dimension ?? 'minecraft:overworld';
  const anchor = player ? point(player.position) : (p.anchor ?? p.hit);
  if (
    frozen?.b.anchorPlayer &&
    !players.some(
      (v) => (v.name === frozen.b.anchorPlayer || v.uuid === frozen.b.anchorPlayer) && v.dimension === d,
    )
  )
    return err('anchor_player_changed');
  const assess = async (b, site) => {
    if (base) {
      b.protect = [...(base.protect ?? []), ...(b.protect ?? [])].filter(
        (v, i, a) => a.findIndex((x) => JSON.stringify(x) === JSON.stringify(v)) === i,
      );
      b.preserve = [...(base.preserve ?? []), ...(b.preserve ?? [])].filter(
        (v, i, a) => a.findIndex((x) => JSON.stringify(x) === JSON.stringify(v)) === i,
      );
    }
    const a = await assessFree(s, b, d, {
      players,
      base,
      frozen: frozen?.a,
      extra: base ? [...base.targets.keys()].map((k) => k.split(',').map(Number)) : [],
    });
    return a.ok ? { ok: true, b, a, site, placement: p, dimension: d } : a;
  };
  if (frozen) return assess(frozen.b, frozen.site);
  if (p.kind === 'fixed') {
    if (!p.origin) return err('origin_required');
    return assess(
      bind(
        raw,
        p,
        p.origin,
        p.rotation ?? p.allowRotations?.[0] ?? raw.constraints?.adjustable?.allowRotations?.[0] ?? 0,
      ),
      { kind: p.kind },
    );
  }
  if (!anchor) return err('anchor_required');
  if (p.kind === 'foundation') {
    const evidence = await detectFoundation(s, call, {
      ...p,
      anchor,
      dimension: d,
      width: raw.size[0],
      depth: raw.size[2],
    });
    if (!evidence.ok) return evidence;
    const candidate = evidence.candidates[0];
    if (p.allowRotations && !p.allowRotations.includes(candidate.rotation)) return err('rotation_not_allowed');
    return assess(bind(raw, p, candidate.origin, candidate.rotation, player?.uuid ?? player?.name), {
      kind: p.kind,
      evidence: evidence.evidence,
      anchor,
      candidate,
    });
  }
  const { minY, maxY, minX = -30000000, maxX = 30000000, minZ = -30000000, maxZ = 30000000 } = worldInfo(s, d);
  const max = p.radius ?? Math.min(120, Math.max(24, Math.max(...raw.size) + 6)),
    seen = new Set(),
    rejected = {};
  let best;
  for (
    let radius = Math.min(max, Math.max(6, Math.max(raw.size[0], raw.size[2]) + 2));
    ;
    radius = Math.min(max, radius * 2)
  ) {
    const terrain = await scanTerrain(s, call, {
      dimension: d,
      step: 1,
      from: {
        x: Math.max(Math.ceil(minX), anchor.x - radius),
        y: minY,
        z: Math.max(Math.ceil(minZ), anchor.z - radius),
      },
      to: {
        x: Math.min(Math.floor(maxX) - 1, anchor.x + radius),
        y: maxY,
        z: Math.min(Math.floor(maxZ) - 1, anchor.z + radius),
      },
    });
    if (!terrain.ok) return terrain;
    const list = rankCandidates(raw, p, anchor, player, terrain, d, s);
    for (const [k, n] of Object.entries(list.rejected)) rejected[k] = (rejected[k] ?? 0) + n;
    for (const candidate of list.ranked) {
      const id = canonical([candidate.origin, candidate.rotation]);
      if (seen.has(id)) continue;
      seen.add(id);
      const b = bind(raw, p, candidate.origin, candidate.rotation, player?.uuid ?? player?.name),
        fillBlocks = extendSupports(b, p, terrain);
      const item = await assess(b, {
        kind: p.kind,
        anchor,
        radius,
        fillBlocks,
        rejected,
        attempts: seen.size,
        yaw: player?.yaw,
      });
      if (!item.ok) return item;
      if (!item.a.conflicts.length) return item;
      best ??= item;
      const why = item.a.conflicts[0].reason;
      rejected[why] = (rejected[why] ?? 0) + 1;
    }
    if (radius >= max) break;
  }
  return best ?? err('no_safe_site', { rejected, anchor });
}
