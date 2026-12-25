import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlueprint, getBlueprint } from '../src/blueprints.mjs';
test('F06 wrapper metadata preserves nested protection and rejects conflicting named targets', () => {
  const base = {
    size: [2, 2, 1],
    palette: [{ block: 'stone' }],
    edits: [{ at: [0, 0, 0], paletteIndex: 0 }],
    constraints: {
      keepClear: [{ from: [1, 0, 0], to: [1, 0, 0] }],
      preserve: [{ from: [1, 0, 0], to: [1, 0, 0] }],
      protect: [{ from: [1, 0, 0], to: [1, 0, 0] }],
    },
    checks: { visual: true, targets: [{ name: 'entry', at: [1, 0, 0] }] },
  };
  for (const extra of [
    { brief: 'keep' },
    { checks: { visual: true } },
    { constraints: { keepClear: [{ from: [1, 0, 0], to: [1, 0, 0] }] } },
  ]) {
    const r = createBlueprint({ blueprint: base, ...extra });
    assert.equal(r.ok, true, JSON.stringify(r));
    const b = getBlueprint(r.blueprintId, r.revision);
    assert.equal(b.keepClear.length, 1);
    assert.equal(b.preserve.length, 1);
    assert.equal(b.localProtect?.length ?? 0, 0);
    assert.equal(b.constraints.keepClear.length, 1);
    assert.equal(b.checks.visual, true);
    assert.equal(b.targets.length, 1);
  }
  const conflict = createBlueprint({ blueprint: base, checks: { targets: [{ name: 'entry', at: [0, 0, 0] }] } });
  assert.equal(conflict.error, 'metadata_conflict');
});

test('F06 local anchors follow transformed source geometry while world protection stays fixed', () => {
  const r = createBlueprint({
    program: {
      version: 1,
      ops: [
        { id: 'w', op: 'put', at: [1, 0, 0], use: 'stone', emit: false, anchors: { end: [1, 0, 0] } },
        { id: 'm', op: 'rotate', rotation: 90, source: 'w' },
      ],
    },
  });
  assert.equal(r.ok, true);
  const b = getBlueprint(r.blueprintId, r.revision);
  assert.deepEqual(b.anchors.end, b.edits[0].at);
});

test('F06 top-level anchors normalize with the compiled minimum corner', () => {
  const r = createBlueprint({
    program: { version: 1, anchors: { start: [2, 0, 0] }, ops: [{ op: 'put', at: [2, 0, 0], use: 'stone' }] },
  });
  assert.equal(r.ok, true);
  const b = getBlueprint(r.blueprintId, r.revision);
  assert.deepEqual(b.anchors.start, [0, 0, 0]);
});
