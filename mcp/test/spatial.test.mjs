import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from 'zod/v4';
import {checkPaths,detectFoundation,findBuildSite,registerSpatial,scanRegion,scanTerrain,snapshotPage,verifySpatial} from '../src/spatial.mjs';
import {createBlueprint,getBlueprint,placeBlueprint} from '../src/blueprints.mjs';

const selected={
  online:true,side:'server',instanceId:'test-server',worldSession:'world-a',
  capabilities:{worldSession:'world-a',operations:['snapshot','terrain'],permissions:{observe:true},limits:{maxScanBlocks:10000}},
};
const air={block:'minecraft:air',air:true,state:{},replaceable:true,fluid:'',collision:[],sturdy:false};
const floor={block:'minecraft:oak_planks',state:{},fluid:'',collision:[[0,0,0,1,1,1]],sturdy:true};
const slab={...floor,block:'minecraft:oak_slab',collision:[[0,0,0,1,.5,1]],sturdy:false};
const stairs={...floor,block:'minecraft:oak_stairs',collision:[[0,0,0,1,.5,1],[0,.5,0,1,1,.5]],sturdy:false};
const door={...floor,block:'minecraft:oak_door',state:{half:'lower',open:'false'},collision:[[0,0,.8125,1,1,1]],openCollision:[[0,0,0,.1875,1,1]],sturdy:false};
const point=(x,y,z)=>({x,y,z});
const anchor=point(0,1,0);

function mock(get=()=>air,terrain=(x,z)=>({x,z,surfaceY:0,topY:0,surface:'minecraft:grass_block'})) {
  return async (_,path,{from,to,step=1})=>{
    if(path==='/v1/capabilities') return {ok:true,...selected.capabilities};
    if(path==='/v1/world/terrain') {
      const columns=[];
      for(let x=from.x;x<=to.x;x+=step) for(let z=from.z;z<=to.z;z+=step) columns.push(terrain(x,z));
      return {ok:true,columns,gameTime:77};
    }
    assert.equal(path,'/v1/world/snapshot');
    const palette=[],runs=[],lookup=new Map();
    for(let x=from.x;x<=to.x;x++) for(let y=from.y;y<=to.y;y++) for(let z=from.z;z<=to.z;z++) {
      const item=get(x,y,z);
      if(item&&!lookup.has(item)) {lookup.set(item,palette.length);palette.push(item);}
      const i=item?lookup.get(item):-1;
      if(runs.at(-1)?.[0]===i) runs.at(-1)[1]++;
      else runs.push([i,1]);
    }
    return {ok:true,encoding:'xyz-rle-v1',palette,runs,gameTime:68};
  };
}

test('T04: negative chunk boundaries, smaller runtime limits, partial gaps and paginated XYZ order',async()=>{
  let splits=0;
  const inner=mock((x,y,z)=>(x+y+z)%2===0?floor:air);
  const s=await scanRegion(selected,async (a,path,q)=>{
    assert.equal(Math.floor(q.from.x/16),Math.floor(q.to.x/16));
    assert.equal(Math.floor(q.from.z/16),Math.floor(q.to.z/16));
    if(q.from.x>=0) return {isError:true,structuredContent:{ok:false,error:'chunk_not_loaded'}};
    if((q.to.x-q.from.x+1)*(q.to.y-q.from.y+1)*(q.to.z-q.from.z+1)>3) {
      splits++;return {ok:false,error:'limit_exceeded',limit:3};
    }
    return inner(a,path,q);
  },{from:point(1,2,1),to:point(-3,0,-1)});
  assert.ok(s.ok&&splits>0);
  assert.equal(s.known,27);assert.equal(s.count,45);
  assert.equal(s.get(-1,1,0).block,floor.block);
  assert.equal(s.get(1,1,0),undefined);
  assert.equal(s.missingChunks.length,2);
  const decoded=[];
  for(let cursor=0;cursor!==null;) {
    const p=snapshotPage(s,cursor,7);
    for(const [index,n] of p.runs) decoded.push(...Array(n).fill(p.palette[index]));
    cursor=p.nextCursor;
  }
  assert.deepEqual(decoded,Array.from(s.cells));
});

test('malformed, stale, unauthorized, legacy and transport errors never become empty space',async()=>{
  const q={from:anchor,to:anchor};
  const wrong=await scanRegion(selected,async()=>({ok:true,worldSession:'world-b'}),q);
  assert.equal(wrong.error,'session_changed');
  const mismatch=await scanRegion(selected,async()=>({ok:true,encoding:'xyz-rle-v1',palette:[],runs:[[-1,2]]}),q);
  assert.equal(mismatch.error,'invalid_snapshot_run');
  const denied=await scanRegion(selected,async()=>({isError:true,structuredContent:{ok:false,error:'permission_denied'}}),q);
  assert.equal(denied.error,'permission_denied');
  const legacy=await scanRegion({...selected,worldSession:undefined,capabilities:{protocolVersion:'1'}},mock(),q);
  assert.equal(legacy.error,'unsupported_capability');
  const cut=await scanRegion(selected,async()=>({ok:false,error:'bridge_timeout'}),q);
  assert.equal(cut.error,'bridge_timeout');
  const oversized=await scanRegion(selected,mock(),{from:point(-10000,0,0),to:point(10000,2,10)});
  assert.equal(oversized.error,'region_too_large');
});

test('4096 known air cells compress to a single reversible run with no unknowns',async()=>{
  const s=await scanRegion(selected,mock(),{from:point(100,64,200),to:point(115,79,215)});
  const page=snapshotPage(s);
  assert.deepEqual(page.runs,[[0,4096]]);assert.deepEqual(page.palette,[air]);
  assert.equal(page.known,page.count);
  assert.ok(Buffer.byteLength(JSON.stringify(page))<1020138*.1);
});

test('terrain samples stay aligned across negative chunks; partial slopes need explicit support',async()=>{
  const step=3;
  const s=await scanTerrain(selected,mock(),{from:point(-19,-1,-20),to:point(22,4,20),step});
  assert.equal(s.count,14*14);assert.equal(s.known,s.count);
  for(const c of s.cells) {assert.equal((c.x+19)%step,0);assert.equal((c.z+20)%step,0);}
  const slope=mock(null,(x,z)=>({x,z,topY:Math.abs(x+z)%2,surfaceY:Math.abs(x+z)%2}));
  const q={anchor,width:4,depth:4,height:5,radius:6};
  assert.equal((await findBuildSite(selected,slope,q)).error,'no_safe_site');
  const r=await findBuildSite(selected,slope,{...q,allowSupports:true});
  assert.ok(r.ok);assert.equal(r.candidates[0].origin.y,2);
  assert.equal(r.candidates[0].fillBlocks,8);assert.equal(r.candidates[0].supports.length,8);
  for(const site of r.candidates) assert.equal(site.approach[1],site.origin.y);
  for(const field of ['fluidY','canopyY','obstructionY']) {
    const occupied=mock(null,(x,z)=>({x,z,surfaceY:0,topY:0,[field]:0}));
    assert.equal((await findBuildSite(selected,occupied,q)).error,'no_safe_site');
  }
});

test('T04: ambiguous or incomplete foundations never silently relocate',async()=>{
  const two=mock((x,y,z)=>y===0&&z>=-1&&z<=1&&Math.abs(x)>=2&&Math.abs(x)<=4?floor:air);
  const q={anchor,width:3,depth:3,radius:6,materials:['oak_planks'],requireFoundation:true};
  const r=await findBuildSite(selected,two,q);
  assert.equal(r.error,'foundation_ambiguous');assert.equal(r.candidates.length,2);assert.equal(r.writePerformed,false);
  const hit=await detectFoundation(selected,two,{...q,hit:point(-3,0,1)});
  assert.ok(hit.ok);assert.deepEqual(hit.candidates[0].origin,point(-4,1,-1));
  const ring=mock((x,y,z)=>y===0&&Math.max(Math.abs(x),Math.abs(z))===1?floor:air);
  assert.equal((await detectFoundation(selected,ring,q)).error,'foundation_needs_review');
  assert.equal((await findBuildSite(selected,mock(),q)).error,'foundation_not_found');
});

test('T05: reversible stairs, headroom, openable doors, fences and slabs use collision boxes',()=>{
  const goals=[{name:'upstairs',at:[0,3,0]}];
  const base=new Map([['0,0,5',floor],['0,0,4',floor],['0,1,4',door],
    ['0,2,4',{...door,state:{half:'upper',open:'false'}}],['0,0,3',floor],['0,1,2',stairs],['0,2,1',stairs],['0,2,0',floor]]);
  const s={lo:[0,0,0],hi:[0,5,5],count:36,get:(x,y,z)=>base.get([x,y,z].join())??air};
  const r=checkPaths(s,[0,1,5],goals);
  assert.ok(r.ok);assert.deepEqual(r.paths[0].openDoors,[[0,1,4]]);assert.ok(r.paths[0].returnable);
  base.set('0,3,2',floor);
  assert.equal(checkPaths(s,[0,1,5],goals).ok,false);
  base.delete('0,3,2');base.set('0,1,4',{...door,openCollision:undefined});
  assert.equal(checkPaths(s,[0,1,5],goals).ok,false);
  base.set('0,1,4',{...floor,collision:[[.375,0,.375,.625,1.5,.625]]});
  assert.equal(checkPaths(s,[0,1,5],goals).ok,false);
  base.set('0,1,4',slab);
  assert.equal(checkPaths(s,[0,1,5],goals).ok,true);
});

test('T01/T05: generated cabin metadata verifies against a sample, then diagnoses a sealed doorway and a missing support',async()=>{
  const b=createBlueprint({prompt:'在我旁边建一栋温馨的两层木屋，其他你自己发挥'});
  const placed=placeBlueprint(getBlueprint(b.blueprintId,b.revision),{origin:{x:-7,y:1,z:-15}});
  const cells=new Map();
  for(const e of placed.edits) {
    const {block,state={}}=placed.palette[e.paletteIndex];
    const template=block.endsWith('_door')?door:block.endsWith('_stairs')&&state.facing==='north'?stairs:floor;
    cells.set(e.at.join(),{...template,block,state});
  }
  const world=mock((x,y,z)=>cells.get([x,y,z].join())??(y===0?floor:air));
  const good=await verifySpatial(selected,world,placed);
  assert.equal(good.ok,true,JSON.stringify(good.issues));
  assert.equal(good.paths.length,placed.targets.length+1);
  const [x,y,z]=placed.supports[0];
  cells.set([x,y-1,z].join(),air);cells.set(placed.entry.join(),floor);
  const bad=await verifySpatial(selected,world,placed);
  assert.equal(bad.ok,false);
  assert.ok(bad.issues.some(i=>i.reason==='support_missing'&&i.at.join()===[x,y-1,z].join()));
  assert.ok(bad.issues.some(i=>i.reason==='clearance_blocked'&&i.at.join()===placed.entry.join()));
});

test('tool pagination re-checks permissions and incremental refresh detects external changes and unloads',async()=>{
  let block=floor,allowed=true;
  const tools={}, p=z.object({x:z.int(),y:z.int(),z:z.int()});
  const server={registerTool(name,{inputSchema},handler){tools[name]=args=>handler(z.object(inputSchema).parse(args));}};
  const read=mock(()=>block);
  const call=(s,path,q)=>path==='/v1/capabilities'?{ok:true,worldSession:s.worldSession,permissions:{observe:allowed}}:read(s,path,q);
  registerSpatial(server,{select:async()=>selected,call,result:x=>x,instanceId:z.string().optional(),point:p});
  assert.equal(Object.keys(tools).length,6);
  const q={from:anchor,to:point(0,2,0),details:true};
  const one=await tools.minecraft_scan_snapshot(q);
  assert.equal(one.known,2);
  block=air;
  const two=await tools.minecraft_scan_snapshot({...q,compareTo:one.snapshotId});
  assert.equal(two.delta.changed,2);
  const page=await tools.minecraft_read_snapshot({snapshotId:two.snapshotId,compareTo:one.snapshotId,limit:1});
  assert.equal(page.nextCursor,1);
  block=undefined;
  const three=await tools.minecraft_scan_snapshot({...q,compareTo:two.snapshotId});
  assert.equal(three.delta.changes[0].after,null);
  const old=await tools.minecraft_read_snapshot({snapshotId:one.snapshotId});
  assert.equal(old.palette[0].block,floor.block);
  allowed=false;
  const denied=await tools.minecraft_read_snapshot({snapshotId:one.snapshotId});
  assert.equal(denied.error,'permission_denied');
});

test('structure inspection separates enclosed floor areas, associates doors and preserves open-plan labels',async()=>{
  const tools={},pointSchema=z.object({x:z.int(),y:z.int(),z:z.int()});
  const server={registerTool(name,{inputSchema},handler){tools[name]=args=>handler(z.object(inputSchema).parse(args));}};
  const world=mock((x,y,z)=>{
    if(y===0||y===4) return floor;
    if(x===3&&z===2&&(y===1||y===2)) return y===1?door:{...door,state:{half:'upper',open:'false'}};
    if(x===0||x===6||x===3||z===0||z===4) return floor;
    return air;
  });
  registerSpatial(server,{select:async()=>selected,call:world,result:x=>x,instanceId:z.string().optional(),point:pointSchema});
  const r=await tools.minecraft_analyze_structure({from:point(0,0,0),to:point(6,4,4),
    rooms:[{name:'reading',from:[1,1,1],to:[2,3,3]}]});
  assert.equal(r.candidateCount,2);
  assert.ok(r.roomCandidates.every(c=>c.status==='enclosed_candidate'&&c.minimumObservedHeadroom===3&&c.doors[0].join()==='3,1,2'));
  assert.equal(r.rooms[0].name,'reading');assert.equal(r.rooms[0].clearCells,6);
  assert.equal(r.doorCount,1);
});
