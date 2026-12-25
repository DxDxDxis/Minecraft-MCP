// Standalone comparison against the archived, original loader binaries in .testing.
// No caller-provided endpoint is accepted. All worlds are freshly created and disposable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const testing=path.join(root,'.testing');
const saved=new URL('../examples/compare-build.json',import.meta.url);
if(!process.argv.includes('--isolated-servers')) throw Error('Use --isolated-servers to start four fresh local dedicated servers, two at a time.');
const java=process.env.MCP_BENCH_JAVA??path.join(os.tmpdir(),'minecraft-mcp-jdk21','bin','java.exe');
assert.ok(fs.existsSync(java),'Set MCP_BENCH_JAVA to a Java 21 executable.');
const dimension='minecraft:overworld';
const seed=84349;
const coord=(x,y,z)=>({x:x-12,y:y+45,z:z-10});
const xyz=({x,y,z})=>[x,y,z];
const palette=['stone_bricks','spruce_planks','bricks','glass','dark_oak_planks','birch_planks','stripped_oak_log','sea_lantern']
  .map(block=>({block:`minecraft:${block}`}));
const edits=[],legacy=[],targets=new Map(),materials={};
function box(index,x,y,z,x2=x,y2=y,z2=z) {
  const from=coord(x,y,z),to=coord(x2,y2,z2),block=palette[index].block;
  const count=(x2-x+1)*(y2-y+1)*(z2-z+1);
  const body=count===1?{dimension,...from,block}:{dimension,from,to,block};
  legacy.push({path:count===1?'/v1/world/set_block':'/v1/world/fill',body,count});
  materials[block]=(materials[block]??0)+count;
  for(let a=x;a<=x2;a++) for(let b=y;b<=y2;b++) for(let c=z;c<=z2;c++) {
    const at=xyz(coord(a,b,c));
    assert.ok(!targets.has(at.join()),`Overlapping fixture position ${at}`);
    targets.set(at.join(),block);
    edits.push({at,paletteIndex:index,phase:'frame'});
  }
}
// Four floors with two open doorways on each level, internal partitions, posts, inset
// glazing and eleven separate ceiling lamps per floor. The final full slab is the roof.
for(let y=0;y<24;y+=6) {
  box(y===0?0:1,0,y,0,24,y,19);
  for(const z of [0,19]) {
    box(2,0,y+1,z,10,y+2,z);box(2,13,y+1,z,24,y+2,z);
    box(3,0,y+3,z,24,y+4,z);box(4,0,y+5,z,24,y+5,z);
  }
  for(const x of [0,24]) {
    box(2,x,y+1,1,x,y+2,18);box(3,x,y+3,1,x,y+4,18);box(4,x,y+5,1,x,y+5,18);
  }
  for(const x of [6,18]) {
    box(5,x,y+1,1,x,y+2,8);box(5,x,y+1,11,x,y+2,18);box(5,x,y+3,1,x,y+5,18);
  }
  for(const x of [9,15]) for(const z of [6,13]) box(6,x,y+1,z,x,y+5,z);
  for(const x of [3,12,21]) for(const z of [4,10,15]) box(7,x,y+5,z);
  for(const x of [8,16]) box(7,x,y+5,10);
}
box(0,0,24,0,24,24,19);
assert.equal(targets.size,5000);
const fixture={from:coord(0,0,0),to:coord(24,24,19),volume:12500,targets:targets.size,materials,
  legacyFills:legacy.filter(q=>q.count>1).length,legacySingles:legacy.filter(q=>q.count===1).length,
  newBatch:1,geometry:'Four levels, five slabs, glazed perimeter, door openings, two partitions, four posts and eleven lamps per level.'};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const round=n=>Math.round(n*1000)/1000;
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const now=()=>performance.now();
const runRoot=fs.mkdtempSync(path.join(testing,'compare-'));
const report={startedAt:new Date().toISOString(),runtime:{node:process.version,platform:os.platform(),cpu:os.cpus()[0]?.model},
  environment:{minecraft:'1.21.1',world:'new superflat per version, same seed and full-volume initialization checks',seed,
    players:0,viewDistance:4,simulationDistance:3,jvm:['-Xms256m','-Xmx1350m','-XX:ActiveProcessorCount=4']},
  method:{scope:'Direct loopback HTTP to real loaded mods, no MCP discovery, model, UI, synthetic probes or rendering.',
    comparison:'Client monotonic elapsed until changed == 5000 is acknowledged, plus separate task completion and full-volume verification timings.',
    old:'Serial non-overlapping cuboids and single placements. First acknowledgement covers the first 500-cell slab.',
    current:'One 5000-position task, polled every 15 ms after each response. Internal server task timings reported separately.',
    independentCheck:'Both versions use the same legacy scan endpoint for five non-overlapping 2500-cell slices. Compare every block ID, coordinates and exact state strings across versions.',
    measuredRounds:3,warmups:1,alternatingOrder:true},fixture,loaders:[]};
const running=new Set();
async function portFree(port) {
  const server=createServer();
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  await new Promise(resolve=>server.close(resolve));
}
const read=filename=>fs.readFileSync(filename,'utf8');
async function launch(loader,version,port,gamePort) {
  const fabric=loader==='fabric',modern=version==='0.2.0';
  const src=path.join(testing,loader),dir=path.join(runRoot,`${loader}-${version}`);
  const jar=`minecraft-mcp-${loader}-1.21.1-${version}.jar`;
  const source=path.join(testing,modern?`qa-${loader}`:loader,'mods',jar);
  const eula=path.join(src,'eula.txt');
  assert.match(read(eula),/^eula=true\s*$/m,'This test requires the local test server’s existing EULA acceptance.');
  await Promise.all([portFree(port),portFree(gamePort)]);
  for(const sub of ['config','mods']) fs.mkdirSync(path.join(dir,sub),{recursive:true});
  for(const sub of fabric?['libraries','versions']:['libraries']) {
    fs.symlinkSync(path.join(src,sub),path.join(dir,sub),process.platform==='win32'?'junction':'dir');
  }
  if(fabric) {
    fs.cpSync(path.join(src,'.fabric'),path.join(dir,'.fabric'),{recursive:true});
    for(const file of ['fabric-server-launch.jar','mods/fabric-api-0.116.1+1.21.1.jar']) fs.copyFileSync(path.join(src,file),path.join(dir,file));
  }
  fs.copyFileSync(eula,path.join(dir,'eula.txt'));
  fs.copyFileSync(source,path.join(dir,'mods',jar));
  const world=`comparison-${randomUUID().slice(0,12)}`,token=randomUUID();
  fs.writeFileSync(path.join(dir,'server.properties'),[
    'server-ip=127.0.0.1',`server-port=${gamePort}`,`level-name=${world}`,'level-type=minecraft\\:flat',`level-seed=${seed}`,
    'spawn-protection=0','view-distance=4','simulation-distance=3','pause-when-empty-seconds=-1','online-mode=false',
    'gamemode=creative','allow-flight=true','sync-chunk-writes=false','white-list=true','enforce-whitelist=true','',
  ].join('\n'));
  fs.writeFileSync(path.join(dir,'config','minecraft-mcp.properties'),[
    `network.serverPort=${port}`,'permissions.observe=true','permissions.world=true','permissions.automation=true',
    'permissions.command=false','limits.maxScanBlocks=10000','limits.fillBlocksPerTick=2048',
    'limits.synchronousFillBlocks=4096','build.adaptive=true','build.tickBudgetMs=7',`security.token=${token}`,'',
  ].join('\n'));
  const args=fabric?['-jar','fabric-server-launch.jar']:['@libraries/net/neoforged/neoforge/21.1.268/win_args.txt'];
  const log=fs.createWriteStream(path.join(dir,'console.log'));
  const child=spawn(java,['-Djdk.net.unixdomain.tmpdir='+path.join(dir,'unavailable','socket'),...report.environment.jvm,...args,'nogui'],{
    cwd:dir,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,MINECRAFT_MCP_TOKEN:token,MINECRAFT_MCP_PORT:String(port),
      MINECRAFT_MCP_PERMISSIONS:'observe,world,automation',MINECRAFT_MCP_HOME:path.join(dir,'registry')},
  });
  child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
  const exit=new Promise(resolve=>child.once('close',code=>{log.end();resolve(code);}));
  const server={loader,version,port,modern,child,exit,dir,token,world,requests:0};
  running.add(server);
  let health;
  for(let n=0;n<600;n++) {
    if(child.exitCode!==null) throw Error(`${loader} ${version} exited: ${read(path.join(dir,'console.log')).slice(-2400)}`);
    try {health=await http(server,'/health');} catch {await delay(300);continue;}
    if(health?.ok) break;
    await delay(300);
  }
  assert.ok(health?.ok,`Timeout starting ${loader} ${version}`);
  assert.equal(health.world,world);assert.equal(health.loader,loader);assert.equal(health.side,'server');assert.equal(health.players,0);
  const capabilities=await http(server,'/v1/capabilities');
  assert.equal(capabilities.instanceId,health.instanceId);assert.equal(capabilities.protocolVersion,modern?'2':'1');
  assert.equal(capabilities.permissions.world,true);assert.equal(capabilities.permissions.observe,true);
  if(modern) assert.ok(capabilities.worldSession && capabilities.operations.includes('build'));
  server.instanceId=health.instanceId;server.worldSession=capabilities.worldSession;
  server.evidence={version,loaderVersion:health.loaderVersion,jar,artifactBytes:fs.statSync(source).size,
    artifactSha256:digest(fs.readFileSync(path.join(dir,'mods',jar))),protocol:capabilities.protocolVersion,
    ...(modern?{limits:capabilities.limits}:{}),runs:[]};
  console.log(`${loader} ${version} ready, bridge ${port}, world ${world}`);
  return server;
}
async function shutdown(s) {
  if(s.stopping) return s.stopping;
  s.stopping=(async()=>{
    if(s.child.exitCode===null && s.child.stdin.writable) s.child.stdin.write('stop\n');
    const code=await s.exit;
    running.delete(s);
    console.log(`${s.loader} ${s.version} stopped with exit ${code}`);
    if(s.evidence) s.evidence.exitCode=code;
    return code;
  })();
  return s.stopping;
}
async function shutdownAll() {await Promise.all([...running].map(shutdown));}
for(const event of ['SIGINT','SIGTERM']) process.once(event,()=>{void shutdownAll().finally(()=>process.exit(130));});

async function http(server,route,body) {
  const args=body?{...body}:undefined;
  if(args&&server.modern) {
    args.expectedInstanceId=server.instanceId;args.expectedWorldSession=server.worldSession;
    if(args.dimension) args.expectedDimension=args.dimension;
    if(['/v1/build','/v1/world/fill','/v1/world/set_block'].includes(route)) args.requestId=randomUUID();
  }
  const data=args?JSON.stringify(args):undefined;
  server.requests++;
  server.bodyBytes=(server.bodyBytes??0)+(data?Buffer.byteLength(data):0);
  const response=await fetch(`http://127.0.0.1:${server.port}${route}`,{method:data?'POST':'GET',
    headers:{'X-Minecraft-MCP-Token':server.token,'Content-Type':'application/json'},body:data,signal:AbortSignal.timeout(data?20000:5000)});
  const value=await response.json();
  if(!response.ok||value.ok===false) throw Error(`${route} ${JSON.stringify(value).slice(0,800)}`);
  return value;
}

async function inspect(s,built) {
  const start=now(),requests=s.requests,states=new Map();
  let mismatches=0,air=0;
  for(let y=0;y<25;y+=5) {
    const q={from:coord(0,y,0),to:coord(24,y+4,19),dimension,maxBlocks:2500};
    const scan=await http(s,'/v1/world/scan',q);
    assert.equal(scan.blocks.length,2500);
    for(const {position,block,state} of scan.blocks) {
      const [x,b,z]=position,key=position.join();
      assert.ok(x>=-12&&x<=12&&b>=45+y&&b<=49+y&&z>=-10&&z<=9&&!states.has(key));
      const expected=(built&&targets.get(key))||'minecraft:air';
      if(block!==expected) mismatches++;
      if(block==='minecraft:air') air++;
      states.set(key,[block,state]);
    }
  }
  assert.equal(states.size,fixture.volume);assert.equal(mismatches,0);
  const stateDigest=digest(JSON.stringify([...states].sort(([a],[b])=>a<b?-1:a>b?1:0)));
  return {known:states.size,air,nonAir:states.size-air,mismatches,stateDigest,requests:s.requests-requests,ms:round(now()-start)};
}
async function reset(s) {
  for(let y=0;y<25;y+=5) {
    const body={from:coord(0,y,0),to:coord(24,y+4,19),dimension,block:'minecraft:air'};
    await http(s,'/v1/world/fill',body);
    await delay(90);
  }
  await delay(200);
}
async function measure(s,index) {
  const health=await http(s,'/health');
  assert.equal(health.world,s.world);assert.equal(health.instanceId,s.instanceId);assert.equal(health.players,0);
  const initial=await inspect(s,false);
  const startRequests=s.requests,startBytes=s.bodyBytes,start=now();
  let firstAckMs,allWritesAckMs,changed=0,statusPolls=0,serverTiming=null;
  if(!s.modern) {
    for(const operation of legacy) {
      const receipt=await http(s,operation.path,operation.body);
      assert.equal(Number(receipt.changed),operation.count);
      changed+=operation.count;
      firstAckMs??=now()-start;
    }
    allWritesAckMs=now()-start;
  } else {
    let job=await http(s,'/v1/build',{dimension,palette,edits});
    assert.ok(job.taskId);
    for(;;) {
      if(job.changed>0) firstAckMs??=now()-start;
      if(job.changed===5000) allWritesAckMs??=now()-start;
      if(!['queued','running'].includes(job.status)) break;
      if(now()-start>30000) throw Error(`Build timeout: ${JSON.stringify(job).slice(0,500)}`);
      await delay(15);job=await http(s,'/v1/tasks/get',{taskId:job.taskId});statusPolls++;
    }
    assert.equal(job.status,'completed');assert.equal(job.verifiedPositions,5000);assert.equal(job.verificationErrors,0);
    changed=job.changed;
    serverTiming={firstWriteMs:round(job.firstWriteMs),writeFinishedMs:round(job.writeFinishedMs),
      verificationFinishedMs:round(job.verificationFinishedMs),verifiedPositions:job.verifiedPositions,animation:job.animation};
  }
  const completionMs=now()-start;
  assert.equal(changed,5000);
  const requests=s.requests-startRequests,bodyBytes=s.bodyBytes-startBytes;
  const final=await inspect(s,true),throughIndependentCheckMs=round(now()-start);
  const row={round:index,warmup:index===0,initial,final,changed,firstAckMs:round(firstAckMs),allWritesAckMs:round(allWritesAckMs),
    completionMs:round(completionMs),throughIndependentCheckMs,serverTiming,writeRequests:requests-statusPolls,statusPolls,
    timedRequests:requests,timedBodyBytes:bodyBytes,includingFinalRead:requests+final.requests};
  s.evidence.runs.push(row);
  console.log(s.loader,s.version,index===0?'warmup':`run ${index}`,JSON.stringify({writeMs:row.allWritesAckMs,completionMs:row.completionMs,
    verifiedMs:row.throughIndependentCheckMs,requests,changed,errors:final.mismatches}));
  await reset(s);
}
function summarize(v) {
  const runs=v.runs.filter(r=>!r.warmup);
  assert.equal(runs.length,3);
  const fields=['firstAckMs','allWritesAckMs','completionMs','throughIndependentCheckMs','writeRequests','statusPolls','timedRequests','timedBodyBytes'];
  v.median=Object.fromEntries(fields.map(field=>[field,median(runs.map(r=>r[field]))]));
  if(runs[0].serverTiming) v.median.serverTiming=Object.fromEntries(['firstWriteMs','writeFinishedMs','verificationFinishedMs'].map(
    field=>[field,median(runs.map(r=>r.serverTiming[field]))]));
}
try {
  for(const [i,loader] of ['fabric','neoforge'].entries()) {
    const settled=await Promise.allSettled(['0.1.0','0.2.0'].map((v,j)=>launch(loader,v,18931+i*2+j,25831+i*2+j)));
    for(const task of settled) if(task.status==='rejected') throw task.reason;
    const pair=settled.map(result=>result.value);
    await delay(2200);
    const record={loader,versions:pair.map(s=>s.evidence)};
    report.loaders.push(record);
    for(let i=0;i<=3;i++) for(const s of i%2?[...pair].reverse():pair) await measure(s,i);
    for(const s of pair) {
      s.evidence.cleanup=await inspect(s,false);
      summarize(s.evidence);
    }
    const [old,current]=record.versions.map(v=>v.median);
    const runs=record.versions.flatMap(v=>v.runs);
    record.sameInitialState=new Set(runs.map(r=>r.initial.stateDigest)).size===1;
    record.sameFinalState=new Set(runs.map(r=>r.final.stateDigest)).size===1;
    assert.ok(record.sameInitialState&&record.sameFinalState);
    record.newMinusOldMs=Object.fromEntries(['firstAckMs','allWritesAckMs','completionMs','throughIndependentCheckMs'].map(
        field=>[field,round(current[field]-old[field])]));
    await shutdownAll();
    for(const v of record.versions) assert.equal(v.exitCode,0);
    fs.writeFileSync(path.join(runRoot,'partial.json'),JSON.stringify(report,null,2)+'\n');
  }
  const all=report.loaders.flatMap(r=>r.versions).flatMap(v=>v.runs);
  report.allInitialStatesEqual=new Set(all.map(r=>r.initial.stateDigest)).size===1;
  report.allFinalStatesEqual=new Set(all.map(r=>r.final.stateDigest)).size===1;
  assert.ok(report.allInitialStatesEqual&&report.allFinalStatesEqual);
  report.finishedAt=new Date().toISOString();
  fs.writeFileSync(saved,JSON.stringify(report,null,2)+'\n');
  console.log('Stored complete benchmark:',fileURLToPath(saved));
} finally {
  await shutdownAll();
  // The report contains all hashes and per-round evidence. Do not leave disposable server
  // worlds, logs or copied JARs behind after the benchmark.
  try { fs.rmSync(runRoot,{recursive:true,force:true}); } catch {}
}
