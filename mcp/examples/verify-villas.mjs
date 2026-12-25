// This fixture deliberately refuses all worlds except the two isolated flat validation servers.
import { readFile,writeFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
process.env.MINECRAFT_MCP_BRIDGE_URLS='http://127.0.0.1:18765,http://127.0.0.1:18767';
const {createMcpServer}=await import('../src/index.mjs');
const server=createMcpServer(), client=new Client({name:'villa-validation',version:'0.2.0'});
const [a,b]=InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(a),client.connect(b)]);
const run=async(name,args={})=>{
  const result=await client.callTool({name:'minecraft_'+name,arguments:args});
  if(!result.structuredContent) throw new Error(JSON.stringify(result.content).slice(0,1200));
  return result.structuredContent;
};
async function check(instance,label) {
  const {instanceId,world,loader,loaderVersion,worldSession,minecraftVersion,players}=instance;
  assert.equal(world,'validation');assert.equal(players,0);assert.equal(minecraftVersion,'1.21.1');
  const origin={x:-30,y:-60,z:4};
  const input=JSON.parse(await readFile(new URL(`${label}.input.json`,import.meta.url)));
  const design=await run('create_blueprint',input);assert.equal(design.ok,true,JSON.stringify(design));
  assert.deepEqual(design.size,[25,16,21]);
  const identity={instanceId,blueprintId:design.blueprintId,revision:design.revision,origin};
  let preview=await run('preview_blueprint',identity);
  if(process.argv.includes('--load')&&preview.missingChunks?.length) {
    console.log('Loading validation chunks',loader,preview.missingChunks);
    await run('execute_command',{instanceId,command:'forceload add -30 4 -6 24'});
    await delay(1000);preview=await run('preview_blueprint',identity);
  }
  const {known,total,estimatedChanges,conflictCount,missingChunks}=preview;
  console.log('Preflight',label,loader,{known,total,estimatedChanges,conflictCount,missingChunks},preview.conflicts?.slice(0,4));
  assert.equal(preview.ok,true,JSON.stringify(preview).slice(0,500));assert.equal(conflictCount,0);assert.equal(known,total);
  if(!process.argv.includes('--build')) return;
  const job=await run('build_blueprint',{...identity,previewId:preview.previewId,waitMs:30000});
  console.log('Job',loader,job.status,job.changed,job.correct,job.verificationErrors,job.reason,job.issues?.slice(0,10),job.error);
  if(!job.taskId) throw new Error(JSON.stringify(job).slice(0,1000));
  await delay(1200);
  const proof=await run('verify_build',{instanceId,taskId:job.taskId});
  const {verified,matches,structure,differences}=proof;
  console.log('Proof',loader,verified,matches,structure?.support,structure?.paths?.length,structure?.issues?.slice(0,10),differences?.items?.slice(0,8));
  const {taskId,requested,changed,correct,failed,conflicts,status,firstWriteMs,writeFinishedMs,verificationFinishedMs,verifiedPositions,verificationErrors,issues}=job;
  return {label,loader,loaderVersion,minecraftVersion,players,world,worldSession,origin,revision:design.revision,checkedAt:proof.checkedAt,
    preview:{known,total,estimatedChanges,conflictCount,missingChunks},job:{taskId,requested,changed,correct,failed,conflicts,status,firstWriteMs,writeFinishedMs,verificationFinishedMs,verifiedPositions,verificationErrors,issues},
    verification:{verified,matches,known:proof.known,total:proof.total,differences,issues:structure?.issues,pathsChecked:structure?.pathsChecked,paths:structure?.paths,support:structure?.support,clearanceCount:structure?.clearanceCount}};
}
try {
  const {instances}=await run('instances');assert.equal(instances.length,2);assert.ok(instances.every(s=>s.online&&s.side==='server'));
  const results=[];
  for(const loader of ['fabric','neoforge']) {
    const s=instances.find(s=>s.loader===loader);assert.ok(s);
    results.push(await check(s,loader==='fabric'?'T02-villa':'T03-study'));
  }
  if(process.argv.includes('--build')) {
    const file=new URL('villa-validation.json',import.meta.url);
    const record={scope:'隔离独立服，依据方案第 3.3 节文字特征。通行路径由真实碰撞快照计算，未做玩家实际行走或原图视觉还原验收。',results};
    await writeFile(file,JSON.stringify(record,null,2)+'\n');
    assert.ok(results.every(r=>r.verification.verified));
  }
} finally { await client.close();await server.close(); }
