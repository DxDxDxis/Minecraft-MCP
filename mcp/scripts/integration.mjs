import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';

// Opt-in destructive fixtures for the two disposable flat server instances only.
if(!process.argv.includes('--validation-worlds'))throw Error('Supply --validation-worlds only for the two dedicated disposable validation worlds.');
process.env.MINECRAFT_MCP_BRIDGE_URLS='http://127.0.0.1:18775,http://127.0.0.1:18777';
const {createMcpServer,discoverInstances,requestBridge}=await import('../src/index.mjs');
const {call,bridgeMetrics}=await import('../src/bridge.mjs');
const [a,b]=InMemoryTransport.createLinkedPair(),client=new Client({name:'validation',version:'0.2.0'}),server=createMcpServer();
await Promise.all([server.connect(a),client.connect(b)]);
const d='minecraft:overworld';
async function check(s){
  assert.equal(s.online,true);assert.equal(s.world,'validation');assert.equal(s.side,'server');assert.equal(s.players,0);assert.equal(s.minecraftVersion,'1.21.1');
  const report={loader:s.loader,loaderVersion:s.loaderVersion,world:s.world,players:s.players,worldSession:s.worldSession,limits:s.capabilities.limits,checkedAt:new Date().toISOString()};
  const tool=async(name,args={},expected=true)=>{
    const response=await client.callTool({name:`minecraft_${name}`,arguments:{instanceId:s.instanceId,...args}});
    const value=response.structuredContent;
    if(!value||expected&&value.ok===false)throw Error(`${name} ${JSON.stringify(value??response.content).slice(0,900)}`);return value;
  };
  const poll=async task=>{for(let i=0;i<200;i++){
    const value=await tool('get_task',{taskId:task.taskId});if(!['running','queued'].includes(value.status))return value;await delay(65);
  }throw Error('Unfinished '+task.taskId);};
  const state=async(x,y,z)=>(await tool('state',{x,y,z})).target.block;
  const xyz={x:0,y:-60,z:0};
  const p={prompt:'在我旁边建一栋温馨的两层木屋，其他你自己发挥',anchor:xyz,requestId:randomUUID(),waitMs:25000,verify:true};
  const start=performance.now(),base=bridgeMetrics();const house=await tool('build_house',p);
  const elapsed=performance.now()-start;const now=bridgeMetrics();
  assert.equal(house.status,'completed',JSON.stringify(house).slice(0,1300));assert.equal(house.changed,house.requested);assert.equal(house.verification.verified,true,JSON.stringify(house.verification.structure?.issues));
  assert.equal(house.verification.structure.paths.every(p=>p.reachable&&p.returnable),true);
  report.cabin={taskId:house.taskId,origin:house.origin,rotation:house.rotation,changed:house.changed,verified:house.verifiedPositions,firstWriteMs:house.firstWriteMs,writeFinishedMs:house.writeFinishedMs,verificationFinishedMs:house.verificationFinishedMs,toolElapsedMs:elapsed,http:now.business-base.business,structure:house.verification.structure};
  console.log(s.loader,'cabin',house.changed,house.verification.structure.support,house.verification.verified,Math.round(elapsed));
  assert.equal((await tool('build_house',p)).taskId,house.taskId);
  assert.equal((await tool('build_house',{...p,prompt:'不同房屋'},false)).error,'request_conflict');
  const ref={blueprintId:house.blueprintId,revision:house.revision,origin:house.origin,rotation:house.rotation,waitMs:12000};
  const repeat=await tool('build_blueprint',ref);assert.equal(repeat.changed,0);assert.equal(repeat.correct,house.requested);report.repeat={changed:repeat.changed,correct:repeat.correct};
  const events=await tool('events',{cursor:0,limit:2});assert.equal(events.gap,true);assert.ok(events.oldestCursor>0);assert.equal(events.nextCursor,events.oldestCursor+2);report.gap={missing:events.missing,oldestCursor:events.oldestCursor,nextCursor:events.nextCursor};
  const u=await tool('undo_build',{taskId:house.taskId,waitMs:15000});assert.equal(u.changed,house.changed,JSON.stringify(u).slice(0,1000));assert.equal(u.conflicts,0);report.undo={changed:u.changed,conflicts:u.conflicts,verified:u.verifiedPositions};
  const unbound=await tool('build_house',{prompt:'请复用我之前的地基建两层木屋',anchor:xyz},false);assert.match(unbound.error,/foundation/);report.unbound=unbound.error;
  const partPoint=[-4,-43,2],item={palette:[{block:'minecraft:glass'}],edits:[{at:partPoint,paletteIndex:0}],requestId:randomUUID(),dimension:d};
  const bytes=Buffer.from(JSON.stringify(item)),sha256=createHash('sha256').update(bytes).digest('hex'),uploadId=randomUUID();
  const send=(index,data)=>call(s,'/v1/build/part',{uploadId,sha256,index,total:2,data:data.toString('base64')});
  const half=Math.floor(bytes.length/2),last=bytes.subarray(half);assert.deepEqual((await send(1,last)).missing,[0]);assert.equal((await send(1,last)).received,1);assert.equal((await send(1,Buffer.from('wrong'))).error,'part_conflict');assert.equal(await state(...partPoint),'minecraft:air');
  const commit={uploadId,sha256,requestId:item.requestId,dimension:d};
  const incomplete=await call(s,'/v1/build/commit',{...commit,requestId:randomUUID()});assert.equal(incomplete.ok,false);assert.equal(await state(...partPoint),'minecraft:air');
  assert.equal((await send(0,bytes.subarray(0,half))).received,2);const first=await call(s,'/v1/build/commit',commit);assert.ok(first.taskId,JSON.stringify(first));assert.equal((await poll(first)).changed,1);
  assert.equal((await call(s,'/v1/build/commit',commit)).taskId,first.taskId);assert.equal((await tool('request_status',{requestId:item.requestId})).result.taskId,first.taskId);
  assert.equal((await tool('undo_build',{taskId:first.taskId,waitMs:3000})).changed,1);report.upload={outOfOrder:true,duplicate:true,conflictRejected:true,incompleteRejected:true,commitReplay:true};
  const bad=await requestBridge(s.endpoint,'/v1/world/set_block',{...xyz,dimension:d,expectedDimension:d,block:'stone',expectedInstanceId:s.instanceId,expectedWorldSession:randomUUID(),requestId:randomUUID()});assert.equal(bad.error,'session_changed');assert.equal(await state(0,-60,0),'minecraft:air');
  const p1={x:3,y:-58,z:4,block:'minecraft:quartz_block',requestId:randomUUID()};
  const single=await tool('set_block',p1);assert.equal(single.changed,true);assert.equal((await tool('set_block',p1)).taskId,single.taskId);assert.equal((await tool('set_block',{...p1,block:'gold_block'},false)).error,'request_conflict');
  const eventCursor=(await tool('events',{limit:1})).nextCursor;assert.equal((await tool('set_block',{...p1,requestId:randomUUID()})).changed,false);assert.equal((await tool('events',{cursor:eventCursor})).events.length,0);
  await tool('set_block',{...p1,block:'air',requestId:randomUUID()});report.sessionRejected=bad.error;
  const big=await tool('submit_task',{type:'fill',from:{x:-12,y:20,z:-12},to:{x:12,y:39,z:12},block:'minecraft:lime_concrete'});
  const pause=await tool('pause_task',{taskId:big.taskId});assert.equal(pause.status,'paused');await delay(200);assert.equal((await tool('get_task',{taskId:big.taskId})).changed,pause.changed);
  await tool('resume_task',{taskId:big.taskId});await delay(130);const cancel=await tool('cancel_task',{taskId:big.taskId});assert.equal(cancel.status,'cancelled');await delay(120);assert.equal((await tool('resume_task',{taskId:big.taskId})).status,'cancelled');
  const back=await tool('undo_build',{taskId:big.taskId,waitMs:15000});assert.equal(back.changed,cancel.changed);report.cancel={pausedAt:pause.changed,cancelledAt:cancel.changed,restored:back.changed};
  const batch=await tool('batch_edit',{waitMs:4000,palette:[{block:'stone'},{block:'barrel'}],edits:[{at:[5,-60,5],paletteIndex:0},{at:[6,-60,5],paletteIndex:1},{at:[7,-60,5],paletteIndex:0}]});assert.equal(batch.changed,3);
  const cmd=command=>tool('execute_command',{command});const changed=await cmd('setblock 5 -60 5 minecraft:gold_block');assert.equal(changed.changed,1);assert.equal(changed.confirmed,true);
  await cmd('item replace block 6 -60 5 container.0 with minecraft:emerald 3');const undo=await tool('undo_build',{taskId:batch.taskId,waitMs:4000});assert.equal(undo.changed,1);assert.equal(undo.conflicts,2);assert.equal(await state(5,-60,5),'minecraft:gold_block');assert.equal(await state(6,-60,5),'minecraft:barrel');assert.equal(await state(7,-60,5),'minecraft:air');
  const items=await cmd('data get block 6 -60 5 Items[0].count');assert.equal(items.value,3);report.selectiveUndo={changed:undo.changed,conflicts:undo.conflicts,emeralds:items.value};await cmd('item replace block 6 -60 5 container.0 with minecraft:air');await cmd('fill 5 -60 5 6 -60 5 air');
  const incorrect=await tool('execute_command',{command:'intentionally_invalid_command'},false);assert.equal(incorrect.ok,false);report.command={confirmed:changed.confirmed,actual:changed.changed,failure:incorrect.error};
  const raw={size:[2,1,1],palette:[{block:'stone'}],edits:[{at:[0,0,0],paletteIndex:0},{at:[1,0,0],paletteIndex:0}]};
  const b=await tool('create_blueprint',{blueprint:raw}),where={blueprintId:b.blueprintId,revision:b.revision,origin:{x:12,y:-60,z:2}};
  const preview=await tool('preview_blueprint',where);assert.equal(preview.writePerformed,false);assert.equal(await state(12,-60,2),'minecraft:air');await cmd('setblock 13 -60 2 glass');
  const stale=await tool('build_blueprint',{...where,previewId:preview.previewId,overwrite:true,waitMs:3000});assert.equal(stale.status,'failed');assert.equal(stale.changed,0);assert.equal(await state(12,-60,2),'minecraft:air');assert.equal(await state(13,-60,2),'minecraft:glass');
  await cmd('setblock 13 -60 2 air');const full=await tool('build_blueprint',{...where,waitMs:3000});await cmd('setblock 12 -60 2 air');const diff=await tool('diff_blueprint',{taskId:full.taskId});assert.equal(diff.differences.total,1);
  const repair=await tool('repair_blueprint',{taskId:full.taskId,positions:[[12,-60,2]]});assert.equal(repair.changed,1);assert.equal(repair.verification.verified,true);report.repair={previewChanged:stale.changed,previewStatus:stale.status,differences:diff.differences.total,repaired:repair.changed,verified:repair.verification.verified};
  await cmd('fill 12 -60 2 13 -60 2 air');
  const missing=await tool('batch_edit',{palette:[{block:'minecraft:missing_mcp_material'}],edits:[{at:[0,-60,0],paletteIndex:0}]},false);assert.equal(missing.error,'unknown_block');
  const records=[];
  for(let n=0;n<4;n++) {
    const edits=Array.from({length:5000},(_,i)=>({at:[i%20-10,50+Math.floor(i/400),Math.floor(i%400/20)-10],paletteIndex:i%3,phase:'frame'}));
    const start=performance.now();const job=await tool('batch_edit',{palette:[{block:'bricks'},{block:'glass'},{block:'oak_planks'}],edits,waitMs:15000});
    const total=performance.now()-start;assert.equal(job.changed,5000);assert.equal(job.verifiedPositions,5000);
    const caps=await tool('capabilities');const revert=await tool('undo_build',{taskId:job.taskId,waitMs:15000});assert.equal(revert.changed,5000);
    records.push({warmup:n===0,firstWriteMs:job.firstWriteMs,writeFinishedMs:job.writeFinishedMs,verificationFinishedMs:job.verificationFinishedMs,totalMs:total,metrics:caps.performance});
  }
  report.mixed5000={runs:records,medianWriteMs:records.slice(1).map(v=>v.writeFinishedMs).sort((a,b)=>a-b)[1]};
  console.log(s.loader,'passed',report.selectiveUndo,report.repair,report.mixed5000.medianWriteMs);return report;
}
try{
 const targets=await discoverInstances();const results=[];
 for(const s of targets){results.push(await check(s));await writeFile(new URL('../examples/integration-validation.json',import.meta.url),JSON.stringify(results,null,2)+'\n');}
}finally{await client.close();await server.close();}
