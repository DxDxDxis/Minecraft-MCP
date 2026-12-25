import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
process.env.MINECRAFT_MCP_BRIDGE_URLS='http://127.0.0.1:8765,http://127.0.0.1:8766';
process.env.MINECRAFT_MCP_DISCOVERY_MS='60000';
const {harness,air,solid,single}=await import('./harness.mjs');
const size=v=>Buffer.byteLength(JSON.stringify(v));
let mixed=false;
const h=await harness(({path,body})=>{
  if(path!=='/v1/world/snapshot')return;
  const {from,to}=body;const runs=[];
  for(let x=from.x;x<=to.x;x++)for(let y=from.y;y<=to.y;y++)for(let z=from.z;z<=to.z;z++){
    const index=+(mixed&&(x+y+z)%2===0);if(runs.at(-1)?.[0]===index)runs.at(-1)[1]++;else runs.push([index,1]);
  }
  return {ok:true,encoding:'xyz-rle-v1',palette:mixed?[air,solid]:[air],runs,gameTime:100};
});
try {
  const r=await h.tool('instances');assert.equal(r.structuredContent.instances.length,2);
  const probes=h.requests.length;const start=performance.now();
  for(let n=0;n<100;n++)assert.equal((await h.tool('set_block',single)).structuredContent.ok,true);
  const timing=performance.now()-start,hot=h.requests.slice(probes);
  const results={kind:'SDK InMemoryTransport + simulated fetch, no game or model calls',legacySource:'Minecraft MCP 0.2.0 upgrade design §1.2',
    legacy:{hot100:500,airTextBytes:610393,airStructuredBytes:331845,airFullBytes:1020138},
    discoveryRequests:probes,hot100:hot.length,extraProbes:hot.filter(q=>q.path!=='/v1/world/set_block').length,hot100Ms:timing};
  assert.equal(hot.length,100);assert.equal(results.extraProbes,0);
  for(const label of ['air','checkerboard']){
    mixed=label!=='air';const raw=await h.tool('scan_snapshot',{instanceId:'server',from:{x:100,y:64,z:200},to:{x:115,y:79,z:215},details:true});
    const value=raw.structuredContent;assert.equal(value.ok,true);assert.equal(value.known,4096);
    const cells=value.runs.flatMap(([p,n])=>Array(n).fill(value.palette[p].block));assert.equal(cells.length,4096);
    for(let i=0;i<4096;i++){const x=100+(i>>8),y=64+((i>>4)&15),z=200+(i&15);assert.equal(cells[i],mixed&&(x+y+z)%2===0?solid.block:air.block);}
    results[label]={count:cells.length,fullBytes:size(raw),textBytes:Buffer.byteLength(raw.content[0].text),structuredBytes:size(value),requests:value.requests,lossless:true,unknown:value.unknown};
  }
  results.air.reductionPercent=+(100*(1-results.air.fullBytes/results.legacy.airFullBytes)).toFixed(2);assert.ok(results.air.reductionPercent>90);
  console.log(JSON.stringify(results,null,2));if(process.argv.includes('--save'))await writeFile(new URL('../examples/benchmark.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
}finally{await h.close();}
