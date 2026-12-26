import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { createBlueprint, getBlueprint, placeBlueprint } from '../src/blueprints.mjs';
import { uploadBlueprint } from '../src/upload.mjs';
import { harness, air, solid } from '../scripts/harness.mjs';
const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../examples/free-${name}.json`, import.meta.url), 'utf8'));
const program = (...ops) => ({ version: 1, ops });
const put = (use = 'stone', at = [0, 0, 0]) => ({ op: 'put', at, use });
const fixed = { kind: 'fixed', origin: { x: 2, y: 64, z: 3 } };
function compile(program, extra = {}) {
  const r = createBlueprint({ program, ...extra });
  assert.ok(r.ok, JSON.stringify(r));
  return getBlueprint(r.blueprintId, r.revision);
}
const actual = (b, p) => b.palette[b.edits.find((e) => e.at.join() === p.join())?.paletteIndex];

test('F02/F04 exact cabin and bridge samples preserve unique targets, clearance, paths and missing interior', () => {
  for (const [name, count, supports, clearance, targets] of [
    ['cabin', 162, 47, 27, 4],
    ['bridge', 56, 6, 72, 1],
  ]) {
    const { program, checks, constraints } = fixture(name),
      r = createBlueprint({ program, checks, constraints });
    assert.equal(r.estimatedEdits, count);
    assert.equal(r.supportCount, supports);
    assert.equal(r.checks.clearanceCells, clearance);
    assert.equal(r.targets.length, targets);
    assert.equal(r.checks.designRoutes.status, 'connected');
    const b = getBlueprint(r.blueprintId, r.revision);
    assert.equal(new Set(b.edits.map((e) => e.at.join())).size, count);
    if (name === 'bridge') {
      assert.equal(actual(b, [4, 0, 1]), undefined);
      assert.equal(b.design, undefined);
    } else
      for (const suffix of ['_door', '_bed'])
        assert.equal(b.edits.filter((e) => b.palette[e.paletteIndex].block.endsWith(suffix)).length, 2);
  }
});
test('F03/F05 signed positions, gradient and seeded variants, no runtime template dispatch', () => {
  const ops = [
    {
      op: 'box',
      from: [-3, -1, -2],
      to: [3, 2, 4],
      use: { weighted: [{ use: 'gold_block', weight: 2 }, { use: 'stone' }] },
    },
    {
      op: 'line',
      from: [0, -1, -2],
      to: [0, 2, -2],
      replacePlan: true,
      use: { gradient: ['sandstone', 'glass'] },
    },
  ];
  const sample = (seed) =>
    compile(
      { ...program(...ops), seed },
      { brief: { intent: '木屋', observed: ['窗户'], inferred: ['背面不明'] } },
    );
  const a = sample('one'),
    b = sample('one'),
    c = sample('two');
  assert.deepEqual(a.offset, [-3, -1, -2]);
  assert.deepEqual(a.edits, b.edits);
  assert.notDeepEqual(a.edits, c.edits);
  assert.equal(a.edits.length, 196);
  assert.equal(a.design, undefined);
  assert.equal(actual(a, [3, 0, 0]).block, 'minecraft:sandstone');
  assert.equal(actual(a, [3, 3, 0]).block, 'minecraft:glass');
});
test('F04/F06 set operations, transformed metadata, holes, attachments and unpaired blocks', () => {
  const b = compile(
    program(
      { id: 'sphere', op: 'ellipsoid', center: [0, 0, 0], radii: [3, 3, 3], use: 'stone', emit: false },
      { op: 'clip', source: 'sphere', from: [-3, 0, -3], to: [3, 3, 3], emit: false, id: 'dome' },
      { op: 'box', from: [-1, 0, -1], to: [1, 3, 1], use: 'glass', id: 'void', emit: false },
      { op: 'subtract', refs: ['dome', 'void'] },
    ),
  );
  assert.equal(actual(b, [3, 0, 3]), undefined);
  assert.ok(b.edits.length > 20);
  const garden = compile(
    program({
      op: 'extrude',
      points: [
        [0, 0, 0],
        [6, 0, 0],
        [6, 0, 6],
        [0, 0, 6],
      ],
      holes: [
        [
          [2, 0, 2],
          [4, 0, 2],
          [4, 0, 4],
          [2, 0, 4],
        ],
      ],
      vector: [0, 2, 0],
      use: 'stone',
    }),
  );
  assert.equal(garden.edits.length, 120);
  const mirrored = compile(
    program(
      {
        op: 'pair',
        use: 'oak_door',
        at: [0, 0, 0],
        state: { facing: 'east', hinge: 'left' },
        id: 'd',
        emit: false,
        protect: [{ from: [0, 0, 1], to: [0, 1, 1] }],
      },
      { op: 'mirror', source: 'd', axis: 'x' },
      { op: 'attach', at: [1, 0, 0], face: 'east', use: 'wall_torch' },
    ),
    { constraints: { protect: [{ from: [9, 9, 9], to: [10, 10, 10] }] } },
  );
  const world = placeBlueprint(mirrored, { origin: { x: 0, y: 64, z: 0 }, rotation: 90 });
  assert.equal(actual(world, [0, 64, 0]).state.facing, 'north');
  assert.equal(actual(world, [0, 64, 0]).state.hinge, 'right');
  assert.deepEqual(world.attachments[0].support, [0, 64, 0]);
  assert.deepEqual(world.localProtect[0].from, [-1, 64, 0]);
  assert.deepEqual(world.constraints.protect[0].from, [9, 9, 9]);
  assert.equal(createBlueprint({ program: program(put('red_bed')) }).error, 'blueprint_conflict');
  assert.equal(createBlueprint({ program: program(put(), put('glass')) }).error, 'overlapping_edits');
});
test('F08 strict public schemas, four design sources and offline paginated evidence', async () => {
  const h = await harness();
  try {
    const { tools } = await h.client.listTools();
    assert.equal(tools.length, 36);
    for (const invalid of [
      { mode: 'design', program: program({ ...put(), x: 1 }) },
      { mode: 'design', program: program(put('stone', [0, 0.1, 0])) },
      { mode: 'design', program: program(put()), oops: true },
    ])
      assert.equal((await h.tool('build', invalid)).isError, true);
    assert.equal(
      (await h.tool('build', { mode: 'design', brief: '简单小屋' })).structuredContent.error,
      'design_required',
    );
    const a = (await h.tool('build', { mode: 'design', program: program(put(), put('glass', [1, 0, 0])) }))
      .structuredContent;
    assert.equal(a.status, 'designed');
    assert.equal(
      (
        await h.tool('build', {
          mode: 'design',
          blueprintRef: { blueprintId: a.blueprintId, revision: a.revision },
        })
      ).structuredContent.seed,
      a.seed,
    );
    for (const input of [
      { size: [2, 2, 2], components: [{ type: 'column', from: [0, 0, 0], to: [0, 1, 0] }] },
      {
        blueprint: { size: [1, 1, 1], palette: [{ block: 'stone' }], edits: [{ at: [0, 0, 0], paletteIndex: 0 }] },
      },
    ])
      assert.equal((await h.tool('build', { mode: 'design', ...input })).structuredContent.ok, true);
    const page = async (cursor) =>
      (await h.tool('build_report', { reportId: a.reportId, section: 'design', cursor, limit: 1 }))
        .structuredContent;
    const first = await page(0),
      second = await page(first.nextCursor);
    assert.equal(first.total, 2);
    assert.equal(second.nextCursor, null);
    assert.notDeepEqual(first.items, second.items);
    assert.equal(h.requests.length, 0);
  } finally {
    await h.close();
  }
});
test('R03 UTF-8 program upload is read-only, accepts missing and duplicate slices and rejects conflicts', () => {
  const bytes = Buffer.from(JSON.stringify({ program: program({ ...put(), phase: '落地施工' }) })),
    head = { uploadId: randomUUID(), total: 2, sha256: createHash('sha256').update(bytes).digest('hex') };
  const part = (index) => ({
    ...head,
    index,
    data: (index ? bytes.subarray(19) : bytes.subarray(0, 19)).toString('base64'),
  });
  assert.deepEqual(uploadBlueprint(part(1)).missing, [0]);
  assert.deepEqual(uploadBlueprint(part(1)).missing, [0]);
  assert.equal(uploadBlueprint({ ...part(1), data: part(0).data }).error, 'part_conflict');
  const a = uploadBlueprint(part(0));
  assert.equal(a.ok, true);
  assert.equal(a.writePerformed, false);
  assert.equal(a.blueprintId, uploadBlueprint(part(0)).blueprintId);
});

// This in-memory bridge supplies real XYZ-RLE pages, tracks world changes and enforces expected states.
async function game(options = {}) {
  const cells = new Map(),
    jobs = new Map();
  const player = {
    uuid: 'uuid',
    name: 'builder',
    position: [0, 192, 0],
    dimension: 'minecraft:the_nether',
    yaw: 0,
  };
  const h = await harness(({ path, body, defaults }) => {
    if (path === '/v1/capabilities')
      return {
        ...defaults,
        buildFeatures: {
          playerGuard: true,
          perEditExpected: true,
          replaceAtWrites: true,
          selectiveRestore: true,
          taskPages: true,
        },
        permissions: { ...defaults.permissions, observe: !options.denied },
        limits: { maxScanBlocks: 10000, maxFillBlocks: options.max ?? 32768 },
      };
    if (path === '/v1/state') return { ok: true, players: options.player ? [player] : [] };
    if (path === '/v1/world/terrain') {
      const columns = [];
      for (let x = body.from.x; x <= body.to.x; x++)
        for (let z = body.from.z; z <= body.to.z; z++) columns.push({ x, z, topY: 63, surfaceY: 63 });
      return { ok: true, columns };
    }
    if (path === '/v1/world/snapshot') {
      const palette = [],
        runs = [];
      for (let x = body.from.x; x <= body.to.x; x++)
        for (let y = body.from.y; y <= body.to.y; y++)
          for (let z = body.from.z; z <= body.to.z; z++) {
            const c = cells.get(`${x},${y},${z}`) ?? (y <= 63 ? solid : air);
            if (!palette.includes(c)) palette.push(c);
            const id = options.unknown ? -1 : palette.indexOf(c);
            if (runs.at(-1)?.[0] === id) runs.at(-1)[1]++;
            else runs.push([id, 1]);
          }
      return { ok: true, palette, runs, encoding: 'xyz-rle-v1' };
    }
    if (path === '/v1/build') {
      const taskId = randomUUID(),
        changes = [];
      for (const e of body.edits) {
        const k = e.at.join(),
          before = cells.get(k) ?? air,
          target = body.palette[e.paletteIndex];
        assert.equal(body.expectedPalette[e.expectedIndex].block, before.block);
        if (before.block === target.block) continue;
        const after = { ...(target.block === 'minecraft:air' ? air : solid), ...target };
        cells.set(k, after);
        changes.push({ at: e.at, before, after });
      }
      jobs.set(taskId, { changes, count: body.edits.length });
      return { ok: true, status: 'queued', taskId };
    }
    if (path === '/v1/build/undo') {
      const orig = jobs.get(body.taskId),
        taskId = randomUUID(),
        changes = orig.changes.filter(
          (e) => !body.positions || body.positions.some((p) => p.join() === e.at.join()),
        );
      for (const c of changes) cells.set(c.at.join(), c.before);
      jobs.set(taskId, { changes, count: changes.length });
      return { ok: true, status: 'queued', taskId };
    }
    if (path === '/v1/tasks/detail') {
      const changes = jobs.get(body.taskId).changes;
      return {
        ok: true,
        items: changes.slice(body.cursor, body.cursor + body.limit),
        total: changes.length,
        nextCursor: null,
      };
    }
    if (path === '/v1/tasks/get') {
      const { changes, count } = jobs.get(body.taskId);
      return {
        ok: true,
        taskId: body.taskId,
        status: 'completed',
        requested: count,
        changed: changes.length,
        correct: count - changes.length,
        conflicts: options.conflict ? 1 : 0,
        pending: 0,
        failed: 0,
        verifiedPositions: count,
        verificationErrors: 0,
        result: { ok: !options.conflict },
      };
    }
  });
  return { ...h, cells, jobs, run: async (args, name = 'build') => (await h.tool(name, args)).structuredContent };
}
const grass = { ...air, air: false, block: 'minecraft:short_grass' };
test('1.20.1 and 1.20.2 count legacy grass only with the exact replacement permission', async () => {
  const h = await game();
  try {
    h.cells.set('2,64,3', { ...grass, block: 'minecraft:grass' });
    const preview = (id) => h.run({ program: program(put()), placement: { ...fixed, replaceAtWrites: [id] } });
    assert.equal((await preview('minecraft:short_grass')).error, 'preflight_conflict');
    const allowed = await preview('minecraft:grass');
    assert.equal(allowed.status, 'previewed');
    assert.equal(allowed.replaceAtWritesCount, 1);
    assert.equal(h.cells.get('2,64,3').block, 'minecraft:grass');
    assert.equal(h.jobs.size, 0);
  } finally {
    await h.close();
  }
});
test('S01/S02 short grass at planned positions only, strict clearance and no global overwrite', async () => {
  const h = await game();
  try {
    const { program, checks, constraints } = fixture('cabin'),
      raw = compile(program, { checks, constraints });
    const ground = raw.edits.filter((e) => e.at[1] === 0).slice(0, 16);
    for (const {
      at: [x, , z],
    } of ground)
      h.cells.set(`${x + 2},64,${z + 3}`, grass);
    for (const x of [0, 1, 9]) h.cells.set(`${x},64,3`, grass);
    const preview = { program, checks, constraints, placement: { ...fixed, replaceAtWrites: ['short_grass'] } };
    const a = await h.run(preview);
    assert.equal(a.status, 'previewed', JSON.stringify(a));
    assert.equal(a.replaceAtWritesCount, 16);
    assert.equal(a.counts.requested, 162);
    assert.equal(h.jobs.size, 0);
    const [x, , z] = ground[0].at;
    const k = `${x + 2},64,${z + 3}`;
    h.cells.set(k, { ...grass, block: 'minecraft:poppy' });
    const b = await h.run({ ...preview, mode: 'build' });
    assert.equal(b.error, 'preflight_conflict');
    assert.equal(h.jobs.size, 0);
    assert.equal(h.cells.get('1,64,3').block, grass.block);
    h.cells.set(k, grass);
    h.cells.set('5,65,9', grass);
    const c = await h.run(preview);
    assert.equal(c.examples[0].reason, 'clearance_blocked');
  } finally {
    await h.close();
  }
});
test('S04 flying player uses terrain and actual dimension, never writes on ambiguous or fixed stale preview', async () => {
  const h = await game({ player: true });
  try {
    const a = await h.run({ placement: { kind: 'near_player', allowRotations: [90] }, program: program(put()) });
    assert.equal(a.dimension, 'minecraft:the_nether');
    assert.equal(a.origin.y, 64);
    assert.equal(a.rotation, 90);
    const ref = { blueprintId: a.blueprintId, revision: a.revision, previewId: a.previewId };
    assert.equal((await h.run({ mode: 'build', blueprintRef: ref, placement: fixed })).error, 'preview_mismatch');
    h.cells.set([a.origin.x, a.origin.y, a.origin.z].join(), { ...grass, block: 'minecraft:poppy' });
    const b = await h.run({ mode: 'build', blueprintRef: ref });
    assert.equal(b.error, 'preflight_conflict');
    assert.equal(h.jobs.size, 0);
  } finally {
    await h.close();
  }
});
test('R04/R10 stable logical request, short response, permission-bound pages and project undo', async () => {
  const opts = {},
    h = await game(opts);
  try {
    const requestId = randomUUID(),
      args = {
        requestId,
        placement: fixed,
        mode: 'build',
        program: program({ op: 'line', from: [0, 0, 0], to: [4, 0, 0], use: 'stone' }),
      };
    const result = await h.tool('build', args),
      a = result.structuredContent;
    assert.equal(a.status, 'completed', JSON.stringify(a));
    assert.equal(a.counts.changed, 5);
    assert.equal(a.checks.matched, 5);
    assert.equal(h.jobs.size, 1);
    assert.ok(JSON.stringify(a).length < 1500);
    assert.ok(result.content[0].text.length < 1500);
    const b = await h.run({
      ...args,
      waitMs: 123,
      response: 'details',
      placement: { origin: { z: 3, x: 2, y: 64 }, kind: 'fixed' },
    });
    assert.equal(b.taskId, a.taskId);
    assert.equal(h.jobs.size, 1);
    assert.equal((await h.run({ ...args, program: program(put('glass')) })).error, 'request_conflict');
    assert.equal((await h.run({ requestId }, 'request_status')).taskId, a.taskId);
    const r = await h.run({ taskId: a.taskId, section: 'changes', limit: 3 }, 'build_report');
    assert.equal(r.total, 5);
    assert.equal(r.nextCursor, 3);
    opts.denied = true;
    assert.equal((await h.run({ reportId: a.reportId }, 'build_report')).error, 'permission_denied');
    opts.denied = false;
    const undo = await h.run({ taskId: a.taskId }, 'undo_build');
    assert.equal(undo.status, 'completed');
    assert.equal(h.cells.get('2,64,3').block, air.block);
  } finally {
    await h.close();
  }
});
test('R01/R02 atomic groups and region patches reject stale revisions and external changes', async () => {
  const h = await game({ max: 2 });
  try {
    const project = { projectId: randomUUID(), regionId: 'wall' },
      args = {
        mode: 'build',
        placement: fixed,
        project,
        program: program(put(), { op: 'pair', use: 'red_bed', at: [1, 0, 0], facing: 'east' }),
      };
    const first = await h.run(args);
    assert.equal(first.status, 'completed', JSON.stringify(first));
    assert.equal(first.regionRevision, 1);
    assert.deepEqual(
      h.requests.filter((r) => r.path === '/v1/build').map((r) => r.body.edits.length),
      [1, 2],
    );
    const upgrade = {
      ...args,
      mode: 'patch',
      project: { ...project, baseRevision: 1 },
      program: program(put('glass'), args.program.ops[1]),
    };
    const second = await h.run(upgrade);
    assert.equal(second.status, 'completed', JSON.stringify(second));
    assert.equal(second.regionRevision, 2);
    assert.equal((await h.run(upgrade)).error, 'stale_revision');
    h.cells.set('2,64,3', { ...solid, block: 'minecraft:diamond_block' });
    assert.equal(
      (await h.run({ ...args, mode: 'patch', project: { ...project, baseRevision: 2 } })).error,
      'preflight_conflict',
    );
    assert.equal(h.cells.get('2,64,3').block, 'minecraft:diamond_block');
  } finally {
    await h.close();
  }
});
test('R07/R08 no repeated write for matching targets, failed child or unknown coverage never passes', async () => {
  const opts = {},
    h = await game(opts);
  try {
    const args = { mode: 'build', placement: fixed, program: program(put()) };
    h.cells.set('2,64,3', solid);
    let r = await h.run(args);
    assert.equal(r.status, 'completed');
    assert.equal(r.counts.changed, 0);
    assert.equal(h.jobs.size, 0);
    opts.unknown = true;
    r = await h.run(args);
    assert.equal(r.error, 'preflight_conflict');
    assert.equal(h.jobs.size, 0);
    opts.unknown = false;
    opts.conflict = true;
    h.cells.clear();
    r = await h.run(args);
    assert.notEqual(r.status, 'completed');
    assert.equal(r.ok, false);
  } finally {
    await h.close();
  }
});

test('R01 direct indexing, negative extents and final pages do not expand a whole volume', async () => {
  const h = await harness();
  try {
    for (const [ops, count, expected] of [
      [[{ op: 'box', from: [-1, 0, 0], to: [999999, 1, 0], use: 'stone' }], 2000002, [1000000, 1, 0]],
      [
        [
          { op: 'put', id: 'seed', emit: false, at: [-2, 0, -1], use: 'iron_block' },
          { op: 'array', source: 'seed', spacing: [-2, 0, 1], count: 200001 },
        ],
        200001,
        [0, 0, 200000],
      ],
    ]) {
      const a = (await h.tool('build', { mode: 'design', program: program(...ops) })).structuredContent;
      assert.equal(a.streamed, true);
      assert.equal(a.counts.requested, count);
      const page = (await h.tool('build_report', { reportId: a.reportId, section: 'design', cursor: count - 1 }))
        .structuredContent;
      assert.equal(page.items.length, 1);
      assert.deepEqual(page.items[0].at, expected);
      assert.equal(page.nextCursor, null);
    }
    assert.equal(h.requests.length, 0);
  } finally {
    await h.close();
  }
});
test('R01 streamed preview reads every planned target once and retains no giant cell list in summaries', async () => {
  const h = await game();
  try {
    const a = await h.run({
      placement: fixed,
      program: program({ op: 'box', from: [0, 0, 0], to: [46, 45, 46], use: 'stone' }),
    });
    assert.equal(a.status, 'previewed', JSON.stringify(a));
    assert.equal(a.estimatedChanges, 47 * 46 * 47);
    assert.equal(a.streamed, true);
    assert.equal(h.jobs.size, 0);
    const last = await h.run(
      { reportId: a.reportId, section: 'changes', cursor: a.estimatedChanges - 1 },
      'build_report',
    );
    assert.deepEqual(last.items[0].at, [48, 109, 49]);
    assert.equal(last.nextCursor, null);
  } finally {
    await h.close();
  }
});

test('R05 configured manifests retain receipts without credentials and reconcile read-only after a restart', async () => {
  const { mkdtempSync, readdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, resolve } = await import('node:path');
  const old = process.env.MINECRAFT_MCP_PROJECT_DIR,
    dir = mkdtempSync(join(tmpdir(), 'mcp-manifest-test-'));
  process.env.MINECRAFT_MCP_PROJECT_DIR = dir;
  const h = await game();
  try {
    const requestId = randomUUID(),
      args = { requestId, placement: fixed, mode: 'build', program: program(put()) };
    const a = await h.run(args);
    assert.equal(a.status, 'completed');
    assert.equal(a.manifest, 'read_only_after_restart');
    const files = readdirSync(dir);
    assert.equal(files.length, 2);
    for (const file of files) {
      const doc = readFileSync(join(dir, file), 'utf8');
      assert.ok(!/token|endpoint|headers|127\.0\.0\.1/i.test(doc));
    }
    const fresh = await import('../src/free-build.mjs?isolate=' + randomUUID());
    const reconciled = await fresh.freeBuild(args);
    assert.equal(reconciled.error, 'reconciliation_required');
    assert.equal(reconciled.readOnly, true);
    assert.equal(reconciled.lastStatus, 'completed');
    assert.equal(h.jobs.size, 1);
  } finally {
    await h.close();
    if (old === undefined) delete process.env.MINECRAFT_MCP_PROJECT_DIR;
    else process.env.MINECRAFT_MCP_PROJECT_DIR = old;
    if (resolve(dir).startsWith(resolve(tmpdir(), 'mcp-manifest-test-')))
      rmSync(dir, { recursive: true, force: true });
  }
});
test('R02 finalization checks reciprocal interfaces and collision routes across region boundaries', async () => {
  const h = await game();
  try {
    const projectId = randomUUID();
    const a = await h.run({
      mode: 'build',
      placement: fixed,
      program: program(put()),
      project: {
        projectId,
        regionId: 'west',
        interfaces: [{ name: 'passage', at: { x: 2, y: 65, z: 3 }, facing: 'east' }],
      },
    });
    assert.equal(a.status, 'completed');
    const b = await h.run({
      mode: 'build',
      placement: { kind: 'fixed', origin: { x: 3, y: 64, z: 3 } },
      program: program(put()),
      project: {
        projectId,
        regionId: 'east',
        dependsOn: ['west'],
        finalize: true,
        interfaces: [{ name: 'passage', at: { x: 3, y: 65, z: 3 }, facing: 'west' }],
      },
    });
    assert.equal(b.status, 'completed', JSON.stringify(b));
    assert.equal(b.checks.interfaces, 'passed');
    assert.equal(b.finalized, true);
    const routes = await h.run({ reportId: b.reportId, section: 'paths' }, 'build_report');
    assert.equal(routes.items[0].returnable, true);
  } finally {
    await h.close();
  }
});
test('R06 patch removal only uses the exact task and positions the server recorded', async () => {
  const h = await game();
  try {
    const project = { projectId: randomUUID(), regionId: 'row' },
      first = await h.run({
        mode: 'build',
        placement: fixed,
        program: program(put(), put('glass', [1, 0, 0])),
        project,
      });
    assert.equal(first.status, 'completed');
    const patch = await h.run({
      mode: 'patch',
      program: program(put()),
      project: { ...project, baseRevision: 1 },
    });
    assert.equal(patch.status, 'completed', JSON.stringify(patch));
    assert.deepEqual(h.requests.find((q) => q.path === '/v1/build/undo').body.positions, [[3, 64, 3]]);
    assert.equal(h.cells.get('3,64,3').block, 'minecraft:air');
  } finally {
    await h.close();
  }
});

test('R06 multi-revision deletion fails closed and does not issue a third build', async () => {
  const h = await game();
  try {
    const project = { projectId: randomUUID(), regionId: 'chain' };
    const first = await h.run({ mode: 'build', placement: fixed, project, program: program(put()) });
    assert.equal(first.status, 'completed');
    const second = await h.run({
      mode: 'patch',
      placement: fixed,
      project: { ...project, baseRevision: 1 },
      program: program(put('glass')),
    });
    assert.equal(second.status, 'completed');
    const before = h.requests.filter((q) => q.path === '/v1/build').length;
    const third = await h.run({
      mode: 'patch',
      placement: fixed,
      project: { ...project, baseRevision: 2 },
      blueprint: { size: [2, 1, 1], palette: [{ block: 'stone' }], edits: [{ at: [1, 0, 0], paletteIndex: 0 }] },
    });
    assert.equal(third.error, 'preflight_conflict');
    assert.equal(third.status, 'needs_decision');
    assert.ok(third.examples.some((x) => x.reason === 'multi_revision_restore_requires_explicit_history'));
    assert.equal(h.requests.filter((q) => q.path === '/v1/build').length, before);
    assert.equal(h.requests.filter((q) => q.path === '/v1/build/undo').length, 0);
    assert.equal(h.cells.get('2,64,3').block, 'minecraft:glass');
  } finally {
    await h.close();
  }
});

test('R10 conflict report paginates 132 authoritative issues', async () => {
  let requestLog;
  const h = await harness(({ path, body, defaults, requests }) => {
    requestLog = requests;
    const issues = Array.from({ length: 132 }, (_, i) => ({ at: [i, 64, 0], reason: 'occupied' }));
    if (path === '/v1/capabilities')
      return { ...defaults, buildFeatures: { taskPages: true }, operations: ['build', 'snapshot', 'terrain'] };
    if (path === '/v1/state') return { ok: true, players: [] };
    if (path === '/v1/world/snapshot')
      return {
        ok: true,
        encoding: 'xyz-rle-v1',
        palette: [air],
        runs: [[0, (body.to.x - body.from.x + 1) * (body.to.y - body.from.y + 1) * (body.to.z - body.from.z + 1)]],
      };
    if (path === '/v1/build') return { ok: true, status: 'queued', taskId: 'game-conflict-task' };
    if (path === '/v1/tasks/get')
      return {
        ok: true,
        taskId: body.taskId,
        status: 'failed',
        requested: 132,
        changed: 0,
        correct: 0,
        conflicts: 132,
        failed: 0,
        pending: 0,
        issueCount: 132,
        issues: issues.slice(0, 100),
        result: { ok: false },
      };
    if (path === '/v1/tasks/detail') {
      requests.detailCalls = (requests.detailCalls ?? 0) + 1;
      return {
        ok: true,
        taskId: body.taskId,
        section: body.section,
        items: issues.slice(body.cursor, body.cursor + body.limit),
        total: 132,
        nextCursor: null,
        worldSession: defaults.worldSession,
        dimension: body.dimension,
      };
    }
  });
  try {
    const result = await h.tool('build', {
      mode: 'build',
      placement: fixed,
      program: program({ op: 'line', from: [0, 0, 0], to: [131, 0, 0], use: 'stone' }),
    });
    const task = result.structuredContent;
    assert.equal(task.counts.conflicts, 132, JSON.stringify(task));
    const report = (
      await h.tool('build_report', { taskId: task.taskId, section: 'conflicts', cursor: 93, limit: 39 })
    ).structuredContent;
    assert.equal(report.total, 132);
    assert.equal(report.items.length, 39);
    assert.equal(report.nextCursor, null);
    assert.equal(requestLog.detailCalls, 1);
    assert.equal(report.items[0].at[0], 93);
    assert.equal(report.items.at(-1).at[0], 131);
    const detail = requestLog.find((q) => q.path === '/v1/tasks/detail');
    assert.equal(detail.body.section, 'conflicts');
    assert.equal(detail.body.cursor, 93);
    assert.equal(detail.body.limit, 39);
  } finally {
    await h.close();
  }
});

test('R02 patch without repeated protection keeps the original protected cell blocked', async () => {
  const h = await game();
  try {
    const project = { projectId: randomUUID(), regionId: 'guard' };
    const first = await h.run({
      mode: 'build',
      placement: { ...fixed, protect: [{ from: [3, 64, 3], to: [3, 64, 3] }] },
      project,
      program: program(put()),
    });
    assert.equal(first.status, 'completed', JSON.stringify(first));
    const patch = await h.run({
      mode: 'patch',
      placement: fixed,
      project: { ...project, baseRevision: 1 },
      program: program(put(), put('glass', [1, 0, 0])),
    });
    assert.equal(patch.error, 'preflight_conflict');
    assert.equal(patch.examples[0].reason, 'protected_area');
    assert.equal(h.jobs.size, 1);
    assert.equal(h.cells.has('3,64,3'), false);
  } finally {
    await h.close();
  }
});

test('R02 inherited world bounds reject implicit and explicit expansion before writing', async () => {
  const h = await game();
  try {
    const project = { projectId: randomUUID(), regionId: 'bounded' };
    const bounds = { from: [2, 64, 3], to: [2, 64, 3] };
    const first = await h.run({
      mode: 'build',
      placement: fixed,
      project: { ...project, bounds },
      program: program(put()),
    });
    assert.equal(first.status, 'completed', JSON.stringify(first));
    const patch = {
      mode: 'patch',
      placement: fixed,
      project: { ...project, baseRevision: 1 },
      program: program(put(), put('glass', [1, 0, 0])),
    };
    assert.equal((await h.run(patch)).error, 'outside_region');
    const widened = { ...patch.project, bounds: { from: bounds.from, to: [3, 64, 3] } };
    assert.equal((await h.run({ ...patch, project: widened })).error, 'patch_bounds_changed');
    assert.equal(h.jobs.size, 1);
    assert.equal(h.cells.has('3,64,3'), false);
  } finally {
    await h.close();
  }
});
