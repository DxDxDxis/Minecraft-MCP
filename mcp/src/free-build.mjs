import { scanRegion, checkPaths } from './spatial.mjs';
import { saveManifest, readManifest } from './manifest.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod/v4';
import { blueprintSchema, createBlueprint, getBlueprint } from './blueprints.mjs';
import { canonical, angle, mirror, boxSchema, inside, materialize } from './geometry.mjs';
import { chooseServer, modern, call, submitLarge, withMetrics, newMetrics } from './bridge.mjs';
import { key, point, resolveSite, assessFree, summaryBounds, state, bind } from './placement.mjs';

const reports = new Map(),
  jobs = new Map(),
  receipts = new Map(),
  projects = new Map(),
  previews = new Map();
const id = z.string().min(1).max(128),
  pointSchema = z.strictObject({ x: z.int(), y: z.int(), z: z.int() });
const material = z.string().regex(/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/);
const placementSchema = z.strictObject({
  kind: z.enum(['fixed', 'near_player', 'near_anchor', 'foundation']),
  origin: pointSchema.optional(),
  anchor: pointSchema.optional(),
  hit: pointSchema.optional(),
  materials: z.array(material).min(1).optional(),
  rotation: angle.optional(),
  mirror: mirror.optional(),
  allowRotations: z.array(angle).min(1).max(4).optional(),
  radius: z.int().min(1).max(120).optional(),
  allowSupports: z.boolean().optional(),
  maxRise: z.int().min(0).max(64).optional(),
  supportMaterial: material.optional(),
  replaceAtWrites: z.array(material).optional(),
  protect: z.array(boxSchema).optional(),
  preserve: z.array(boxSchema).optional(),
});
const projectSchema = z.strictObject({
  projectId: id,
  regionId: id,
  baseRevision: z.int().nonnegative().optional(),
  dependsOn: z.array(id).optional(),
  finalize: z.boolean().optional(),
  bounds: boxSchema.optional(),
  interfaces: z
    .array(
      z.strictObject({
        name: id,
        at: pointSchema,
        facing: z.enum(['north', 'south', 'east', 'west']).optional(),
        headroom: z.int().positive().optional(),
      }),
    )
    .optional(),
});
const designKeys = [
  'program',
  'components',
  'size',
  'blueprint',
  'brief',
  'constraints',
  'checks',
  'entry',
  'approach',
  'targets',
  'rooms',
  'supports',
  'keepClear',
  'reference',
];
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] != null).map((k) => [k, obj[k]]));
const designFields = pick(blueprintSchema, designKeys);
export const freeSchema = {
  mode: z.enum(['design', 'preview', 'build', 'patch']).default('preview'),
  ...designFields,
  blueprintRef: z
    .strictObject({ blueprintId: id, revision: z.int().positive(), previewId: id.optional() })
    .optional(),
  instanceId: id.optional(),
  dimension: id.optional(),
  player: id.optional(),
  requestId: id.optional(),
  placement: placementSchema.optional(),
  project: projectSchema.optional(),
  response: z.enum(['summary', 'details']).optional(),
  waitMs: z.int().min(0).max(120000).optional(),
};
export const reportSchema = {
  reportId: id.optional(),
  taskId: id.optional(),
  instanceId: id.optional(),
  dimension: id.optional(),
  revision: z.int().positive().optional(),
  section: z
    .enum(['summary', 'design', 'site', 'changes', 'conflicts', 'paths', 'regions', 'timing', 'motion'])
    .default('summary'),
  cursor: z.int().nonnegative().optional(),
  limit: z.int().min(1).max(500).optional(),
};
const err = (error, more = {}) => ({ ok: false, error, ...more });
const terminal = new Set([
  'designed',
  'previewed',
  'completed',
  'failed',
  'needs_decision',
  'partially_completed',
  'outcome_unknown',
  'cancelled',
  'interrupted',
  'pending_verification',
]);
const paused = new Set(['paused', 'waiting_chunks']);
const now = () => performance.now();
const round = (n) => Math.round(n * 10) / 10;
const digest = (v) => createHash('sha256').update(canonical(v)).digest('hex');
const controlPaths = {
  pause_task: '/v1/tasks/pause',
  resume_task: '/v1/tasks/resume',
  cancel_task: '/v1/tasks/cancel',
};
const limitHistory = (duration) => Date.now() - duration;
function release() {
  for (const [id, p] of previews) if (p.created < limitHistory(300000)) previews.delete(id);
  for (const [id, j] of reports)
    if (terminal.has(j.status) && j.updated < limitHistory(30 * 60000)) {
      reports.delete(id);
      jobs.delete(j.taskId);
      if (j.requestId && receipts.get(j.requestId)?.job === j)
        receipts.set(j.requestId, { signature: j.signature, expired: true });
    }
}
function setStage(j, status) {
  j.status = status;
  j.updated = Date.now();
  j.times[status] ??= round(now() - j.start);
}
function failure(j, error, info = {}, status) {
  j.error = error;
  j.failure = info;
  setStage(j, status ?? (j.counts.changed ? 'partially_completed' : 'failed'));
}
function createJob(mode, requestId) {
  const j = {
    mode,
    requestId,
    taskId: 'project:' + randomUUID(),
    reportId: randomUUID(),
    start: now(),
    times: {},
    metrics: newMetrics(),
    children: [],
    conflicts: [],
    changes: [],
    paths: [],
    counts: { requested: 0, changed: 0, correct: 0, conflicts: 0, failed: 0, pending: 0 },
    checks: { blocks: 'pending', matched: 0, supports: 'pending', paths: 'pending', visual: 'not_requested' },
  };
  setStage(j, 'planning');
  jobs.set(j.taskId, j);
  reports.set(j.reportId, j);
  return j;
}
function summary(j, details = false) {
  const { b, s, counts, status, checks, error, project, site } = j;
  const game = j.children[0]?.result,
    last = j.children.at(-1)?.result;
  const output = {
    ok: !error,
    status,
    ...(error ? { error } : {}),
    requestId: j.requestId,
    taskId: j.taskId,
    reportId: j.reportId,
    previewId: j.previewId,
    instanceId: s?.instanceId,
    worldSession: s?.worldSession,
    dimension: j.dimension,
    blueprintId: j.blueprintId,
    revision: j.revision,
    seed: j.seed,
    ...(j.raw?.stream ? { streamed: true } : {}),
    ...(b
      ? {
          origin: point(b.origin),
          rotation: b.rotation,
          mirror: b.mirror,
          bounds: j.bounds,
          entry: b.entry,
          entryDoor: j.entryDoor,
        }
      : {}),
    ...(project
      ? {
          projectId: project.projectId,
          regionId: project.regionId,
          regionRevision: j.regionRevision,
          finalized: j.finalized,
        }
      : {}),
    ...(j.mode === 'design' || j.mode === 'preview' ? { writePerformed: false } : {}),
    size: b?.size ?? j.size,
    counts: { ...counts },
    checks: { ...checks },
    ...(j.supportCount != null ? { supportCount: j.supportCount, clearanceCells: j.clearanceCells } : {}),
    ...(j.estimatedChanges != null
      ? {
          estimatedChanges: j.estimatedChanges,
          replaceAtWritesCount: j.grass,
          addedSupports: site?.fillBlocks ?? 0,
        }
      : {}),
    ...(j.active
      ? { gameTaskId: j.active.taskId, stage: j.active.result?.stage, reason: j.active.result?.reason }
      : {}),
    ...(error
      ? {
          message: j.failure?.message?.slice(0, 300),
          examples: j.conflicts.slice(0, 2).map((c) => pick(c, ['at', 'reason', 'opId', 'target'])),
          ...pick(j.failure ?? {}, [
            'available',
            'players',
            'rejected',
            'missingChunks',
            'details',
            'retrySafe',
            'permission',
          ]),
        }
      : {}),
    timing: {
      elapsedMs: round((j.end ?? now()) - j.start),
      gameFirstWriteMs: game?.firstWriteMs,
      gameWriteFinishedMs: last?.writeFinishedMs,
      gameVerifiedMs: last?.verificationFinishedMs,
    },
    ...(j.children.length
      ? {
          undo: {
            scope: 'worldSession',
            available: j.children.some((c) => c.result?.undo?.available === true),
            history: j.history,
          },
        }
      : {}),
    scope: 'mcp_session',
    manifest: j.manifest,
  };
  if (output.details !== undefined && JSON.stringify(output.details).length > 340) {
    output.details = {
      truncated: true,
      first: Array.isArray(output.details) ? output.details[0]?.code : output.details?.path,
    };
  }
  for (const k of ['players', 'available', 'missingChunks'])
    if (output[k]?.length > 3) {
      output[k + 'Total'] = output[k].length;
      output[k] = output[k].slice(0, 3);
    }
  if (details) {
    output.strategy = j.strategy;
    output.site = site;
    output.metrics = j.metrics;
    output.coverage = j.coverage;
    output.conflicts = j.conflicts.slice(0, 50);
    output.totalConflicts = j.conflicts.length;
    output.paths = j.paths.slice(0, 50);
    output.totalPaths = j.paths.length;
  }
  return output;
}
function validSelection(j, s) {
  if (!s.online) return err(s.error);
  if (s.instanceId !== j.s.instanceId || s.worldSession !== j.s.worldSession) return err('session_changed');
  if (!s.capabilities.permissions?.observe) return err('permission_denied', { permission: 'observe' });
}
async function access(j, args) {
  if (
    (args.instanceId && j.s && args.instanceId !== j.s.instanceId) ||
    (args.dimension && j.dimension && args.dimension !== j.dimension) ||
    (args.revision != null && args.revision !== j.revision)
  )
    return err('report_mismatch');
  if (!j.s) return;
  const current = await call(j.s, '/v1/capabilities', {}, 'GET');
  if (!current.ok) return current;
  return validSelection(j, j.s);
}
function compile(args) {
  const sources = ['program', 'components', 'blueprint', 'blueprintRef'].filter((k) => args[k]);
  if (!sources.length)
    return err('design_required', {
      message:
        'Submit one program, components with size, blueprint, or immutable blueprintRef. A brief alone never selects a template.',
    });
  if (sources.length !== 1) return err('mixed_blueprint_input');
  if (args.blueprintRef) {
    const b = getBlueprint(args.blueprintRef.blueprintId, args.blueprintRef.revision);
    for (const key of designKeys)
      if (args[key] != null && canonical(args[key]) !== canonical(b[key]))
        return err('immutable_blueprint', { message: `${key} differs from the immutable revision` });
    return { ok: true, b };
  }
  const result = createBlueprint(pick(args, designKeys));
  return result.ok
    ? { ok: true, b: getBlueprint(result.blueprintId, result.revision), local: result.checks }
    : result;
}
const specKey = (args, placement, dimension, instanceId) =>
  digest({ placement, dimension, instanceId, player: args.player, project: args.project });
function freezePreview(j, args, a) {
  j.previewId = randomUUID();
  previews.set(j.previewId, {
    created: Date.now(),
    s: j.s,
    b: j.b,
    a: { observed: a.observed, preserved: a.preserved },
    dimension: j.dimension,
    placement: j.placement,
    site: j.site,
    player: args.player,
    project: args.project,
    identity: specKey(args, j.placement, j.dimension, j.s.instanceId),
  });
}
function previewFor(args, raw) {
  const id = args.blueprintRef?.previewId;
  if (!id) return;
  const p = previews.get(id);
  if (!p) return err('preview_expired');
  if (
    p.b.blueprintId !== raw.blueprintId ||
    p.b.revision !== raw.revision ||
    specKey(
      { ...args, player: args.player ?? p.player, project: args.project ?? p.project },
      args.placement ?? p.placement,
      args.dimension ?? p.dimension,
      args.instanceId ?? p.s.instanceId,
    ) !== p.identity
  )
    return err('preview_mismatch');
  return p;
}
// Changes are fetched only on demand. Server history is authoritative even if a
// different actor happened to place the target between our preflight and the write.
async function historyPage(j, section, cursor, limit) {
  const totalKey = section === 'changes' ? 'changed' : 'issueCount';
  const total = j.children.reduce((n, c) => n + (c.result?.[totalKey] ?? 0), 0);
  const fallback = j.children.reduce((n, c) => n + (c.result?.issues?.length ?? 0), 0);
  if (section === 'conflicts' && total > fallback && !j.s.capabilities.buildFeatures?.taskPages)
    return {
      ok: true,
      total,
      loaded: fallback,
      items: j.conflicts.slice(cursor, cursor + limit),
      nextCursor: cursor + limit < Math.min(total, fallback) ? cursor + limit : null,
      evidence: 'bridge_summary_truncated',
      truncated: Math.max(0, total - fallback),
    };
  if (cursor > total) return err('invalid_cursor');
  const items = [];
  let skip = cursor;
  for (const c of j.children) {
    const count = c.result?.[totalKey] ?? 0;
    if (skip >= count) {
      skip -= count;
      continue;
    }
    const max = Math.min(count - skip, limit - items.length);
    const p = await call(j.s, '/v1/tasks/detail', {
      taskId: c.taskId,
      dimension: j.dimension,
      section,
      cursor: skip,
      limit: max,
    });
    if (!p.ok) return p;
    if (
      !Array.isArray(p.items) ||
      p.items.length !== max ||
      p.total < count ||
      (p.taskId && p.taskId !== c.taskId) ||
      (p.worldSession && p.worldSession !== j.s.worldSession) ||
      (p.dimension && p.dimension !== j.dimension)
    )
      return err('invalid_history_page');
    for (const item of p.items)
      items.push({ ...item, taskId: c.taskId, opId: j.sourceAt?.get(key(item.at ?? [])) });
    skip = 0;
    if (items.length === limit) break;
  }
  return { ok: true, total, items };
}
async function recordOwnership(j, owned) {
  for (const c of j.children) {
    if (c.undo || !c.result.changed) continue;
    if (!j.s.capabilities.buildFeatures?.taskPages) {
      j.history = 'ownership_unavailable';
      continue;
    }
    let cursor = 0;
    const keys = new Set();
    do {
      const p = await call(j.s, '/v1/tasks/detail', {
        taskId: c.taskId,
        dimension: j.dimension,
        section: 'changes',
        cursor,
        limit: 500,
      });
      if (
        !p.ok ||
        !Array.isArray(p.items) ||
        p.total !== c.result.changed ||
        (p.taskId && p.taskId !== c.taskId) ||
        (p.nextCursor != null && p.nextCursor <= cursor)
      ) {
        j.history = 'ownership_unavailable';
        break;
      }
      for (const change of p.items) keys.add(key(change.at));
      cursor = p.nextCursor;
    } while (cursor != null);
    if (keys.size === c.result.changed) for (const k of keys) owned.set(k, c.taskId);
    else j.history = 'ownership_unavailable';
  }
}
function assemble(j, raw, a) {
  j.bounds = summaryBounds(j.b);
  j.entryDoor = j.b.edits.find((e) => {
    const m = j.b.palette[e.paletteIndex];
    return m.block.endsWith('_door') && m.state?.half === 'lower';
  })?.at;
  j.supportCount = j.b.supports.length;
  j.clearanceCells = a.clearance;
  j.counts.requested = j.b.edits.length;
  j.counts.pending = j.counts.requested - a.correct;
  j.counts.correct = a.correct;
  j.estimatedChanges = a.changes.length;
  j.grass = a.grass;
  j.changes = a.changes;
  j.coverage = a.coverage;
  j.conflicts = a.conflicts;
  j.counts.conflicts = j.conflicts.length;
  j.strategy = {
    sampling: a.coverage.strategy,
    reasons: [
      a.coverage.strategy === 'compact' ? 'dense footprint' : 'sparse or extended footprint',
      j.b.supports.length ? 'declared bearings' : 'no forced foundation',
    ],
    estimatedWork: {
      uniqueTargets: j.b.edits.length,
      palette: j.b.palette.length,
      sections: a.coverage.sections,
      reads: a.coverage.total,
      groups: new Set(j.b.edits.map((e) => e.group).filter(Boolean)).size,
      attachments: j.b.attachments.length,
    },
    actualWork: { surveyRequests: a.coverage.requests },
  };
  j.checks = {
    blocks: 'pending',
    matched: a.matched,
    supports: j.b.supports.length || j.b.attachments.length ? 'pending' : 'not_applicable',
    paths: j.b.targets.length || (j.b.entry && j.b.approach) ? 'pending' : 'not_requested',
    visual:
      raw.checks?.visual || raw.checks?.reference || raw.reference?.sources?.length || raw.brief?.sources?.length
        ? 'unavailable'
        : 'not_requested',
  };
  for (const k of ['mechanical', 'interactions']) if (raw.checks?.[k]) j.checks[k] = 'unavailable';
}
function planProject(j, mode, project) {
  if (!project) return mode === 'patch' ? err('project_required') : {};
  const id = project.projectId,
    p = projects.get(id) ?? {
      instanceId: j.s.instanceId,
      worldSession: j.s.worldSession,
      dimension: j.dimension,
      regions: new Map(),
      locks: new Map(),
      owners: new Map(),
    };
  if (
    p.instanceId !== j.s.instanceId ||
    p.worldSession !== j.s.worldSession ||
    (p.dimension && j.dimension && p.dimension !== j.dimension)
  )
    return err('project_mismatch');
  const base = p.regions.get(project.regionId);
  if (mode === 'patch' && (!base || project.baseRevision == null)) return err('base_revision_required');
  if (project.baseRevision != null && project.baseRevision !== (base?.revision ?? 0)) return err('stale_revision');
  if (mode === 'build' && base) return err('patch_required');
  if (p.locks.has(project.regionId)) return err('region_busy');
  if (mode === 'patch' && base) {
    if (project.bounds && JSON.stringify(project.bounds) !== JSON.stringify(base.bounds))
      return err('patch_bounds_changed');
    if (project.protect && JSON.stringify(project.protect) !== JSON.stringify(base.protect))
      return err('patch_protect_changed');
    if (project.preserve && JSON.stringify(project.preserve) !== JSON.stringify(base.preserve))
      return err('patch_preserve_changed');
    project.bounds = base.bounds;
    project.protect = base.protect;
    project.preserve = base.preserve;
  }
  const deps = project.dependsOn ?? base?.dependencies ?? [];
  if (deps.some((k) => !p.regions.has(k) || p.locks.has(k) || k === project.regionId))
    return err('dependency_not_ready');
  const frontier = [...deps],
    seen = new Set();
  while (frontier.length) {
    const region = frontier.pop();
    if (region === project.regionId) return err('dependency_cycle');
    if (seen.has(region)) continue;
    seen.add(region);
    frontier.push(...(p.regions.get(region)?.dependencies ?? []));
  }
  if (mode !== 'preview') {
    p.locks.set(project.regionId, j.taskId);
    projects.set(id, p);
    j.workspace = p;
  }
  j.project = project;
  j.regionRevision = base?.revision ?? 0;
  return { p, base };
}
function claim(j, p) {
  if (!p) return;
  const id = j.project.regionId;
  if (p.dimension && p.dimension !== j.dimension) return err('project_mismatch');
  p.dimension = j.dimension;
  for (const { at } of j.b.edits) {
    if (j.project.bounds && !inside(at, j.project.bounds)) return err('outside_region', { at });
    const owner = p.owners.get(key(at));
    if (owner && owner !== id) return err('region_overlap', { at, owner });
  }
  if (j.workspace) for (const e of j.b.edits) p.owners.set(key(e.at), id);
}
async function restorePlan(j, base, a) {
  if (!base) return [];
  const remaining = new Set(j.b.edits.map((e) => key(e.at))),
    byTask = new Map();
  for (const k of base.targets.keys())
    if (!remaining.has(k)) {
      const at = k.split(',').map(Number),
        c = a.snapshot.get(...at),
        chain = (base.chain ?? []).filter((e) => e.targets?.has?.(k) || e.targets?.[k] !== undefined);
      const task = base.owned.get(k);
      if (chain.length > 1) {
        j.conflicts.push({ at, reason: 'multi_revision_restore_requires_explicit_history' });
        continue;
      }
      if (
        !task ||
        !j.s.capabilities.buildFeatures?.selectiveRestore ||
        !c ||
        canonical(state(c)) !== canonical(base.observed.get(k)) ||
        [...(base.protect ?? []), ...(base.preserve ?? []), ...j.b.preserve, ...j.b.protect].some((r) =>
          inside(at, r),
        )
      )
        j.conflicts.push({ at, reason: !task ? 'no_ownership' : 'restore_conflict' });
      else {
        if (!byTask.has(task)) byTask.set(task, []);
        byTask.get(task).push(at);
      }
    }
  return [...byTask].reverse().map(([taskId, positions]) => ({
    undo: true,
    body: {
      taskId,
      positions,
      dimension: j.dimension,
      protect: [...(base.protect ?? []), ...j.b.protect],
      preserve: [...(base.preserve ?? []), ...j.b.preserve],
    },
  }));
}
function splitJobs(j, a) {
  const b = j.b,
    limit = j.s.capabilities.limits?.maxFillBlocks ?? 32768;
  const groups = new Map(),
    chunks = [],
    supportSet = new Set(b.supports.map(key));
  for (const e of a.edits) {
    const m = b.palette[e.paletteIndex],
      dir = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[m.state?.facing ?? 'north'];
    let id = e.group;
    if (m.block.endsWith('_door')) id = 'door:' + key(sumOffset(e.at, [0, m.state.half === 'upper' ? -1 : 0, 0]));
    if (m.block.endsWith('_bed'))
      id = 'bed:' + key(sumOffset(e.at, m.state.part === 'head' ? [-dir[0], 0, -dir[1]] : [0, 0, 0]));
    if (!id) id = Symbol();
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(e);
  }
  const units = [...groups.values()];
  const order = (g) => g.reduce((n, e) => Math.min(n, e.at[1]), Infinity);
  if (a.edits.length > limit)
    units.sort(
      (a, b) =>
        order(a) - order(b) ||
        Math.floor(a[0].at[0] / 16) - Math.floor(b[0].at[0] / 16) ||
        Math.floor(a[0].at[2] / 16) - Math.floor(b[0].at[2] / 16),
    );
  let current = [],
    bytes = 0;
  for (const group of units) {
    if (group.length > limit)
      throw Object.assign(new Error('An atomic placement group exceeds the server limit.'), {
        code: 'group_exceeds_limit',
      });
    const cost = group.reduce(
      (n, e) =>
        n +
        Buffer.byteLength(JSON.stringify(e)) +
        Buffer.byteLength(JSON.stringify(b.palette[e.paletteIndex])) +
        Buffer.byteLength(JSON.stringify(a.expectedPalette[e.expectedIndex])),
      0,
    );
    if (current.length && (current.length + group.length > limit || bytes + cost > 24 * 1024 * 1024)) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    if (cost > 24 * 1024 * 1024)
      throw Object.assign(new Error('An atomic placement group exceeds transfer capacity.'), {
        code: 'group_exceeds_limit',
      });
    current.push(...group);
    bytes += cost;
  }
  if (current.length) chunks.push(current);
  const clear = chunks.map(() => []);
  if (a.clearance <= limit) for (const c of clear) c.push(...b.keepClear);
  else {
    if (a.clearance > limit * chunks.length)
      throw Object.assign(
        new Error('The requested clearance exceeds the current server capacity. Split the region.'),
        { code: 'clearance_exceeds_limit' },
      );
    let i = 0;
    for (const r of b.keepClear)
      for (let x = r.from[0]; x <= r.to[0]; x++)
        for (let y = r.from[1]; y <= r.to[1]; y++)
          for (let z = r.from[2]; z <= r.to[2]; z++)
            clear[Math.floor(i++ / limit)].push({ from: [x, y, z], to: [x, y, z] });
  }
  const specs = chunks.map((part, n) => {
    const palette = [],
      expectedPalette = [],
      targetMap = new Map(),
      expectedMap = new Map();
    const index = (map, values, source, i) => {
      if (!map.has(i)) map.set(i, values.push(source[i]) - 1);
      return map.get(i);
    };
    const edits = part.map((e) => ({
      ...pick(e, ['at', 'phase', 'group', 'replaceExpected']),
      paletteIndex: index(targetMap, palette, b.palette, e.paletteIndex),
      expectedIndex: index(expectedMap, expectedPalette, a.expectedPalette, e.expectedIndex),
    }));
    const body = {
      dimension: j.dimension,
      blueprintId: b.blueprintId,
      revision: b.revision,
      palette,
      expectedPalette,
      edits,
      protect: b.protect,
      preserve: b.preserve,
      keepClear: clear[n],
      supports: part.filter((e) => supportSet.has(key(e.at))).map((e) => e.at),
      overwrite: false,
      replaceAtWrites: b.replaceAtWrites,
      anchorPlayer: b.anchorPlayer,
      ...pick(j.project ?? {}, ['projectId', 'regionId', 'baseRevision', 'dependsOn', 'finalize']),
    };
    return { body };
  });
  const history = j.s.capabilities.history;
  j.history =
    history &&
    ((history.maxTasks ?? Infinity) < specs.length || (history.maxPositions ?? Infinity) < b.edits.length)
      ? 'partial_capacity'
      : 'subject_to_eviction';
  j.strategy.estimatedWork.batches = specs.length;
  return specs;
}
const sumOffset = (a, b) => a.map((v, i) => v + b[i]);
function account(j) {
  const value = (k) => j.children.reduce((n, c) => n + (Number(c.result?.[k]) || 0), 0);
  const counts = j.counts;
  counts.changed = value('changed');
  counts.failed = value('failed');
  counts.conflicts = Math.max(value('conflicts'), j.conflicts.length);
  counts.correct = Math.max(j.initialCorrect ?? 0, value('correct'));
  counts.pending = Math.max(
    0,
    counts.requested - counts.changed - counts.correct - counts.failed - counts.conflicts,
  );
}
async function drive(j, part) {
  const s = j.s;
  if (!part.taskId) {
    const body = { ...part.body, requestId: part.requestId };
    j.active = part;
    saveManifest(j);
    if (j.manifest === 'unavailable') {
      failure(j, 'manifest_unavailable', {
        message: 'Cannot persist the pending request in the configured manifest directory.',
      });
      return false;
    }
    const submission = part.undo ? await call(s, '/v1/build/undo', body) : await submitLarge(s, body);
    part.result = submission;
    part.taskId = submission.taskId;
    if (!submission.ok || !part.taskId) {
      failure(
        j,
        submission.error ?? 'missing_task_receipt',
        submission,
        submission.outcome === 'unknown' ? 'outcome_unknown' : undefined,
      );
      return false;
    }
    j.children.push(part);
    saveManifest(j);
    if (j.cancelled || j.pauseRequested)
      await call(s, controlPaths[j.cancelled ? 'cancel_task' : 'pause_task'], { taskId: part.taskId });
  }
  let interval = 55;
  while (['queued', 'running', 'pending', 'verifying'].includes(part.result.status)) {
    setStage(
      j,
      part.result.stage === 'verifying' ? 'verifying' : part.result.status === 'queued' ? 'queued' : 'running',
    );
    await delay(interval);
    interval = Math.min(800, Math.ceil(interval * 1.25));
    const info = await call(s, '/v1/tasks/get', { taskId: part.taskId });
    if (!info.ok) {
      failure(j, info.error, info, 'outcome_unknown');
      return false;
    }
    part.result = info;
    account(j);
  }
  const r = part.result;
  account(j);
  if (paused.has(r.status)) {
    setStage(j, r.status);
    return false;
  }
  if (r.status === 'cancelled' || j.cancelled) {
    setStage(j, 'cancelled');
    return false;
  }
  const requested = part.body.edits?.length ?? part.body.positions?.length ?? r.requested;
  if (
    r.status !== 'completed' ||
    r.result?.ok === false ||
    r.pending ||
    r.conflicts ||
    r.failed ||
    r.verificationErrors ||
    r.filtered ||
    (r.verifiedPositions != null && r.verifiedPositions !== requested)
  ) {
    j.conflicts.push(...(r.issues ?? []));
    account(j);
    failure(j, r.reason || r.error || 'game_verification_failed', r);
    return false;
  }
  j.active = null;
  return true;
}
async function execute(j) {
  if (j.executing) return;
  j.executing = true;
  try {
    while (j.next < j.parts.length) {
      if (j.cancelled) {
        setStage(j, 'cancelled');
        return;
      }
      if (j.pauseRequested) {
        setStage(j, 'paused');
        return;
      }
      setStage(j, 'queued');
      const part = j.parts[j.next];
      if (!(await drive(j, part))) return;
      j.next++;
    }
    if (j.cancelled) {
      setStage(j, 'cancelled');
      return;
    }
    if (j.mode === 'undo') {
      j.checks = {
        blocks: 'passed',
        matched: j.children.reduce((n, c) => n + (c.result.verifiedPositions ?? 0), 0),
        paths: 'not_applicable',
        visual: 'not_requested',
      };
      setStage(j, 'completed');
      return;
    }
    setStage(j, 'verifying');
    const b = j.b;
    const v = await assessFree(j.s, b, j.dimension, { verify: true, frozen: j.frozen });
    if (!v.ok) {
      failure(j, v.error, v);
      return;
    }
    j.coverage = v.coverage;
    j.paths = v.routes.paths;
    j.conflicts.push(...v.conflicts);
    account(j);
    j.strategy.actualWork.verifiedRequests = v.coverage.requests;
    j.strategy.actualWork.matched = v.matched;
    Object.assign(j.checks, {
      blocks: v.matched === b.edits.length && v.coverage.unknown === 0 ? 'passed' : 'failed',
      matched: v.matched,
      supports:
        b.supports.length || b.attachments.length
          ? v.conflicts.some((c) => ['support_missing', 'attachment_unsupported', 'unknown'].includes(c.reason))
            ? 'failed'
            : 'passed'
          : 'not_applicable',
      clearance: b.keepClear.length
        ? v.conflicts.some((c) => ['clearance_blocked', 'unknown'].includes(c.reason))
          ? 'failed'
          : 'passed'
        : 'not_applicable',
      paths: v.routes.checked
        ? v.routes.ok
          ? 'passed'
          : 'failed'
        : j.checks.paths === 'pending'
          ? 'unavailable'
          : 'not_requested',
    });
    if (
      j.conflicts.length ||
      v.matched !== b.edits.length ||
      v.coverage.unknown ||
      j.counts.pending ||
      j.counts.failed
    ) {
      failure(j, 'verification_failed');
      return;
    }
    if (j.workspace) {
      const p = j.workspace,
        region = j.project.regionId,
        old = p.regions.get(region),
        owned = new Map(old?.owned),
        targets = new Map(b.edits.map((e) => [key(e.at), b.palette[e.paletteIndex]]));
      for (const k of [...owned.keys()]) if (!targets.has(k)) owned.delete(k);
      await recordOwnership(j, owned);
      if (old) for (const k of old.targets.keys()) if (!targets.has(k)) p.owners.delete(k);
      j.regionRevision++;
      p.regions.set(region, {
        revision: j.regionRevision,
        b,
        dimension: j.dimension,
        owned,
        observed: v.observed,
        targets,
        taskId: j.taskId,
        dependencies: j.project.dependsOn ?? old?.dependencies ?? [],
        interfaces: j.project.interfaces ?? old?.interfaces ?? [],
        bounds: j.project.bounds ?? old?.bounds,
        protect: j.b.protect,
        preserve: j.b.preserve,
        chain: [
          ...(old?.chain ?? []),
          {
            revision: j.regionRevision,
            taskIds: j.children.filter((c) => !c.undo).map((c) => c.taskId),
            targets,
            observed: v.observed,
          },
        ],
      });
      if (j.project.finalize) {
        if (p.locks.size > 1) {
          failure(j, 'regions_pending', {}, 'pending_verification');
          return;
        }
        for (const [id, reg] of p.regions) {
          if (id === region) continue;
          const check = await assessFree(j.s, reg.b, j.dimension, { verify: true });
          if (!check.ok || check.conflicts.length || check.matched !== reg.targets.size) {
            j.conflicts.push(...(check.conflicts ?? [{ reason: check.error, regionId: id }]));
            account(j);
            failure(j, 'cross_region_verification_failed');
            return;
          }
        }
        const interfaces = await verifyInterfaces(j, p);
        if (j.conflicts.length) {
          account(j);
          j.checks.interfaces = 'failed';
          failure(j, 'cross_region_verification_failed');
          return;
        }
        j.checks.interfaces = interfaces ? 'passed' : 'not_applicable';
        j.finalized = true;
      }
    }
    if (Object.values(j.checks).includes('unavailable')) setStage(j, 'pending_verification');
    else setStage(j, 'completed');
  } finally {
    j.executing = false;
  }
}
async function run(j, args) {
  const design = compile(args);
  if (!design.ok) {
    failure(j, design.error, design);
    return;
  }
  const raw = design.b;
  j.raw = raw;
  j.blueprintId = raw.blueprintId;
  j.revision = raw.revision;
  j.seed = raw.seed;
  j.size = raw.size;
  j.supportCount = raw.supports.length;
  j.clearanceCells =
    design.local?.clearanceCells ??
    raw.keepClear.reduce((n, r) => n + r.from.reduce((v, x, i) => v * (1 + Math.abs(r.to[i] - x)), 1), 0);
  j.counts.requested = raw.stream?.count ?? raw.edits.length;
  j.counts.pending = j.counts.requested;
  if (args.mode === 'design') {
    j.checks = { design: 'passed', blocks: 'not_requested', paths: 'not_requested', visual: 'not_requested' };
    setStage(j, 'designed');
    return;
  }
  const frozen = previewFor(args, raw);
  if (frozen?.error) {
    failure(j, frozen.error);
    return;
  }
  setStage(j, 'surveying');
  const s = await chooseServer(args.instanceId ?? frozen?.s.instanceId);
  if (!s.online) {
    failure(j, s.error, s);
    return;
  }
  if (!modern(s) || !s.capabilities.operations?.includes('build')) {
    failure(j, 'unsupported_capability');
    return;
  }
  j.s = s;
  if (frozen && (s.worldSession !== frozen.s.worldSession || s.instanceId !== frozen.s.instanceId)) {
    failure(j, 'session_changed');
    return;
  }
  for (const permission of args.mode === 'preview' ? ['observe'] : ['observe', 'world', 'automation'])
    if (!s.capabilities.permissions?.[permission]) {
      failure(j, 'permission_denied', { permission });
      return;
    }
  j.dimension = args.dimension ?? frozen?.dimension;
  if (raw.stream) return startStream(j, args, frozen);
  const project = planProject(j, args.mode, args.project ?? frozen?.project);
  if (project.error) {
    failure(j, project.error, project);
    return;
  }
  const site = await resolveSite(s, raw, args, project.base, frozen);
  if (!site.ok) {
    failure(j, site.error, site);
    return;
  }
  setStage(j, 'preflight');
  const { a, b } = site;
  Object.assign(j, pick(site, ['b', 'site', 'placement', 'dimension']));
  assemble(j, raw, a);
  if (
    project.base &&
    (key(b.origin) !== key(project.base.b.origin) ||
      b.rotation !== project.base.b.rotation ||
      b.mirror !== project.base.b.mirror)
  ) {
    failure(j, 'patch_transform_changed');
    return;
  }
  const collision = claim(j, project.p);
  if (collision) {
    j.conflicts.push({ reason: collision.error, at: collision.at });
    account(j);
    failure(j, collision.error, collision);
    return;
  }
  const restores = await restorePlan(j, project.base, a);
  if (j.conflicts.length) {
    j.counts.conflicts = j.conflicts.length;
    failure(j, 'preflight_conflict', { missingChunks: a.coverage.missingChunks }, 'needs_decision');
    return;
  }
  if (args.mode === 'preview') {
    freezePreview(j, args, a);
    setStage(j, 'previewed');
    return;
  }
  if (!s.capabilities.buildFeatures?.playerGuard && (s.players > 0 || b.anchorPlayer)) {
    failure(j, 'player_guard_unavailable');
    return;
  }
  if (a.grass && !s.capabilities.buildFeatures?.replaceAtWrites) {
    failure(j, 'explicit_replacement_unsupported');
    return;
  }
  if (j.cancelled) {
    setStage(j, 'cancelled');
    return;
  }
  j.initialCorrect = a.correct;
  j.frozen = { preserved: a.preserved };
  j.sourceAt = new Map(b.edits.map((e) => [key(e.at), e.opId]));
  j.parts = [...restores, ...(a.changes.length ? splitJobs(j, a) : [])];
  j.next = 0;
  if (restores.length) {
    const n = restores.reduce((n, v) => n + v.body.positions.length, 0);
    j.counts.requested += n;
    j.counts.pending += n;
  }
  for (const [i, part] of j.parts.entries())
    part.requestId =
      j.parts.length === 1
        ? j.requestId
        : `part:${digest([j.requestId, j.s.instanceId, j.s.worldSession, i]).slice(0, 52)}`;
  await execute(j);
}
function launch(j, fn) {
  j.end = undefined;
  j.promise = withMetrics(j.metrics, async () => {
    try {
      await fn();
    } catch (e) {
      failure(j, e.code ?? 'invalid_request', { message: e.message, details: e.details ?? e.issues });
    } finally {
      saveManifest(j);
      if (terminal.has(j.status)) {
        j.end = now();
        if (j.workspace) {
          const p = j.workspace,
            id = j.project.regionId;
          p.locks.delete(id);
          if (j.error && !j.counts.changed && j.status !== 'outcome_unknown')
            for (const [k, owner] of p.owners)
              if (owner === id && !p.regions.get(id)?.targets.has(k)) p.owners.delete(k);
        }
      }
    }
  });
}
async function wait(j, ms, details) {
  let timer;
  if (ms > 0)
    try {
      await Promise.race([
        j.promise,
        new Promise((resolve) => {
          timer = setTimeout(resolve, ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  return summary(j, details);
}
export async function freeBuild(args) {
  release();
  const { waitMs, response, requestId: given, ...input } = args,
    write = ['build', 'patch'].includes(args.mode);
  const signature = digest(input),
    requestId = given ?? (write ? randomUUID() : undefined),
    old = write && receipts.get(requestId);
  if (old) {
    if (old.signature !== signature) return err('request_conflict', { requestId });
    if (old.expired) return err('receipt_expired', { requestId, retrySafe: false });
    const denied = await access(old.job, args);
    if (denied) return denied;
    return wait(old.job, waitMs ?? 10000, response === 'details');
  }
  if (write) {
    const saved = readManifest({ requestId });
    if (saved)
      return saved.invalid
        ? err('manifest_unreadable', { retrySafe: false })
        : saved.signature !== signature
          ? err('request_conflict', { requestId })
          : reconcile(saved, args);
  }
  const j = createJob(args.mode, requestId);
  j.signature = signature;
  if (write) receipts.set(requestId, { signature, job: j });
  launch(j, () => run(j, args));
  if (!write) {
    await j.promise;
    return summary(j, response === 'details');
  }
  return wait(j, waitMs ?? (j.counts.requested > 4000 ? 250 : 10000), response === 'details');
}
export const isProject = (id) => id?.startsWith('project:');
export function hasReceipt(id) {
  return receipts.has(id) || !!readManifest({ requestId: id });
}
async function reconcile(saved, args) {
  if (saved.invalid) return err('manifest_unreadable', { retrySafe: false });
  if (
    (args.instanceId && args.instanceId !== saved.instanceId) ||
    (args.dimension && args.dimension !== saved.dimension)
  )
    return err('report_mismatch');
  const s = await chooseServer(saved.instanceId, true);
  if (!s.online || s.worldSession !== saved.worldSession) return err('session_changed', { retrySafe: false });
  if (!s.capabilities.permissions?.observe) return err('permission_denied', { permission: 'observe' });
  const children = [];
  for (const c of saved.children.slice(-8)) {
    const r = await call(s, '/v1/tasks/get', { taskId: c.taskId });
    children.push({
      taskId: c.taskId,
      ...pick(r, ['status', 'error', 'changed', 'verifiedPositions', 'conflicts', 'failed', 'pending']),
    });
  }
  let receipt;
  if (saved.pendingRequest) {
    const r = await call(s, '/v1/requests/get', { requestId: saved.pendingRequest });
    receipt = pick(r.result ?? r, ['taskId', 'error', 'status']);
  }
  return err('reconciliation_required', {
    retrySafe: false,
    readOnly: true,
    scope: 'manifest',
    status: 'interrupted',
    ...pick(saved, [
      'taskId',
      'requestId',
      'instanceId',
      'worldSession',
      'dimension',
      'projectId',
      'regionId',
      'regionRevision',
      'blueprintId',
      'revision',
      'origin',
      'rotation',
      'mirror',
      'bounds',
      'seed',
    ]),
    lastStatus: saved.status,
    lastCounts: saved.counts,
    children,
    totalChildren: saved.children.length,
    receipt,
  });
}
export async function projectControl(action, args) {
  release();
  const j = action === 'request_status' ? receipts.get(args.requestId)?.job : jobs.get(args.taskId);
  if (!j) {
    const saved = readManifest(args);
    return saved ? reconcile(saved, args) : err('task_not_found', { retrySafe: false });
  }
  const denied = await access(j, args);
  if (denied) return denied;
  if (action === 'get_task' || action === 'request_status') return summary(j);
  if (action === 'undo_build') {
    if (!terminal.has(j.status) || j.mode === 'undo') return err('task_not_terminal');
    const parts = j.children.filter((c) => c.result?.changed > 0 && !c.undo).reverse();
    if (!parts.length) return err('history_unavailable');
    const requestId = args.requestId ?? randomUUID(),
      signature = digest({ action, taskId: j.taskId }),
      old = receipts.get(requestId);
    if (old)
      return old.signature !== signature
        ? err('request_conflict')
        : old.job
          ? wait(old.job, args.waitMs ?? 10000)
          : err('receipt_expired');
    const saved = readManifest({ requestId });
    if (saved)
      return saved.invalid
        ? err('manifest_unreadable', { retrySafe: false })
        : saved.signature !== signature
          ? err('request_conflict', { requestId })
          : reconcile(saved, args);
    const undo = createJob('undo', requestId);
    undo.s = j.s;
    undo.dimension = j.dimension;
    undo.next = 0;
    undo.signature = signature;
    receipts.set(requestId, { signature, job: undo });
    undo.parts = parts.map((c, i) => ({
      undo: true,
      requestId: `undo:${digest([requestId, i]).slice(0, 52)}`,
      body: { taskId: c.taskId, dimension: j.dimension },
    }));
    undo.counts.requested = undo.counts.pending = parts.reduce((n, c) => n + c.result.changed, 0);
    launch(undo, () => execute(undo));
    return wait(undo, args.waitMs ?? 10000);
  }
  if (terminal.has(j.status)) return err('task_already_terminal', { status: j.status });
  if (action === 'resume_task') {
    if (!paused.has(j.status) || j.executing) return err('task_not_paused');
    if (!j.s.capabilities.permissions?.world || !j.s.capabilities.permissions?.automation)
      return err('permission_denied');
    if (j.active?.taskId) {
      const r = await call(j.s, controlPaths[action], { taskId: j.active.taskId, requestId: args.requestId });
      if (!r.ok) return r;
      j.active.result = r;
    }
    j.pauseRequested = false;
    launch(j, () => (j.stream ? executeStream(j) : execute(j)));
    return wait(j, args.waitMs ?? 100);
  }
  if (action === 'pause_task') j.pauseRequested = true;
  else j.cancelled = true;
  if (j.active?.taskId) {
    const r = await call(j.s, controlPaths[action], { taskId: j.active.taskId, requestId: args.requestId });
    if (!r.ok) return r;
    j.active.result = r;
  }
  if (action === 'cancel_task' && !j.executing && paused.has(j.status)) {
    setStage(j, 'cancelled');
    j.workspace?.locks.delete(j.project.regionId);
  }
  return wait(j, args.waitMs ?? 200);
}
export async function buildReport(args) {
  release();
  if (!args.reportId && !args.taskId) return err('report_required');
  const j = args.reportId ? reports.get(args.reportId) : jobs.get(args.taskId);
  if (!j) return err('report_expired');
  if (args.taskId && args.taskId !== j.taskId) return err('report_mismatch');
  const denied = await access(j, args);
  if (denied) return denied;
  const { section = 'summary', cursor = 0, limit = 100 } = args;
  if (section === 'summary') return summary(j);
  const b = j.b ?? j.raw;
  const binding = {
    ok: true,
    reportId: j.reportId,
    taskId: j.taskId,
    section,
    cursor,
    instanceId: j.s?.instanceId,
    worldSession: j.s?.worldSession,
    dimension: j.dimension,
    blueprintId: j.blueprintId,
    revision: j.revision,
  };
  if (j.raw?.stream && (section === 'design' || (section === 'changes' && j.mode === 'preview')))
    return streamPlanPage(j, section, cursor, limit, binding);
  if (
    (section === 'changes' ||
      (section === 'conflicts' && j.children.some((c) => (c.result?.issueCount ?? 0) > 0))) &&
    j.children.length &&
    j.s?.capabilities.buildFeatures?.taskPages
  ) {
    const history = await historyPage(j, section, cursor, limit);
    if (!history.ok) return history;
    return {
      ...binding,
      ...history,
      evidence: 'game_history',
      loaded: history.items.length,
      nextCursor: cursor + history.items.length < history.total ? cursor + history.items.length : null,
    };
  }
  let entries = [];
  if (section === 'design' && b) {
    entries = b.edits;
  } else if (section === 'site')
    entries = [
      {
        ...j.site,
        strategy: j.strategy,
        coverage: j.coverage,
        diagnostic: j.failure && pick(j.failure, ['error', 'rejected', 'message', 'missingChunks', 'anchor']),
      },
    ];
  else if (section === 'changes') entries = j.changes;
  else if (section === 'conflicts') entries = j.conflicts;
  else if (section === 'paths') entries = j.paths;
  else if (section === 'regions')
    entries = j.children.map((c) => ({
      requestId: c.requestId,
      taskId: c.taskId,
      ...pick(c.result, [
        'status',
        'reason',
        'stage',
        'requested',
        'changed',
        'correct',
        'conflicts',
        'failed',
        'pending',
        'verifiedPositions',
        'verificationErrors',
        'writtenBounds',
        'undo',
      ]),
    }));
  else if (section === 'timing')
    entries = [
      { stages: j.times, bridge: j.metrics, strategy: j.strategy },
      ...j.children.map((c) =>
        pick(c.result, [
          'taskId',
          'elapsedMs',
          'queueWaitMs',
          'prepareMs',
          'preflightMs',
          'firstWriteMs',
          'writeFinishedMs',
          'verificationFinishedMs',
          'writeMs',
          'neighborMs',
          'verifyMs',
        ]),
      ),
    ];
  else if (section === 'motion')
    entries = j.children.map((c) => pick(c.result, ['taskId', 'animation', 'motion']));
  if (cursor > entries.length) return err('invalid_cursor');
  let items = entries.slice(cursor, cursor + limit);
  if (section === 'design' && b) items = items.map((e) => ({ ...e, material: b.palette[e.paletteIndex] }));
  return {
    ...binding,
    total: entries.length,
    nextCursor: cursor + items.length < entries.length ? cursor + items.length : null,
    ...(section === 'changes' ? { evidence: 'preflight_plan' } : {}),
    ...(section === 'design' && b
      ? {
          seed: b.seed,
          offset: b.offset,
          brief: b.brief,
          reference: b.reference,
          anchors: b.anchors,
          origin: b.origin,
        }
      : {}),
    items,
  };
}
export function registerFreeBuild(register) {
  register(
    'build',
    'Build original structures from one program, components + size, raw blueprint or immutable blueprintRef. Convert text or images into geometry. Default preview is read-only. Use mode=build for authorized work, mode=design offline, patch for a project revision. Near-player placement resolves the server and actual dimension. Query the returned project task instead of resubmitting.',
    z.strictObject(freeSchema),
    freeBuild,
  );
  register(
    'build_report',
    'Read a paginated section of a design, site, project or verification report. No writes. Live reports require the original world session and observation permission.',
    z.strictObject(reportSchema),
    buildReport,
  );
}

// Large independent volumes are stored as a seed and an indexable primitive. Each
// submission owns its own coordinate range and receives a separate fresh scan.
// No full edit/expected-state array is retained for the lifetime of a project.
const streamSlice = (j, start, n) =>
  bind(materialize(j.raw, start, n), j.placement, j.placement.origin, j.b.rotation);
async function startStream(j, args, frozen) {
  const raw = j.raw,
    p = args.placement ?? frozen?.placement;
  if (
    p?.kind !== 'fixed' ||
    !p.origin ||
    raw.requireFoundation ||
    p.hit ||
    p.materials ||
    args.project ||
    args.mode === 'patch'
  ) {
    failure(j, 'region_required', {
      message:
        'Use a fixed origin for a large independent primitive. Split linked regions, constrained foundations and patches into bounded design units.',
    });
    return;
  }
  const rotation = p.rotation ?? p.allowRotations?.[0] ?? raw.constraints?.adjustable?.allowRotations?.[0] ?? 0;
  if (
    (p.allowRotations && !p.allowRotations.includes(rotation)) ||
    (raw.constraints?.adjustable?.allowRotations && !raw.constraints.adjustable.allowRotations.includes(rotation))
  ) {
    failure(j, 'rotation_not_allowed');
    return;
  }
  if (!j.s.capabilities.buildFeatures?.playerGuard && j.s.players > 0) {
    failure(j, 'player_guard_unavailable');
    return;
  }
  j.dimension = args.dimension ?? frozen?.dimension ?? 'minecraft:overworld';
  j.placement = p;
  j.b = bind(materialize(raw, 0, 0), p, p.origin, rotation);
  const origin = j.b.origin;
  j.bounds = { from: origin, to: origin.map((v, i) => v + j.b.size[i] - 1) };
  const dim = j.s.capabilities.dimensions?.find((v) => v.id === j.dimension);
  if (
    dim &&
    (origin[1] < dim.minY ||
      j.bounds.to[1] > dim.maxY ||
      origin[0] < dim.minX ||
      origin[2] < dim.minZ ||
      j.bounds.to[0] >= dim.maxX ||
      j.bounds.to[2] >= dim.maxZ)
  ) {
    failure(j, 'outside_world');
    return;
  }
  const limit = Math.min(16384, j.s.capabilities.limits?.maxFillBlocks ?? 32768),
    total = raw.stream.count;
  j.stream = {
    limit,
    offset: 0,
    total,
    phase: 'survey',
    fingerprints: [],
    changes: [],
    frozen: frozen?.fingerprints,
  };
  j.strategy = {
    sampling: 'streamed_sections',
    reasons: ['indexable primitive exceeds a single design page'],
    estimatedWork: { uniqueTargets: total, batches: Math.ceil(total / limit) },
    actualWork: { surveyRequests: 0, verifiedRequests: 0 },
  };
  const history = j.s.capabilities.history;
  j.history =
    history && (total > history.maxPositions || Math.ceil(total / limit) > history.maxTasks)
      ? 'partial_capacity'
      : 'subject_to_eviction';
  j.checks = {
    blocks: 'pending',
    matched: 0,
    supports: 'not_applicable',
    paths: 'not_requested',
    visual:
      raw.checks?.visual || raw.checks?.reference || raw.reference?.sources?.length || raw.brief?.sources?.length
        ? 'unavailable'
        : 'not_requested',
  };
  for (const k of ['interactions', 'mechanical']) if (raw.checks?.[k]) j.checks[k] = 'unavailable';
  j.estimatedChanges = 0;
  j.grass = 0;
  j.initialCorrect = 0;
  j.streamArgs = args;
  await executeStream(j);
}
const fingerprint = (a) => digest([[...a.observed], [...a.preserved]]);
async function executeStream(j) {
  const stream = j.stream,
    { total, limit } = stream;
  j.executing = true;
  try {
    while (stream.phase !== 'done') {
      if (j.cancelled) {
        setStage(j, 'cancelled');
        return;
      }
      if (j.pauseRequested) {
        setStage(j, 'paused');
        return;
      }
      const i = stream.offset,
        idx = Math.floor(i / limit),
        n = Math.min(total - i, limit);
      if (i >= total) {
        if (stream.phase === 'survey' && j.mode === 'preview') {
          freezePreview(j, j.streamArgs, { observed: new Map(), preserved: new Map() });
          previews.get(j.previewId).fingerprints = stream.fingerprints;
          setStage(j, 'previewed');
          return;
        }
        if (stream.phase === 'verify') {
          if (j.checks.matched !== total || j.counts.pending || j.counts.conflicts || j.counts.failed) {
            failure(j, 'verification_failed');
            return;
          }
          stream.phase = 'done';
          j.checks.blocks = 'passed';
          setStage(j, Object.values(j.checks).includes('unavailable') ? 'pending_verification' : 'completed');
          return;
        }
        stream.phase = stream.phase === 'survey' ? 'build' : 'verify';
        stream.offset = 0;
        if (stream.phase === 'verify') j.checks.matched = 0;
        continue;
      }
      if (j.active?.taskId) {
        const part = j.active;
        if (!(await drive(j, part))) return;
        delete part.body;
        stream.offset += n;
        continue;
      }
      const b = streamSlice(j, i, n),
        verify = stream.phase === 'verify';
      setStage(j, verify ? 'verifying' : stream.phase === 'survey' ? 'surveying' : 'preflight');
      const a = await assessFree(j.s, b, j.dimension, { verify });
      if (!a.ok) {
        failure(j, a.error, a);
        return;
      }
      j.coverage = a.coverage;
      j.strategy.actualWork[verify ? 'verifiedRequests' : 'surveyRequests'] += a.coverage.requests;
      if (a.conflicts.length) {
        if (a.conflicts.every((c) => c.reason === 'unknown') && j.mode !== 'preview') {
          setStage(j, 'waiting_chunks');
          return;
        }
        j.conflicts.push(...a.conflicts);
        account(j);
        failure(
          j,
          verify ? 'verification_failed' : 'preflight_conflict',
          { missingChunks: a.coverage.missingChunks },
          j.counts.changed ? 'partially_completed' : 'needs_decision',
        );
        return;
      }
      if (verify) j.checks.matched += a.matched;
      else {
        const signature = fingerprint(a),
          expected = stream.phase === 'survey' ? stream.frozen?.[idx] : stream.fingerprints[idx];
        if (expected && signature !== expected) {
          failure(j, 'preview_changed', { message: `Site changed in streamed range starting at ${i}.` });
          return;
        }
        if (stream.phase === 'survey') {
          stream.fingerprints.push(signature);
          j.estimatedChanges += a.changes.length;
          j.grass += a.grass;
          j.initialCorrect += a.correct;
          j.checks.matched += a.correct;
          account(j);
          // Store only the bit mask used to page planned differences for a preview.
          if (j.mode === 'preview') {
            const mask = new Uint8Array(Math.ceil(n / 8)),
              changed = new Set(a.changes.map((e) => key(e.at)));
            for (const [k, e] of b.edits.entries()) if (changed.has(key(e.at))) mask[k >> 3] |= 1 << (k & 7);
            stream.changes.push({ offset: i, mask, count: a.changes.length, n });
          }
        } else if (a.changes.length) {
          if (j.cancelled || j.pauseRequested) continue;
          const holder = { b, s: j.s, dimension: j.dimension, strategy: { estimatedWork: {} } },
            parts = splitJobs(holder, a);
          if (parts.length !== 1) {
            failure(j, 'region_required');
            return;
          }
          const part = parts[0];
          part.requestId = `stream:${digest([j.requestId, j.s.instanceId, j.s.worldSession, i]).slice(0, 52)}`;
          if (!(await drive(j, part))) return;
          delete part.body;
        }
      }
      stream.offset += n;
    }
  } finally {
    j.executing = false;
  }
}
function streamPlanPage(j, section, cursor, limit, binding) {
  const total = section === 'design' ? j.raw.stream.count : j.estimatedChanges;
  if (cursor > total) return err('invalid_cursor');
  const items = [],
    read = (start, n) => (j.b ? streamSlice(j, start, n) : materialize(j.raw, start, n));
  if (section === 'design') {
    const slice = read(cursor, limit);
    for (const e of slice.edits) items.push({ ...e, material: slice.palette[e.paletteIndex] });
  } else {
    let skip = cursor;
    for (const part of j.stream.changes) {
      if (skip >= part.count) {
        skip -= part.count;
        continue;
      }
      const slice = read(part.offset, part.n);
      for (let i = 0; i < part.n && items.length < limit; i++)
        if (part.mask[i >> 3] & (1 << (i & 7))) {
          if (skip) {
            skip--;
            continue;
          }
          const e = slice.edits[i];
          items.push({ ...e, after: slice.palette[e.paletteIndex] });
        }
      if (items.length === limit) break;
    }
  }
  return {
    ...binding,
    total,
    items,
    seed: j.seed,
    offset: j.raw.offset,
    streamed: true,
    evidence: section === 'design' ? 'design' : 'preflight_plan',
    nextCursor: cursor + items.length < total ? cursor + items.length : null,
  };
}

// A named passage must have two reciprocal endpoints. Probe the actual floor,
// headroom and reversible half-block path across the join after all regions settle.
async function verifyInterfaces(j, project) {
  const interfaces = new Map(),
    opposite = { north: 'south', east: 'west', south: 'north', west: 'east' };
  for (const [regionId, r] of project.regions)
    for (const it of r.interfaces) {
      if (!interfaces.has(it.name)) interfaces.set(it.name, []);
      interfaces.get(it.name).push({ ...it, regionId });
    }
  for (const [name, ends] of interfaces) {
    const [a, b] = ends;
    if (
      ends.length !== 2 ||
      a.regionId === b.regionId ||
      (a.facing && b.facing && opposite[a.facing] !== b.facing)
    ) {
      j.conflicts.push({ reason: 'unpaired_interface', target: name });
      continue;
    }
    const clearance = Math.max(2, a.headroom ?? 2, b.headroom ?? 2);
    const lo = {
      x: Math.min(a.at.x, b.at.x) - 1,
      y: Math.min(a.at.y, b.at.y) - 1,
      z: Math.min(a.at.z, b.at.z) - 1,
    };
    const hi = {
      x: Math.max(a.at.x, b.at.x) + 1,
      y: Math.max(a.at.y, b.at.y) + clearance - 1,
      z: Math.max(a.at.z, b.at.z) + 1,
    };
    const snap = await scanRegion(j.s, call, { dimension: j.dimension, from: lo, to: hi });
    if (!snap.ok || snap.known !== snap.count) {
      j.conflicts.push({ reason: snap.error ?? 'unknown_interface', target: name });
      continue;
    }
    for (const end of ends)
      for (let h = 0; h < (end.headroom ?? 2); h++) {
        const { x, y, z } = end.at,
          c = snap.get(x, y + h, z);
        if (!c || c.fluid || (c.collision.length && !c.openCollision))
          j.conflicts.push({ reason: 'interface_headroom', target: name, at: [x, y + h, z] });
      }
    const foot = (v) => [v.at.x, v.at.y, v.at.z];
    const path = checkPaths(snap, foot(a), [{ name, at: foot(b), kind: 'interface' }]);
    j.paths.push(...path.paths);
    j.conflicts.push(...path.issues);
  }
  return interfaces.size;
}
