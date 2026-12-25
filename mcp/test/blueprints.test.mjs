import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod/v4';
import { blueprintSchema, createBlueprint, getBlueprint, previewBlueprint, placeBlueprint } from '../src/blueprints.mjs';

function plan(args) {
  const result=createBlueprint(args);
  assert.equal(result.ok,true,JSON.stringify(result));
  const value=getBlueprint(result.blueprintId,result.revision);
  assert.equal(value.edits.length,result.estimatedEdits);
  return value;
}
function cells(b) { return new Map(b.edits.map(e=>[e.at.join(),b.palette[e.paletteIndex]])); }
const cabin={prompt:'在我旁边建一栋温馨的两层木屋，其他你自己发挥'};
const villa={reference:{sources:['tutorial 1–13'],observed:['西翼较低','正面外楼梯','屋顶花园'],inferred:['层高 4 格'],design:{style:'villa',floors:3,roof:'flat'}}};
const base={x:-18,y:72,z:-8};

test('MCP input schema is JSON serializable and rejects misspelled design fields',()=>{
  const schema=z.toJSONSchema(z.object(blueprintSchema),{target:'draft-7'});
  assert.ok(schema.properties.blueprint);
  assert.equal(createBlueprint({design:{flors:3}}).ok,false);
  assert.equal(createBlueprint({prompt:'建造十层木屋'}).ok,false);
});

test('T01 text alone gives a furnished house and a traversable stair shaft',()=>{
  const b=plan(cabin), flat=cells(b), v=previewBlueprint(b);
  assert.deepEqual(b.size,[15,17,15]);assert.equal(b.design.floors,2);
  assert.equal(v.floorPlans.length,2);assert.equal(v.section.rows.length,b.size[1]);
  assert.equal(v.checks.designRoutes.status,'connected');assert.equal(v.checks.worldChecked,false);
  for(const block of ['red_bed','oak_stairs','oak_door','crafting_table','barrel','furnace','lantern','glass']) assert.ok(v.materials['minecraft:'+block]>0,block);
  assert.equal(v.materials['minecraft:red_bed'],2);
  assert.equal(v.materials['minecraft:oak_door'],2);
  assert.equal(flat.get('7,0,14').state.facing,'north');
  for(const e of b.edits.filter(e=>e.phase==='stairs')) {
    const [x,y,z]=e.at;
    for(let h=1;h<=3;h++)assert.equal(flat.get(`${x},${y+h},${z}`),undefined,`headroom ${x} ${y+h} ${z}`);
  }
  for(const t of b.targets) assert.equal(flat.has(t.at.join()),false,t.name);
  assert.equal(new Set(b.edits.map(e=>e.at.join())).size,b.edits.length);
  assert.equal(Object.values(v.materials).reduce((a,b)=>a+b),v.estimatedEdits);
  assert.equal(plan({prompt:'两层日式木屋'}).design.style,'japanese');
  assert.equal(plan({prompt:'A three-story Japanese cottage'}).design.floors,3);
});

test('T02/T03 preserve reference metadata and apply explicit study override without changing exterior',()=>{
  const a=plan(villa),b=plan({...villa,prompt:'外观保留，二楼改成书房，增加室内楼梯。'});
  assert.equal(a.design.floors,3);assert.equal(b.design.studyFloor,2);
  assert.deepEqual(a.reference,b.reference);assert.equal(b.rooms.find(r=>r.floor===2).name,'2 层书房');
  for (const plan of [a,b]) {
    const p=previewBlueprint(plan);
    assert.equal(p.checks.designRoutes.status,'connected');
    assert.ok(p.materials['minecraft:water']>0);assert.equal(p.materials['minecraft:oak_door'],6);
    assert.ok(plan.targets.find(t=>t.kind==='garden'));assert.ok(plan.targets.find(t=>t.name==='二层外廊'));
    assert.ok(plan.edits.find(e=>e.phase==='roof' && plan.palette[e.paletteIndex].block==='minecraft:glass'));
    assert.ok(plan.edits.find(e=>e.phase==='interior' && plan.palette[e.paletteIndex].block==='minecraft:red_bed'));
  }
  const outside=p=>p.edits.filter(e=>e.phase!=='interior').map(e=>[e.at,p.palette[e.paletteIndex]]);
  assert.deepEqual(outside(a),outside(b));
});

test('T04 placement maps all spatial metadata to the same origin, including the exterior approach',()=>{
  const b=plan(villa),before=structuredClone(b);
  for(const rotation of [0,90,180,270]) for(const mirror of ['none','x','z']) {
    const q=placeBlueprint(b,{origin:base,rotation,mirror}); const flat=cells(q);
    assert.equal(flat.size,b.edits.length);
    for(const e of q.edits) e.at.forEach((n,i)=>{const low=Object.values(base)[i]; assert.ok(n>=low && n<low+q.size[i]);});
    for(const p of q.supports) {assert.ok(flat.has(p.join()));assert.equal(p[1],base.y);}
    for(const t of q.targets) {assert.equal(flat.has(t.at.join()),false);assert.ok(flat.has([t.at[0],t.at[1]-1,t.at[2]].join()));}
    assert.equal(q.approach[1],base.y);assert.ok(q.approach.some((v,i)=>v<Object.values(base)[i] || v>=Object.values(base)[i]+q.size[i]));
    for(const r of [...q.keepClear,...q.rooms]) r.from.forEach((n,i)=>assert.ok(n<=r.to[i]));
  }
  assert.deepEqual(b,before);
});

test('T05 design rejects a blocked stair, unpaired bed or disconnected storey',()=>{
  const blocked=plan(cabin), index=blocked.palette.findIndex(m=>m.block==='minecraft:oak_planks');
  blocked.edits.push({at:[10,4,7],paletteIndex:index,phase:'floor'});
  const r=createBlueprint({blueprint:blocked});assert.equal(r.error,'blueprint_conflict');assert.ok(r.details.some(i=>i.code==='clearance_blocked'));
  const orphan=plan(cabin);orphan.edits=orphan.edits.filter(e=>orphan.palette[e.paletteIndex].state?.part!=='head');
  assert.equal(createBlueprint({blueprint:orphan}).error,'blueprint_conflict');
  const noStairs=plan(cabin);noStairs.edits=noStairs.edits.filter(e=>e.phase!=='stairs');
  assert.equal(createBlueprint({blueprint:noStairs}).error,'unreachable_design');
  assert.equal(createBlueprint({design:{width:8}}).error,'house_does_not_fit');
});

test('T06 saved revisions keep their geometry even after mutating returned results',()=>{
  const first=createBlueprint({...cabin,blueprintId:'history'});
  first.size[0]=89;first.design.floors=99;
  const second=plan({blueprintId:'history',design:{floors:3}});
  assert.equal(second.revision,2);const old=getBlueprint('history',1);
  assert.equal(old.size[0],15);assert.equal(old.design.floors,2);
  old.edits.shift();assert.equal(getBlueprint('history',1).edits.length,first.estimatedEdits);
  assert.throws(()=>getBlueprint('history',3),{code:'blueprint_not_found'});
});

test('Four-step protocol example remains distinct from a complete walking route',()=>{
  const b=plan({blueprint:{schemaVersion:1,size:[2,4,2],palette:[{block:'oak_stairs',state:{facing:'north',half:'bottom',shape:'inner_left'}}],
    edits:[[0,0,1],[1,0,1],[0,1,0],[1,1,0]].map(at=>({at,paletteIndex:0,phase:'stairs'})),keepClear:[{from:[0,1,1],to:[1,2,1]},{from:[0,2,0],to:[1,3,0]}]}});
  assert.equal(previewBlueprint(b).checks.designRoutes.status,'no_route_specified');
  const q=placeBlueprint(b,{origin:base,rotation:90,mirror:'x'});
  assert.deepEqual(q.edits[0].at,[-18,72,-7]);assert.deepEqual(q.palette[0].state,{facing:'east',half:'bottom',shape:'inner_right'});
});

test('Components reserve cutouts before walls and floors, irrespective of declaration order',()=>{
  const b=plan({size:[11,10,12],components:[
    {type:'wall',from:[0,1,0],to:[9,3,0]}, {type:'door',from:[3,1,0]}, {type:'window',from:[5,2,0],to:[8,3,0]},
    {type:'opening',from:[1,1,0],to:[1,2,0]}, {type:'floor',from:[0,4,0],to:[9,4,11]},
    {type:'stairs',from:[2,1,9],rise:4,width:2,turn:'right',turnAfter:2},
  ]});
  const flat=cells(b);assert.equal(flat.get('3,2,0').state.half,'upper'); assert.equal(flat.get('7,2,0').block,'minecraft:glass');
  assert.equal(flat.has('1,1,0'),false);assert.equal(flat.has('2,4,8'),false);assert.equal(flat.get('5,4,7').state.facing,'east');
  const invalid=createBlueprint({size:[4,5,2],components:[{type:'stairs',from:[0,0,1],rise:4}]});
  assert.equal(invalid.error,'stairs_do_not_fit'); assert.ok(invalid.details.shortage[2]>0);
});

test('Explicit air is retained and invalid extents cannot trigger an unbounded expansion',()=>{
  const b=plan({size:[3,1,1],components:[{type:'line',from:[0,0,0],to:[1,0,0],block:'air'}]});
  assert.equal(b.edits.length,2);assert.equal(b.palette[0].block,'minecraft:air');assert.equal(cells(b).has('2,0,0'),false);
  assert.equal(createBlueprint({size:[3,1,1],components:[{type:'line',from:[0,0,0],to:[90000000,0,0]}]}).error,'outside_blueprint');
  assert.equal(createBlueprint({blueprint:{size:[1,1,1],palette:[{block:'stone'}],edits:[{at:[0,0,0],paletteIndex:2}]}}).error,'invalid_palette_index');
});

test('T04 explicit foundation intent persists across previews, transforms and reimports',()=>{
  for (const prompt of ['在我原来的地基上建一栋两层木屋','先找到我刚才铺好的那块地基','就在这块地基上建','Build a cabin on my existing foundation']) {
    const design=createBlueprint({prompt});assert.equal(design.requireFoundation,true,prompt);
    const b=getBlueprint(design.blueprintId,design.revision);
    assert.equal(previewBlueprint(b).requireFoundation,true);
    assert.equal(placeBlueprint(b,{origin:base}).requireFoundation,true);
    assert.equal(createBlueprint({blueprint:b}).requireFoundation,true);
  }
  assert.equal(createBlueprint(cabin).requireFoundation,false);
  assert.equal(createBlueprint({...cabin,requireFoundation:true}).requireFoundation,true);
});

test('Mixed-input floor references do not discard higher storeys',()=>{
  const b=plan({...villa,prompt:'第二层改成书房，保留外观。'});
  assert.equal(b.design.floors,3);assert.equal(b.design.studyFloor,2);
  const room=previewBlueprint(b).rooms.find(r=>r.floor===2);
  assert.equal(room.interiorSize[1],3);assert.ok(room.uses.includes('2 层阅读'));
});
