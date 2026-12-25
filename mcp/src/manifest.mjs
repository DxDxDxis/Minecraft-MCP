import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';

// The directory is an operator setting. Program data never supplies a path, URL
// or secret. Snapshot files are for read-only reconciliation after a restart.
const root = () => (process.env.MINECRAFT_MCP_PROJECT_DIR ? resolve(process.env.MINECRAFT_MCP_PROJECT_DIR) : null);
const hash = (id) => createHash('sha256').update(id).digest('hex');
const name = (dir, type, id) => join(dir, `${type}-${hash(id)}.json`);
function replace(path, value) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
  } catch (e) {
    try {
      unlinkSync(tmp);
    } catch {}
    throw e;
  }
}
export function saveManifest(job) {
  const dir = root();
  if (!dir || !job.requestId || !job.s || !['build', 'patch', 'undo'].includes(job.mode)) return;
  const { s, b, project } = job;
  const snapshot = {
    format: 1,
    taskId: job.taskId,
    requestId: job.requestId,
    signature: job.signature,
    recordedAt: new Date().toISOString(),
    status: job.status,
    instanceId: s.instanceId,
    worldSession: s.worldSession,
    dimension: job.dimension,
    blueprintId: job.blueprintId,
    revision: job.revision,
    seed: job.seed,
    origin: b?.origin,
    rotation: b?.rotation,
    mirror: b?.mirror,
    bounds: job.bounds,
    projectId: project?.projectId,
    regionId: project?.regionId,
    regionRevision: job.regionRevision,
    baseRevision: project?.baseRevision,
    dependsOn: project?.dependsOn,
    counts: job.counts,
    checks: job.checks,
    history: job.history,
    children: job.children.map((c) => ({
      requestId: c.requestId,
      taskId: c.taskId,
      undo: !!c.undo,
      status: c.result?.status,
      changed: c.result?.changed,
      verified: c.result?.verifiedPositions,
      history: c.result?.undo,
    })),
    pendingRequest: job.active?.requestId,
  };
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    // One canonical document per request. The task index only identifies that document.
    replace(name(dir, 'receipt', job.requestId), snapshot);
    replace(name(dir, 'task', job.taskId), { requestId: job.requestId });
    job.manifest = 'read_only_after_restart';
  } catch {
    job.manifest = 'unavailable';
  }
}
export function readManifest({ taskId, requestId }) {
  const dir = root();
  if (!dir || (!taskId && !requestId)) return;
  try {
    const id = taskId ? JSON.parse(readFileSync(name(dir, 'task', taskId), 'utf8')).requestId : requestId;
    const doc = JSON.parse(readFileSync(name(dir, 'receipt', id), 'utf8'));
    if (
      doc.format !== 1 ||
      doc.requestId !== id ||
      (taskId && doc.taskId !== taskId) ||
      !Array.isArray(doc.children)
    )
      return { invalid: true };
    return doc;
  } catch (e) {
    return e.code === 'ENOENT' ? undefined : { invalid: true };
  }
}
