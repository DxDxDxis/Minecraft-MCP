import test from 'node:test';
import assert from 'node:assert/strict';
process.env.MINECRAFT_MCP_BRIDGE_URLS='http://127.0.0.1:8765,http://127.0.0.1:8766';
const {harness,air,solid,single}=await import('../scripts/harness.mjs');
const {chooseInstance,submitLarge}=await import('../src/bridge.mjs');
const run=(name,fn,reply)=>test(name,async()=>{const h=await harness(reply);try{await fn(h);}finally{await h.close();}});
run('MCP clients receive single-schema array items and strict XYZ triples',async({client,tool,requests})=>{
  const {tools}=await client.listTools();
  function checkItems(schema,path){
    if(!schema||typeof schema!=='object')return;
    assert.ok(!Array.isArray(schema.items),`${path}.items must be a single schema`);
    for(const [key,value] of Object.entries(schema))checkItems(value,`${path}.${key}`);
  }
  for(const t of tools)checkItems(t.inputSchema,t.name);
  const size=tools.find(t=>t.name==='minecraft_create_blueprint').inputSchema.properties.size;
  assert.deepEqual([size.minItems,size.maxItems,size.items.type,size.items.minimum,size.items.maximum],[3,3,'integer',1,4096]);
  for(const at of [[1,2],[1,2,3,4],[1,2,0.5]]){
    const r=await tool('batch_edit',{palette:[{block:'stone'}],edits:[{at,paletteIndex:0}]});
    assert.equal(r.isError,true);
  }
  assert.equal(requests.length,0);
});
run('all 13 existing tools are present, design and plan need no game',async({client,tool,requests})=>{
  const {tools}=await client.listTools();assert.ok(tools.length>=33);
  for(const name of 'instances health capabilities state set_block fill_region scan_blocks execute_command submit_task get_task cancel_task events player_action'.split(' '))assert.ok(tools.some(t=>t.name==='minecraft_'+name));
  const {blueprintId,revision}= (await tool('create_blueprint',{prompt:'两层木屋'})).structuredContent;
  const preview=(await tool('preview_blueprint',{blueprintId,revision})).structuredContent;assert.ok(preview.floorPlans.length===2);assert.equal(requests.length,0);
});
run('one discovery for concurrent cold calls, one POST per warm edit, explicit refresh',async({tool,requests})=>{
  await Promise.all([chooseInstance('server'),chooseInstance('client'),chooseInstance('server')]);assert.equal(requests.length,4);
  await tool('set_block',single);await tool('set_block',single);assert.equal(requests.length,6);
  const {body}=requests.at(-1);assert.equal(body.expectedInstanceId,'server');assert.equal(body.expectedWorldSession,'test-session');assert.equal(body.expectedDimension,'minecraft:overworld');
  assert.notEqual(body.requestId,requests.at(-2).body.requestId);await tool('instances');assert.equal(requests.length,10);
});
run('ambiguous instance, server action on client, old session and stale route never redirect',async({tool,requests})=>{
  const a=await tool('set_block',{...single,instanceId:undefined});assert.equal(a.structuredContent.error,'instance_required');
  const b=await tool('build_house',{instanceId:'client',prompt:'木屋'});assert.equal(b.structuredContent.error,'server_instance_required');
  const c=await tool('set_block',single);assert.equal(c.isError,true);assert.equal(c.structuredContent.error,'session_changed');assert.equal(requests.filter(r=>r.path==='/v1/world/set_block').length,1);
},({path})=>path==='/v1/world/set_block'?{ok:false,error:'session_changed'}:null);
run('lost response looks up one receipt and never resends the write',async({tool,requests})=>{
  const r=await tool('set_block',{...single,requestId:'original'});assert.equal(r.structuredContent.recovered,true);assert.equal(requests.at(-1).body.requestId,'original');assert.equal(requests.filter(q=>q.path==='/v1/world/set_block').length,1);
},({path})=>{if(path==='/v1/world/set_block')throw new Error('lost response');if(path==='/v1/requests/get')return {ok:true,result:{ok:true,changed:true}};});
run('v1 refreshes identity before a legacy mutation and rejects new skills',async({tool,requests})=>{
  await tool('instances');const a=await tool('set_block',single);assert.equal(a.structuredContent.ok,true);assert.equal(requests.length,9);
  const b=await tool('build_house',{instanceId:'server',prompt:'木屋'});assert.equal(b.structuredContent.error,'unsupported_capability');assert.equal(requests.length,9);
},({path,defaults})=>path==='/health'||path==='/v1/capabilities'?{...defaults,protocolVersion:'1',worldSession:undefined}:null);
run('a requested foundation cannot be silently substituted by an explicit or automatic site',async({tool,requests})=>{
  const r=await tool('build_house',{prompt:'在我原来的地基上建两层木屋',instanceId:'server',origin:{x:0,y:64,z:0},radius:5});
  assert.equal(r.structuredContent.error,'foundation_not_found');assert.equal(requests.some(q=>q.path==='/v1/build'),false);
},({path,body})=>path==='/v1/world/snapshot'?{ok:true,encoding:'xyz-rle-v1',palette:[air],runs:[[0,['x','y','z'].reduce((n,k)=>n*(body.to[k]-body.from[k]+1),1)]]}:null);
run('part size includes base64, multibyte phases, session envelope and checksum',async({requests})=>{
  const body={requestId:'large',dimension:'minecraft:overworld',edits:Array.from({length:25000},(_,i)=>({at:[i,0,0],phase:'墙体',paletteIndex:0})),palette:[solid]};
  await submitLarge(await chooseInstance('server'),body);const parts=requests.filter(r=>r.path==='/v1/build/part');assert.ok(parts.length>1);assert.ok(parts.every(p=>p.bytes<=1_000_000));assert.equal(requests.at(-1).path,'/v1/build/commit');
  assert.deepEqual(JSON.parse(Buffer.concat(parts.map(p=>Buffer.from(p.body.data,'base64')))),body);
});
run('report absent, unpaired or wrong-world cameras without claiming visual validation',async({tool,requests})=>{
  const capture=await tool('capture_views',{instanceId:'server',clientInstanceId:'client',views:[{x:1,y:62,z:0,yaw:180,pitch:0}]});assert.equal(capture.structuredContent.error,'paired_client_required');assert.equal(capture.structuredContent.visualVerified,false);assert.equal(requests.filter(q=>q.path==='/v1/player/action').length,0);
});
