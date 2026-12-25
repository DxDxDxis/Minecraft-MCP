// Only connects to the isolated v030 test pair, never to the normal game ports.
// Usage: node scripts/verify-solo030.mjs fabric [--build]   (or neoforge)
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const loader = process.argv[2];
assert.ok(['fabric','neoforge'].includes(loader));
const fabric = loader === 'fabric';
const port = fabric ? 19886 : 19887;
const world = fabric ? 'testFab030' : 'testNeo030';
const name = fabric ? 'MotionFabric' : 'MotionNeo';
const version = '0.3.0', dimension = 'minecraft:overworld';
const path = rel => new URL(rel, import.meta.url);
const game = `../../.testing/v030-client/${loader}/`;
const output = '../examples/v030-client/';
const jar = `minecraft-mcp-${loader}-1.21.1-${version}.jar`;
const sha = async rel => createHash('sha256').update(await readFile(path(rel))).digest('hex');
assert.equal((await readFile(path(game+'.isolated-v030'),'utf8')).trim(), world);
const metadata = gunzipSync(await readFile(path(`${game}saves/${world}/level.dat`)));
assert.ok(metadata.includes(Buffer.from('randomTickSpeed\x00\x010')) && metadata.includes('minecraft:flat'));
assert.ok(metadata.includes(Buffer.from('doMobSpawning\x00\x05false')));
const config = await readFile(path(game+'config/minecraft-mcp.properties'),'utf8');
assert.match(config,/^validation\.fixture=v030\r?$/m);
assert.match(config,/^motion\.adaptive=true\r?$/m);
const jarSha256 = await sha(game+'mods/'+jar);
assert.equal(jarSha256,await sha(`../../${loader}/build/libs/${jar}`));
process.env.MINECRAFT_MCP_BRIDGE_URLS = [port,port-20].map(p=>`http://127.0.0.1:${p}`).join(',');
delete process.env.MINECRAFT_MCP_TOKEN;
delete process.env.MINECRAFT_MCP_PROJECT_DIR;
const { createMcpServer } = await import('../src/index.mjs');
const server = createMcpServer(), client = new Client({name:'solo-030-validation',version});
const [a,b] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(a),client.connect(b)]);
const request = async (name,args={}) => {
  const result = await client.callTool({name:'minecraft_'+name,arguments:args});
  if (result.isError || !result.structuredContent?.ok) throw Error(JSON.stringify(result.structuredContent??result.content).slice(0,3000));
  return result;
};
const call = async (...args) => (await request(...args)).structuredContent;
async function run() {
  const {instances} = await call('instances');
  const s = instances.find(i=>i.side==='server'), c = instances.find(i=>i.side==='client');
  assert.equal(instances.filter(i=>i.online).length,2);
  assert.equal(s.endpoint,'http://127.0.0.1:'+port);
  assert.equal(c.endpoint,'http://127.0.0.1:'+(port-20));
  assert.equal(s.world, world); assert.equal(s.minecraftVersion,'1.21.1'); assert.equal(s.players,1);
  for (const i of [s,c]) {
    assert.equal(i.loader,loader); assert.equal(i.capabilities.modVersion,version);
    assert.equal(i.capabilities.protocolVersion,'2'); assert.equal(i.worldSession,s.worldSession);
  }
  assert.ok(c.paired && c.capabilities.capture.available); assert.equal(c.dimension,dimension);
  const {instanceId,worldSession,loaderVersion,minecraftVersion} = s;
  const guard = async () => {
    const state = await call('state',{instanceId,dimension});
    assert.equal(state.players.length,1); assert.equal(state.players[0].name,name);
    assert.equal(state.players[0].dimension,dimension);
    const server = await call('capabilities',{instanceId});
    assert.equal(server.worldSession,worldSession); assert.equal(server.world,world);
    return state.players[0];
  };
  const player = await guard();
  const caps = async () => (await call('capabilities',{instanceId:c.instanceId})).motion;
  const design = JSON.parse(await readFile(path('../examples/free-cabin.json'),'utf8'));
  const preview = await call('build',{...design,mode:'preview',requestId:undefined});
  assert.equal(preview.instanceId,instanceId); assert.equal(preview.worldSession,worldSession);
  assert.equal(preview.dimension,dimension); assert.equal(preview.status,'previewed');
  assert.equal(preview.writePerformed,false); assert.equal(preview.counts.requested,162);
  assert.equal(preview.supportCount,47); assert.equal(preview.clearanceCells,27);
  assert.equal(preview.estimatedChanges,162); assert.equal(preview.counts.conflicts,0);
  const {origin,rotation,blueprintId,revision,previewId} = preview;
  const {x,y,z} = origin;
  assert.equal(y,-60); assert.ok(Math.max(Math.abs(x),Math.abs(z))<=60);
  console.log(loader,world,loaderVersion,'preview',origin,rotation);
  if(!process.argv.includes('--build'))return;
  await mkdir(path(output),{recursive:true});
  const file = label => path(`${output}${loader}-${label}`);
  const area = {instanceId,dimension,from:{x:x-1,y:y-1,z:z-1},to:{x:x+7,y:y+5,z:z+7}};
  const scan = async () => (await call('scan_blocks',area)).blocks;
  const initial = await scan(); assert.equal(initial.length,567);
  assert.ok(initial.every(b=>b.position[1]===y-1 ? b.block==='minecraft:grass_block' : b.block==='minecraft:air'));
  await guard();
  const before = await caps(), started = Date.now();
  const build = await call('build',{mode:'build',requestId:randomUUID(),blueprintRef:{blueprintId,revision,previewId},waitMs:30000});
  const elapsed = Date.now()-started;
  const report = section => call('build_report',{reportId:build.reportId,section,limit:500});
  console.log(loader,'build',build.status,build.counts,build.checks);
  assert.equal(build.status,'completed');
  let evidence, undo;
  try {
    assert.equal(build.counts.changed,162);
    for(const kind of ['blocks','supports','clearance','paths'])assert.equal(build.checks[kind],'passed');
    const planned = (await report('design')).items, routes = (await report('paths')).items;
    assert.equal(routes.length,5); assert.ok(routes.every(r=>r.reachable && r.returnable)); assert.equal(planned.length,162);
    const real = await scan();
    const targets = new Map(planned.map(e=>[e.at.join(','),e.material]));
    assert.equal(targets.size,162);
    for (const [i,v] of real.entries()) {
      const spec = targets.get(v.position.join(','));
      if (!spec) assert.deepEqual(v,initial[i]);
      else {
        assert.equal(v.block,spec.block);
        for (const [k,value] of Object.entries(spec.state??{})) assert.ok(v.state.includes(`${k}=${value}`),v.state);
      }
    }
    const paused = await caps();
    // The cabin has a square 7x7 bounding box. Rotate both camera poses with its front door.
    const camera = (dx,dy,dz,yaw,pitch) => {
      const a = rotation*Math.PI/180;
      return {x:x+3.5+dx*Math.cos(a)-dz*Math.sin(a),y:y+dy,z:z+3.5+dx*Math.sin(a)+dz*Math.cos(a),yaw:yaw+rotation,pitch};
    };
    const views=[camera(6.6,6.8,10.9,149,22),camera(0,2.55,1.15,180,13)];
    const shots = await request('capture_views',{instanceId,clientInstanceId:c.instanceId,dimension,views});
    const images = shots.content.filter(d=>d.type==='image'); assert.equal(images.length,2);
    for (const [i,image] of images.entries()) await writeFile(file(['front.png','interior.png'][i]),Buffer.from(image.data,'base64'));
    const settled = await caps(); assert.equal(settled.active,0); assert.equal(settled.received-before.received,162); assert.equal(settled.meshReady,true);
    const afterCapture = await guard(); assert.deepEqual(afterCapture.position,player.position);
    evidence = {loader,loaderVersion,minecraftVersion,modVersion:version,jarSha256,world,worldSession,paired:true,
      serverInstance:instanceId,clientInstance:c.instanceId,player:name,position:player.position,afterCamera:afterCapture.position,
      dimension,randomTickSpeed:0,doMobSpawning:false,configExtensionPreserved:true,capture:c.capabilities.capture,preview,build,routes,independentScan:{cells:initial.length,targetsMatched:targets.size,untouched:initial.length-targets.size},
      timing:{sdkBuildMs:elapsed,firstMotionDrawFromBuildMs:before.firstDrawMs===0&&settled.firstDrawMs>=started?settled.firstDrawMs-started:null,
        scope:'One isolated SDK call using an approved preview. Draw is a client render hook, not display presentation time or host request time.',report:(await report('timing')).items},
      motion:{before,afterBuild:paused,settled},cameras:shots.structuredContent.views};
  } finally {
    await guard();
    undo = await call('undo_build',{instanceId,requestId:randomUUID(),taskId:build.taskId,waitMs:30000});
  }
  console.log(loader,'undo',undo.status,undo.counts);
  assert.equal(undo.status,'completed'); assert.equal(undo.counts.changed,162);
  const restored = await scan(); assert.deepEqual(restored,initial);
  for(let i=0;i<40 && (await caps()).active;i++)await delay(100);
  const afterUndo=await caps(); assert.equal(afterUndo.active,0); assert.equal(afterUndo.received-before.received,324);
  evidence.motion.afterUndo=afterUndo;
  const result = {...evidence,undo,restoredCells:restored.length};
  await writeFile(file('validation.json'),JSON.stringify(result,null,2)+'\n');
}
try { await run(); } finally { await client.close(); await server.close(); }
