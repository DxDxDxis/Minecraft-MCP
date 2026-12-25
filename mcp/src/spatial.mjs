import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';

const overworld = 'minecraft:overworld';
const xyz = ({x,y,z}) => [x,y,z];
const pointAt = ([x,y,z]) => ({x,y,z});
const range = (from,to) => {
  const a=xyz(from), b=xyz(to);
  const lo=a.map((v,i)=>Math.min(v,b[i])), hi=a.map((v,i)=>Math.max(v,b[i]));
  return {lo,hi,size:hi.map((v,i)=>v-lo[i]+1)};
};
const problem = (error, details={}) => ({ok:false,error,...details});
const session = s => s.worldSession ?? s.capabilities?.worldSession;
const scanLimit = s => Math.min(10000,Math.max(1,s.capabilities?.limits?.maxScanBlocks ?? s.capabilities?.safety?.maxScanBlocks ?? 10000));
const dimensionInfo = (s,d) => s.capabilities?.dimensions?.find?.(v=>v.id===d) ?? {minY:-64,maxY:319};
function searchBounds(selected,dimension,anchor,radius) {
  const {minY,maxY,minX=-30_000_000,maxX=30_000_000,minZ=-30_000_000,maxZ=30_000_000}=dimensionInfo(selected,dimension);
  const from={x:Math.max(anchor.x-radius,Math.ceil(minX)),y:minY,z:Math.max(anchor.z-radius,Math.ceil(minZ))};
  const to={x:Math.min(anchor.x+radius,Math.floor(maxX)-1),y:maxY,z:Math.min(anchor.z+radius,Math.floor(maxZ)-1)};
  if(from.x>to.x||from.z>to.z||anchor.y<minY||anchor.y>maxY) return problem('anchor_outside_world');
  return {from,to};
}
const chunk = n => Math.floor(n/16);
const air = cell => cell?.air===true || /^minecraft:(air|cave_air|void_air)$/.test(cell?.block);
const key2 = (x,z) => `${x},${z}`;
const around = [[0,1],[1,0],[0,-1],[-1,0]];
const countOf = size => size.reduce((n,v)=>n*v,1);
const stepCount = (a,b,step) => Math.floor((b-a)/step)+1;
const summary = s => ({
  snapshotId:s.snapshotId,kind:s.kind,dimension:s.dimension,worldSession:s.worldSession,
  from:s.lo,to:s.hi,count:s.count,known:s.known,unknown:s.count-s.known,
  coverage:s.known/s.count,missingChunks:s.missingChunks,sampledTicks:s.sampledTicks,
  ...(s.step?{step:s.step}:{}),capturedAt:s.capturedAt,requests:s.requests,
});

// A snapshot is historical evidence, never a live cache for placement or verification.
const stored = new Map();
function remember(snapshot) {
  const now=Date.now();
  let remaining=1_000_000-snapshot.count,kept=0;
  for(const [id,s] of [...stored].reverse()) {
    if(now-s.created>300_000 || s.count>remaining || kept>=31) stored.delete(id);
    else {remaining-=s.count;kept++;}
  }
  snapshot.snapshotId=randomUUID();
  stored.set(snapshot.snapshotId,snapshot);
  return summary(snapshot);
}

function slices(a,b,step=1) {
  const list=[];
  for(let x=a;x<=b;) {
    const end=Math.min(b,(chunk(x)+1)*16-1);
    const last=x+Math.floor((end-x)/step)*step;
    list.push([x,last]); x=last+step;
  }
  return list;
}

function split(lo,hi,terrain,step) {
  const lengths=lo.map((v,i)=>terrain && i===1 ? 1 : stepCount(v,hi[i],terrain?step:1));
  const i=lengths.indexOf(Math.max(...lengths));
  if(lengths[i]<2) return null;
  const mid=lo[i]+Math.floor(lengths[i]/2)*(terrain?step:1);
  const left=hi.slice(),right=lo.slice();
  left[i]=mid-(terrain?step:1); right[i]=mid;
  return [[lo,left],[right,hi]];
}

function newSnapshot(selected,args,terrain) {
  const {lo,hi,size}=range(args.from,args.to);
  if(![...lo,...hi].every(Number.isSafeInteger) || [0,2].some(i=>lo[i]<-30_000_000||hi[i]>=30_000_000)) return problem('invalid_position');
  const dimension=args.dimension??overworld;
  const step=terrain ? args.step??selected.capabilities?.limits?.scanStep??1 : 1;
  if(!Number.isInteger(step)||step<1||step>16) return problem('invalid_step');
  const dims=terrain ? [stepCount(lo[0],hi[0],step),1,stepCount(lo[2],hi[2],step)] : size;
  const count=countOf(dims);
  if(!Number.isSafeInteger(count) || count<1 || count>(terrain?65536:524288)) {
    return problem('region_too_large',{count,maximum:terrain?65536:524288,message:'Split the requested area into smaller surveys.'});
  }
  const cells=new Array(count);
  function index(x,y,z) {
    if(x<lo[0]||x>hi[0]||z<lo[2]||z>hi[2]||(!terrain && (y<lo[1]||y>hi[1]))) return -1;
    return ((x-lo[0])/step*dims[1]+(terrain?0:y-lo[1]))*dims[2]+(z-lo[2])/step;
  }
  return {
    ok:true,kind:terrain?'terrain':'snapshot',instanceId:selected.instanceId,worldSession:session(selected),
    created:Date.now(),capturedAt:new Date().toISOString(),lo,hi,size,count,dimension,known:0,requests:0,cells,index,
    get:(x,y,z)=>cells[index(x,y,z)],...(terrain?{step}:{}),
  };
}

function ingest(snapshot,tile,lo,hi) {
  if(tile.dimension!==undefined && tile.dimension!==snapshot.dimension) return problem('dimension_changed');
  if(tile.worldSession!==undefined && tile.worldSession!==snapshot.worldSession) return problem('session_changed');
  if(tile.from && tile.from.join()!==lo.join() || tile.to && tile.to.join()!==hi.join()) return problem('invalid_snapshot_bounds');
  const {cells,index,step}=snapshot;
  if(step) {
    if(!Array.isArray(tile.columns)) return problem('invalid_terrain');
    const expected=stepCount(lo[0],hi[0],step)*stepCount(lo[2],hi[2],step);
    if(tile.columns.length!==expected) return problem('invalid_terrain_length');
    for(const c of tile.columns) {
      if(!c || !Number.isInteger(c.x)||!Number.isInteger(c.z) || c.x<lo[0]||c.x>hi[0]||c.z<lo[2]||c.z>hi[2]||
          (c.x-lo[0])%step || (c.z-lo[2])%step) return problem('invalid_terrain_column');
      const n=index(c.x,0,c.z);
      if(cells[n]) return problem('duplicate_terrain_column');
      cells[n]=c;
      if(!c.unknown && Number.isInteger(c.surfaceY)) snapshot.known++;
    }
    return;
  }
  const sy=hi[1]-lo[1]+1,sz=hi[2]-lo[2]+1,expected=(hi[0]-lo[0]+1)*sy*sz;
  if(tile.encoding!=='xyz-rle-v1'||!Array.isArray(tile.palette)||!Array.isArray(tile.runs)) return problem('unsupported_snapshot_encoding');
  if(tile.palette.some(item=>typeof item?.block!=='string'||!Array.isArray(item.collision)||!item.state)) return problem('invalid_palette');
  let i=0;
  for(const run of tile.runs) {
    if(!Array.isArray(run) || run.length!==2) return problem('invalid_snapshot_run');
    const [p,n]=run;
    if(!Number.isInteger(p)||p< -1||p>=tile.palette.length||!Number.isInteger(n)||n<=0||i+n>expected) return problem('invalid_snapshot_run');
    if(p===-1) {i+=n;continue;}
    snapshot.known+=n;
    for(let end=i+n;i<end;i++) {
      cells[index(lo[0]+Math.floor(i/(sy*sz)),lo[1]+Math.floor(i/sz)%sy,lo[2]+i%sz)]=tile.palette[p];
    }
  }
  if(i!==expected) return problem('incomplete_snapshot',{decoded:i,expected});
}

async function survey(selected,call,args,terrain) {
  if(!selected?.online) return selected??problem('no_game_instance');
  if(selected.side==='client') return problem('server_instance_required');
  const op=terrain?'terrain':'snapshot';
  if(!session(selected) || !selected.capabilities?.operations?.includes(op)) return problem('unsupported_capability',{operation:op});
  if(selected.capabilities?.permissions?.observe===false) return problem('permission_denied',{permission:'observe'});
  const s=newSnapshot(selected,args,terrain);
  if(!s.ok) return s;
  const missing=new Map();
  let max=scanLimit(selected),firstTick=Infinity,lastTick=-Infinity,failure;
  const work=[];
  const step=s.step??1;
  for(const [x,x2] of slices(s.lo[0],s.hi[0],step)) for(const [z,z2] of slices(s.lo[2],s.hi[2],step)) {
    work.push([[x,s.lo[1],z],[x2,s.hi[1],z2]]);
  }
  async function read(lo,hi) {
    if(failure) return;
    const size=stepCount(lo[0],hi[0],step)*stepCount(lo[2],hi[2],step)*(terrain?1:hi[1]-lo[1]+1);
    let tile;
    if(size<=max) {
      s.requests++;
      const raw=await call(selected,`/v1/world/${op}`,{dimension:s.dimension,from:pointAt(lo),to:pointAt(hi),...(terrain?{step}:{})});
      tile=raw?.structuredContent??raw;
      if(raw?.isError && tile?.ok!==false) {failure=problem('survey_failed');return;}
      if(tile?.ok===true) {
        for(const pair of tile.missingChunks??[]) missing.set(pair.join(),pair);
        if(Number.isFinite(tile.gameTime)) {firstTick=Math.min(firstTick,tile.gameTime);lastTick=Math.max(lastTick,tile.gameTime);}
        const error=ingest(s,tile,lo,hi);
        if(error) failure=error;
        return;
      }
      if(tile?.error==='chunk_not_loaded') {
        const pair=[chunk(lo[0]),chunk(lo[2])];
        missing.set(pair.join(),pair);
        return;
      }
      if(tile?.error!=='limit_exceeded') {failure=tile??problem('invalid_bridge_response');return;}
      if(Number.isInteger(tile.limit)&&tile.limit>0) max=Math.min(max,tile.limit);
    }
    const children=split(lo,hi,terrain,step);
    if(!children) {failure=tile??problem('limit_exceeded');return;}
    for(const [a,b] of children) await read(a,b);
  }
  // Chunk-aligned tiles isolate missing data. Concurrency is bounded independently of world size.
  let next=0;
  await Promise.all(Array.from({length:Math.min(4,work.length)},async()=>{
    while(!failure && next<work.length) await read(...work[next++]);
  }));
  if(failure) return failure;
  s.missingChunks=[...missing.values()];
  s.sampledTicks=Number.isFinite(firstTick)?[firstTick,lastTick]:null;
  if(terrain) {
    for(const c of s.cells) if(c && !c.unknown && Number.isInteger(c.surfaceY)) {
      const slopes=around.map(([dx,dz])=>s.get(c.x+dx*step,0,c.z+dz*step)?.surfaceY)
        .filter(Number.isInteger).map(y=>Math.abs(y-c.surfaceY)/step);
      c.slope=slopes.length?Math.max(...slopes):null;
    }
  }
  return s;
}

export const scanRegion = (selected,call,args) => survey(selected,call,args,false);
export const scanTerrain = (selected,call,args) => survey(selected,call,args,true);

export function snapshotPage(s,cursor=0,limit=4096) {
  if(!Number.isInteger(cursor)||cursor<0||cursor>=s.count||!Number.isInteger(limit)||limit<1) return problem('invalid_cursor');
  const end=Math.min(s.count,cursor+limit);
  let next=cursor,bytes=0;
  const data={};
  if(s.kind==='terrain') {
    data.columns=[];
    const nz=stepCount(s.lo[2],s.hi[2],s.step);
    while(next<end && bytes<120000) {
      const column=s.cells[next]??{x:s.lo[0]+Math.floor(next/nz)*s.step,z:s.lo[2]+next%nz*s.step,unknown:'chunk_not_loaded'};
      data.columns.push(column); bytes+=Buffer.byteLength(JSON.stringify(column))+1;
      next++;
    }
  } else {
    const palette=[],runs=[],lookup=new Map(),refs=new Map();
    while(next<end && bytes<120000) {
      const item=s.cells[next];
      let p=-1;
      if(item!==undefined) {
        if(refs.has(item)) p=refs.get(item);
        else {
          const key=JSON.stringify(item);
          if(!lookup.has(key)) { lookup.set(key,palette.length); palette.push(item); bytes+=Buffer.byteLength(key)+1; }
          p=lookup.get(key); refs.set(item,p);
        }
      }
      if(runs.at(-1)?.[0]===p) runs.at(-1)[1]++;
      else {runs.push([p,1]);bytes+=18;}
      next++;
    }
    Object.assign(data,{encoding:'xyz-rle-v1',palette,runs});
  }
  return {ok:true,...summary(s),...data,cursor,pageCount:next-cursor,nextCursor:next<s.count?next:null};
}

function surveySummary(s) {
  if(!s.ok) return s;
  const stats=new Map(),gaps={},heights=[];
  for(const v of s.cells) {
    const id=s.step?v?.surface:v?.block;
    if(id) stats.set(id,(stats.get(id)??0)+1);
    if(s.step) {
      if(Number.isInteger(v?.surfaceY)) heights.push(v.surfaceY);
      else {const k=v?.unknown??'chunk_not_loaded';gaps[k]=(gaps[k]??0)+1;}
    }
  }
  const materials=[...stats].sort((a,b)=>b[1]-a[1]);
  return {ok:true,...remember(s),materials:Object.fromEntries(materials.slice(0,32)),materialCount:stats.size,
    ...(s.step?{heightRange:heights.length?[Math.min(...heights),Math.max(...heights)]:null,unknownReasons:gaps}:{}),
    detailTool:'minecraft_read_snapshot'};
}

async function location(selected,call,args) {
  if(args.anchor||args.hit) return {anchor:args.anchor??args.hit,dimension:args.dimension??overworld};
  const state=await call(selected,'/v1/state',{});
  if(!state.ok) return state;
  const players=(state.players??[]).filter(p=>(!args.player || p.name===args.player || p.uuid===args.player) &&
    (!args.dimension || args.dimension===p.dimension));
  if(players.length!==1) return problem('anchor_required',{message:'Provide anchor or select exactly one online player.',players:players.map(p=>p.name)});
  return {anchor:pointAt(players[0].position),dimension:players[0].dimension};
}

const defaultFoundation = /(?:_planks|_concrete|_bricks|_tiles|_wool|_terracotta|_wood|_log|_slab|bricks|cobblestone|smooth_stone)$/;
const normalizeBlock = x=>x.includes(':')?x:`minecraft:${x}`;

export async function detectFoundation(selected,call,args) {
  const center=await location(selected,call,args);
  if(center.error) return center;
  const {anchor,dimension}=center,radius=args.radius??24;
  const bounds=searchBounds(selected,dimension,anchor,radius);
  if(bounds.error) return bounds;
  const {from,to}=bounds,midY=args.hit?.y??anchor.y;
  if(midY<from.y||midY>to.y) return problem('foundation_hit_unknown');
  from.y=Math.max(from.y,midY-4);to.y=Math.min(to.y,midY+2);
  const s=await scanRegion(selected,call,{from,to,dimension});
  if(!s.ok) return s;
  const accepted=new Set((args.materials??[]).map(normalizeBlock));
  const hit=args.hit && s.get(...xyz(args.hit));
  if(args.hit && (!hit || air(hit))) return problem('foundation_hit_unknown',{...remember(s),candidates:[]});
  if(hit&&!accepted.size) accepted.add(hit.block);
  const eligible = c => c && !air(c) && !c.fluid && !c.blockEntity && c.sturdy &&
    (accepted.size?accepted.has(c.block):defaultFoundation.test(c.block));
  const seen=new Uint8Array(s.count), candidates=[];
  for(let b=from.y;b<=to.y;b++) for(let a=from.x;a<=to.x;a++) for(let c=from.z;c<=to.z;c++) {
    if(seen[s.index(a,b,c)] || !eligible(s.get(a,b,c))) continue;
    const component=[[a,c]], materialCounts={};
    seen[s.index(a,b,c)]=1;
    let minX=a,minZ=c,maxX=a,maxZ=c,edge=false,hitInside=false,unknownAbove=false,overhead=0;
    for(let i=0;i<component.length;i++) {
      const [u,v]=component[i],cell=s.get(u,b,v);
      minX=Math.min(minX,u);maxX=Math.max(maxX,u);minZ=Math.min(minZ,v);maxZ=Math.max(maxZ,v);
      materialCounts[cell.block]=(materialCounts[cell.block]??0)+1;
      if(args.hit?.x===u&&args.hit.y===b&&args.hit.z===v) hitInside=true;
      const above=s.get(u,b+1,v);
      if(!above) unknownAbove=true;
      else if(!above.replaceable||above.fluid||above.blockEntity) overhead++;
      for(const [dx,dz] of around) {
        const nx=u+dx,nz=v+dz,t=s.get(nx,b,nz);
        if(!t) {edge=true;continue;}
        const j=s.index(nx,b,nz);
        if(!seen[j]&&eligible(t)) {seen[j]=1;component.push([nx,nz]);}
      }
    }
    const w=maxX-minX+1,d=maxZ-minZ+1;
    if(w<3||d<3||component.length<8) continue;
    const perimeter=component.filter(([u,v])=>u===minX||v===minZ||u===maxX||v===maxZ).length;
    const closed=perimeter===2*(w+d)-4,coverage=component.length/(w*d);
    if(!closed && coverage<0.4) continue;
    let rotation=args.rotation??0;
    const fits=(!args.width||w===args.width)&&(!args.depth||d===args.depth);
    const fitsRotated=(!args.width||d===args.width)&&(!args.depth||w===args.depth);
    if(args.rotation==null && !fits && fitsRotated) rotation=90;
    candidates.push({origin:{x:minX,y:b+1,z:minZ},rotation,width:w,depth:d,from:[minX,b,minZ],to:[maxX,b,maxZ],
      area:component.length,coverage,closed,hitInside,edgeUnknown:edge,overhead,unknownAbove,materialCounts,
      sizeMatches:rotation%180?fitsRotated:fits,supports:[],fillBlocks:0});
  }
  const matching=candidates.filter(c=>c.sizeMatches && (!args.hit||c.hitInside));
  const base={...remember(s),candidates:matching.length?matching:candidates,evidence:'connected_sturdy_layer',writePerformed:false};
  if(!matching.length) return problem('foundation_not_found',base);
  if(matching.length!==1 || (s.known!==s.count && !args.hit)) return problem('foundation_ambiguous',base);
  const site=matching[0];
  if(site.edgeUnknown||site.unknownAbove||site.overhead||site.coverage<1) return problem('foundation_needs_review',base);
  return {ok:true,...base};
}

function emptyColumn(c) {
  return !!c && !c.unknown && Number.isInteger(c.surfaceY) && c.canopyY==null && c.obstructionY==null &&
    c.fluidY==null && c.vegetationY==null && c.topY===c.surfaceY;
}

// Window queries for obstacles and fill cost stay constant-time even for a large footprint.
function siteTable(s) {
  const [width,,depth]=s.size, stride=depth+1;
  const bad=new Int32Array((width+1)*stride),sum=new Float64Array(bad.length);
  for(let x=1;x<=width;x++) for(let z=1;z<=depth;z++) {
    const i=x*stride+z,c=s.get(s.lo[0]+x-1,0,s.lo[2]+z-1);
    bad[i]=bad[i-1]+bad[i-stride]-bad[i-stride-1]+(emptyColumn(c)?0:1);
    sum[i]=sum[i-1]+sum[i-stride]-sum[i-stride-1]+(c?.surfaceY??0);
  }
  function query(table,x,z,w,d) {
    const i=(x-s.lo[0])*stride+z-s.lo[2];
    return table[i+w*stride+d]-table[i+w*stride]-table[i+d]+table[i];
  }
  return {obstacles:(...r)=>query(bad,...r),heightSum:(...r)=>query(sum,...r)};
}

export async function findBuildSite(selected,call,args={}) {
  if(args.requireFoundation||args.hit||args.materials?.length) return detectFoundation(selected,call,args);
  const center=await location(selected,call,args);
  if(center.error) return center;
  const {anchor,dimension}=center;
  const {width=15,depth=15,height=16,allowSupports=false,maxRise=2}=args;
  const radius=args.radius??Math.min(120,Math.max(20,Math.max(width,depth)+5));
  const bounds=searchBounds(selected,dimension,anchor,radius);
  if(bounds.error) return bounds;
  const {from,to}=bounds,maxY=to.y;
  const s=await scanTerrain(selected,call,{from,to,dimension,step:1});
  if(!s.ok) return s;
  const table=siteTable(s),ranked=[],excluded={unknownOrOccupied:0,overlap:0,height:0,slope:0,access:0};
  for(const rotation of args.rotation==null?[0,90,180,270]:[args.rotation]) {
    const w=rotation%180?depth:width,d=rotation%180?width:depth;
    const u=args.approach?.[0]??Math.floor((width-1)/2),v=args.approach?.[2]??depth;
    const lx=args.mirror==='x'?width-1-u:u,lz=args.mirror==='z'?depth-1-v:v;
    const [entryX,entryZ]=[[lx,lz],[depth-1-lz,lx],[width-1-lx,depth-1-lz],[lz,width-1-lx]][rotation/90];
    for(let x=from.x;x+w-1<=to.x;x++) for(let z=from.z;z+d-1<=to.z;z++) {
      if(anchor.x>=x&&anchor.x<x+w&&anchor.z>=z&&anchor.z<z+d) {excluded.overlap++;continue;}
      if(table.obstacles(x,z,w,d)) {excluded.unknownOrOccupied++;continue;}
      const doorX=x+entryX,doorZ=z+entryZ;
      const approach=s.get(doorX,0,doorZ);
      if(!emptyColumn(approach)) {excluded.access++;continue;}
      const floorY=approach.surfaceY,base=floorY+1;
      if(base+height-1>maxY || Math.abs(base-anchor.y)>8) {excluded.height++;continue;}
      const fillBlocks=floorY*w*d-table.heightSum(x,z,w,d);
      if(fillBlocks<0||fillBlocks>(allowSupports?maxRise:0)*w*d) {excluded.slope++;continue;}
      const distance=Math.hypot(doorX-anchor.x,doorZ-anchor.z);
      const score=distance+fillBlocks/(w*d)*8+Math.abs(anchor.y-base)*3;
      ranked.push({x,z,w,d,base,rotation,distance,score,fillBlocks,doorX,doorZ});
    }
  }
  const candidates=[];
  ranked.sort((a,b)=>a.score-b.score);
  for(const r of ranked) {
    const {x,z,w,d,base,rotation,fillBlocks,doorX,doorZ}=r;
    if(candidates.some(c=>c.rotation===rotation && Math.hypot(c.origin.x-x,c.origin.z-z)<Math.max(2,Math.min(w,d)/2))) continue;
    const supports=[];
    let rise=0;
    outer: for(let u=x;u<x+w;u++) for(let v=z;v<z+d;v++) {
      const top=s.get(u,0,v).surfaceY;
      const gap=base-1-top;
      if(gap<0 || gap>(allowSupports?maxRise:0)) {rise=-1;break outer;}
      rise=Math.max(gap,rise);
      if(gap) supports.push({from:[u,top+1,v],to:[u,base-1,v]});
    }
    if(rise<0) {excluded.slope++;continue;}
    candidates.push({origin:{x,y:base,z},rotation,front:['south','west','north','east'][(rotation/90+(args.mirror==='z'?2:0))%4],
      approach:[doorX,base,doorZ],width:w,depth:d,distance:Math.round(r.distance*10)/10,
      evidence:'continuous_natural_surface',heightRange:[base-1-rise,base-1],fillBlocks,supports});
    if(candidates.length===4) break;
  }
  const base={...remember(s),anchor,candidates,excluded,writePerformed:false};
  return candidates.length?{ok:true,...base}:problem('no_safe_site',base);
}

// Work on a half-block horizontal grid. Feet are continuous heights from the real VoxelShapes.
// Adjacent samples overlap for a 0.6-wide player, so checking both footprints also checks
// the axis-aligned sweep between them. Testing both headrooms at the higher foot elevation
// makes every edge reversible without jumps, flight, breaking, or walking through open doors.
const EPS=1e-6;
const labelAt = (x,y,z)=>[Math.floor(x),Math.floor(y),Math.floor(z)];
function walker(s) {
  const cache=new Map();
  function column(x,z) {
    const k=key2(x,z);
    if(cache.has(k)) return cache.get(k);
    const boxes=[],doors=[],hazards=[];
    for(let a=Math.floor(x-.3);a<=Math.floor(x+.3);a++) for(let c=Math.floor(z-.3);c<=Math.floor(z+.3);c++) {
      const intersects = b => a+b[0]<x+.3-EPS && a+b[3]>x-.3+EPS && c+b[2]<z+.3-EPS && c+b[5]>z-.3+EPS;
      for(let y=s.lo[1];y<=s.hi[1];y++) {
        const cell=s.get(a,y,c);
        if(!cell) { hazards.push({at:[a,y,c],reason:'unknown'});continue; }
        if(air(cell)) continue;
        if((cell.fluid && !cell.collision.length) || /:(fire|soul_fire|cactus|powder_snow|sweet_berry_bush|lava|magma_block)$/.test(cell.block)) {
          hazards.push({at:[a,y,c],reason:'hazard',block:cell.block});
        }
        if(cell.openCollision && cell.state.open!=='true' && cell.collision.some(intersects)) {
          doors.push([a,cell.state.half==='upper'?y-1:y,c]);
        }
        for(const b of cell.openCollision??cell.collision) if(intersects(b)) {
          boxes.push({min:y+b[1],max:y+b[4],at:[a,y,c],block:cell.block});
        }
      }
    }
    const out={boxes,doors,hazards};
    cache.set(k,out);
    return out;
  }
  function body(col,x,y,z) {
    if(y+1.8>s.hi[1]+1+EPS || y<s.lo[1]) return {at:labelAt(x,y,z),reason:'unknown_headroom'};
    for(const h of col.hazards) if(h.at[1]<y+1.8-EPS && h.at[1]+1>y+EPS) return h;
    for(const b of col.boxes) if(b.min<y+1.8-EPS && b.max>y+EPS) {
      return {at:b.at,reason:b.min>=y+.6?'low_headroom':'obstruction',block:b.block};
    }
    return null;
  }
  function step(x,y,z,from) {
    const col=column(x,z);
    let floor=-Infinity;
    for(const b of col.boxes) if(b.max<=y+.6+EPS && b.max>=y-.6-EPS) floor=Math.max(floor,b.max);
    if(!Number.isFinite(floor)) return {issue:body(col,x,y,z)??{at:labelAt(x,y-.01,z),reason:'missing_floor_or_excessive_step'}};
    const sweptY=Math.max(y,floor);
    const issue=body(col,x,floor,z) ?? (from && (body(col,x,sweptY,z)??body(from.col,from.x,sweptY,from.z)));
    if(issue) return {issue};
    return {x,y:floor,z,col,from};
  }
  return {step,column,body};
}

const nodeId = (x,y,z)=>`${x},${y},${z}`;
const feetId = ([x,y,z])=>nodeId(x+.5,y,z+.5);
const actionFor = reason => ({
  unknown:'Reload or rescan the missing chunk.',unknown_headroom:'Expand the scan vertically.',
  hazard:'Route around the hazard.',low_headroom:'Raise the beam or widen the stair opening.',
  obstruction:'Inspect the blocking cell and preserve a 0.6 × 1.8 corridor.',
  missing_floor_or_excessive_step:'Restore the floor or add a step with at most 0.6 rise.',
  support_missing:'Restore solid support below this foundation.',
  clearance_blocked:'Clear the reserved passage after checking for player changes.',
}[reason]??'Inspect the indicated cell and rescan.');

export function checkPaths(s,entry,targets=[]) {
  if(!entry || !targets.length) return {ok:true,checked:false,reason:'no_route_metadata',paths:[],issues:[]};
  const {step}=walker(s);
  const first=step(entry[0]+.5,entry[1],entry[2]+.5);
  if(first.issue || Math.abs(first.y-entry[1])>EPS) {
    const issue=first.issue??{at:entry,reason:'entry_height_mismatch'};
    return {ok:false,checked:true,paths:[],issues:[{...issue,target:'entry',suggestion:actionFor(issue.reason)}]};
  }
  const pending=new Set(targets.map(t=>feetId(t.at)));
  const visited=new Map([[feetId(entry),first]]),queue=[first],blocked=[];
  pending.delete(feetId(entry));
  const maxNodes=Math.min(250000,4*s.count);
  for(let i=0;i<queue.length && pending.size && queue.length<maxNodes;i++) {
    const parent=queue[i];
    for(const [dx,dz] of around) {
      const x=parent.x+dx/2,z=parent.z+dz/2;
      if(x<s.lo[0]+.3||z<s.lo[2]+.3||x>s.hi[0]+.7||z>s.hi[2]+.7) continue;
      const next=step(x,parent.y,z,parent);
      if(next.issue) {
        if(blocked.length<20000) blocked.push({x,y:parent.y,z,issue:next.issue});
        continue;
      }
      const id=nodeId(x,next.y,z);
      if(visited.has(id)) continue;
      visited.set(id,next);queue.push(next);pending.delete(id);
    }
  }
  const paths=[],issues=[];
  for(const target of targets) {
    const {name,at}=target;
    let node=visited.get(feetId(at));
    if(!node) {
      const probe=step(at[0]+.5,at[1],at[2]+.5);
      let issue=probe.issue,best=Infinity;
      if(!issue) for(const b of blocked) {
        const d=Math.abs(at[0]+.5-b.x)+Math.abs(at[2]+.5-b.z)+Math.abs(at[1]-b.y)*2;
        if(d<best) {issue=b.issue;best=d;}
      }
      if(queue.length>=maxNodes) issue={at,reason:'path_budget_exhausted'};
      issue??={at,reason:'disconnected'};
      issues.push({...issue,target:name,destination:at,suggestion:actionFor(issue.reason)});
      paths.push({name,at,reachable:false});
      continue;
    }
    const doors=new Map(),route=[];
    while(node) {
      route.push([node.x,node.y,node.z]);
      for(const p of node.col.doors) if(p[1]<node.y+1.8&&p[1]+2>node.y) doors.set(p.join(),p);
      node=node.from;
    }
    route.reverse();
    const bends=route.filter((p,i)=>i===0 || i===route.length-1 || p.some((v,j)=>Math.abs(v*2-route[i-1][j]-route[i+1][j])>EPS));
    paths.push({name,at,kind:target.kind,reachable:true,returnable:true,distance:(route.length-1)/2,
      openDoors:[...doors.values()],waypoints:bends.slice(0,128),waypointCount:bends.length});
  }
  return {ok:!issues.length,checked:true,visited:visited.size,paths,issues};
}

export function inspectPlacement(s,placed) {
  const issues=[];
  let checked=0,supportCount=0,clearanceCount=0;
  const report=(reason,at,extra={})=>issues.push({reason,at,suggestion:actionFor(reason),...extra});
  for(const [x,y,z] of placed.supports??[]) {
    const at=[x,y-1,z],c=s.get(...at);
    checked++;
    if(!c) report('unknown',at);
    else if(!c.sturdy || c.fluid) report('support_missing',at,{block:c.block});
    else supportCount++;
  }
  for(const {from,to,reason} of placed.keepClear??[]) {
    for(let x=from[0];x<=to[0];x++) for(let y=from[1];y<=to[1];y++) for(let z=from[2];z<=to[2];z++) {
      const cell=s.get(x,y,z);
      clearanceCount++;
      if(!cell) report('unknown',[x,y,z],{target:reason});
      else if(!air(cell)) report('clearance_blocked',[x,y,z],{block:cell.block,target:reason});
    }
  }
  const targets=[...(placed.targets??[])];
  if(placed.approach&&placed.entry) targets.unshift({name:'entry',at:placed.entry,kind:'entry'});
  const traversal=checkPaths(s,placed.approach??placed.entry,targets);
  issues.push(...traversal.issues);
  if(s.known!==s.count) {
    const firstUnknown=s.cells.findIndex(c=>c===undefined);
    report('unknown',positionAt(s,firstUnknown),{missingChunks:s.missingChunks});
  }
  const issueCount=issues.length;
  return {ok:issueCount===0,...summary(s),support:{checked,supported:supportCount},clearanceCount,
    paths:traversal.paths,pathsChecked:traversal.checked,pathsNote:traversal.reason,issueCount,issues:issues.slice(0,128),
    ...(issueCount>128?{issuesOmitted:issueCount-128}:{}),evidence:'server_collision_shapes',visualVerified:false};
}

export async function verifySpatial(selected,call,placed,{dimension=overworld}={}) {
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  const include=p=>{if(p) for(let i=0;i<3;i++) {lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);}};
  for(const e of placed.edits??[]) include(e.at);
  for(const p of placed.supports??[]) include(p);
  for(const t of placed.targets??[]) include(t.at);
  for(const region of placed.keepClear??[]) {include(region.from);include(region.to);}
  include(placed.entry);include(placed.approach);
  if(!lo.every(Number.isFinite)) return problem('empty_placement');
  const {minY,maxY}=dimensionInfo(selected,dimension);
  lo[1]=Math.max(minY,lo[1]-1);hi[1]=Math.min(maxY,hi[1]+2);
  const s=await scanRegion(selected,call,{dimension,from:pointAt(lo),to:pointAt(hi)});
  if(!s.ok) return s;
  remember(s);
  return inspectPlacement(s,placed);
}

const glyph = c => {
  if(!c) return '?';
  if(air(c)) return ' ';
  if(c.fluid) return '~';
  if(c.block.endsWith('_door')) return 'D';
  if(c.block.includes('glass')) return '=';
  if(c.block.endsWith('_stairs')) return '>';
  if(c.blockEntity) return '@';
  return c.collision.length?'#':'.';
};

// A closed door is a boundary for room discovery. Path verification separately tests whether
// its opened shape leaves enough space for the player. Open-plan functions come from the brief.
function roomCandidates(s,floors) {
  const [x0,,z0]=s.lo,[x1,y1,z1]=s.hi,[,,d]=s.size;
  const rooms=[];
  let candidateCount=0;
  for(const {floorY} of floors) {
    const visited=new Uint8Array(s.size[0]*d);
    const index=(x,z)=>(x-x0)*d+z-z0;
    const feet=floorY+1;
    function kind(x,z) {
      if(x<x0||x>x1||z<z0||z>z1) return 'edge';
      const below=s.get(x,floorY,z),body=s.get(x,feet,z),head=s.get(x,feet+1,z);
      if(!below||!body||!head) return 'unknown';
      if(body.block.endsWith('_door')) return 'door';
      if(body.collision.length || head.collision.length || body.fluid || head.fluid) return 'obstacle';
      return below.sturdy?'floor':'opening';
    }
    for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) {
      if(visited[index(x,z)]||kind(x,z)!=='floor') continue;
      const queue=[[x,z]],doors=new Map();
      visited[index(x,z)]=1;
      let edge=false,unknown=false,minX=x,maxX=x,minZ=z,maxZ=z,minHeight=Infinity,openings=0;
      for(let i=0;i<queue.length;i++) {
        const [a,b]=queue[i];
        minX=Math.min(minX,a);maxX=Math.max(maxX,a);minZ=Math.min(minZ,b);maxZ=Math.max(maxZ,b);
        let h=2;
        for(;feet+h<=y1 && h<minHeight;h++) {
          const c=s.get(a,feet+h,b);
          if(!c) {unknown=true;break;}
          if(c.collision.length || c.fluid) break;
        }
        minHeight=Math.min(minHeight,h);
        for(const [dx,dz] of around) {
          const u=a+dx,v=b+dz;
          switch(kind(u,v)) {
            case 'edge':edge=true;break;
            case 'unknown':unknown=true;break;
            case 'opening':openings++;break;
            case 'door':doors.set(key2(u,v),[u,feet,v]);break;
            case 'floor':
              if(!visited[index(u,v)]) {visited[index(u,v)]=1;queue.push([u,v]);}
          }
        }
      }
      if(queue.length<2) continue;
      candidateCount++;
      if(rooms.length<128) rooms.push({
        floorY,from:[minX,feet,minZ],to:[maxX,feet+minHeight-1,maxZ],clearCells:queue.length,
        minimumObservedHeadroom:minHeight,doors:[...doors.values()],boundaryOpenings:openings,
        status:unknown?'partial':edge?'extends_beyond_scan':openings?'open_boundary':'enclosed_candidate',
      });
    }
  }
  return {roomCandidates:rooms,candidateCount};
}

function structure(s,args) {
  if(s.kind!=='snapshot') return problem('block_snapshot_required');
  const [x0,y0,z0]=s.lo,[x1,y1,z1]=s.hi,[w,h,d]=s.size,doors=[],windows=[],floors=[];
  let doorCount=0,windowCount=0;
  for(let y=y0;y<=y1;y++) {
    let area=0;
    for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) {
      const cell=s.get(x,y,z);
      if(!cell) continue;
      if(cell.block.endsWith('_door')&&cell.state.half!=='upper') {
        doorCount++;
        if(doors.length<100) doors.push({at:[x,y,z],block:cell.block,openable:!!cell.openCollision,state:cell.state});
      }
      if(cell.block.includes('glass')) {
        windowCount++;
        if(windows.length<100) windows.push([x,y,z]);
      }
      const clear=c=>!!c && !c.collision.length && !c.fluid;
      if(cell.sturdy&&clear(s.get(x,y+1,z))&&clear(s.get(x,y+2,z))) area++;
    }
    if(area>=Math.max(1,Math.floor(w*d*.08))) floors.push({floorY:y,standableCells:area});
  }
  const rows=(n,m,at)=>Array.from({length:n},(_,j)=>Array.from({length:m},(_,i)=>glyph(at(i,j))).join(''));
  const levels=args.levels??floors.slice(0,8).map(f=>f.floorY+1);
  const sectionX=args.sectionX??Math.floor((x0+x1)/2);
  if(sectionX<x0||sectionX>x1||levels.some(y=>y<y0||y>y1)) return problem('section_outside_snapshot');
  if(w*d*levels.length+d*h>130000) return problem('projection_too_large',{...summary(s),message:'Choose fewer levels or a smaller snapshot.'});
  const paths=checkPaths(s,args.entry,args.targets);
  const rooms=(args.rooms??[]).map(room=>{
    const {from,to}=room;
    if(from.some((v,i)=>v<s.lo[i]||to[i]>s.hi[i]||to[i]<v)) return {name:room.name,known:false};
    let clear=0,unknown=0,headroom=Infinity;
    for(let x=from[0];x<=to[0];x++) for(let z=from[2];z<=to[2];z++) {
      let free=0;
      for(let y=from[1];y<=to[1];y++) {
        const cell=s.get(x,y,z);
        if(!cell) {unknown++;break;}
        if(cell.collision.length||cell.fluid) break;
        free++;
      }
      if(free>=2) {clear++;headroom=Math.min(headroom,free);}
    }
    return {...room,known:unknown===0,clearCells:clear,minimumClearHeight:clear?headroom:null,unknownColumns:unknown};
  });
  return {ok:true,...summary(s),floors,rooms,...roomCandidates(s,floors),doors,doorCount,windows,windowCount,paths,
    legend:'? unknown, space air, D door, = glass, > stairs, @ block entity, # solid, ~ fluid, . decoration',
    floorPlans:levels.map(y=>({y,rows:rows(d,w,(i,j)=>s.get(x0+i,y,z0+j))})),
    section:{axis:'x',at:sectionX,rows:rows(h,d,(i,j)=>s.get(sectionX,y1-j,z0+i))}};
}

function positionAt(s,i) {
  if(s.step) {
    const nz=stepCount(s.lo[2],s.hi[2],s.step);
    return [s.lo[0]+Math.floor(i/nz)*s.step,s.lo[2]+i%nz*s.step];
  }
  const [,ny,nz]=s.size;
  return [s.lo[0]+Math.floor(i/(ny*nz)),s.lo[1]+Math.floor(i/nz)%ny,s.lo[2]+i%nz];
}

function changedSince(old,s,cursor,limit) {
  if(!old) return problem('snapshot_expired');
  if(old.kind!==s.kind || old.dimension!==s.dimension || old.worldSession!==s.worldSession ||
      old.instanceId!==s.instanceId || old.step!==s.step || old.lo.join()!==s.lo.join()||old.hi.join()!==s.hi.join()) {
    return problem('incompatible_snapshot');
  }
  const keyed=new Map(),changes=[];
  const canonical=cell=>{
    if(!keyed.has(cell)) keyed.set(cell,JSON.stringify(cell));
    return keyed.get(cell);
  };
  let total=0;
  for(let i=0;i<s.count;i++) {
    const a=old.cells[i],b=s.cells[i];
    if(canonical(a)===canonical(b)) continue;
    if(total>=cursor && changes.length<limit) changes.push({index:i,at:positionAt(s,i),before:a??null,after:b??null});
    total++;
  }
  return {ok:true,...summary(s),comparedWith:old.snapshotId,changed:total,changes,cursor,
    nextCursor:cursor+changes.length<total?cursor+changes.length:null};
}

export function registerSpatial(server,{select,call,result,instanceId,point}) {
  const coord=z.array(z.int()).length(3);
  const dimension=z.string().min(1).optional();
  const base={instanceId,dimension};
  const region={...base,from:point,to:point};
  const site={...base,anchor:point.optional(),player:z.string().optional(),radius:z.int().min(2).max(120).optional(),
    width:z.int().positive().max(128).optional(),depth:z.int().positive().max(128).optional(),
    hit:point.optional(),materials:z.array(z.string().min(1)).max(256).optional()};
  function tool(name,description,inputSchema,run) {
    server.registerTool('minecraft_'+name,{description,inputSchema},async args=>{
      const selected=await select(args.instanceId);
      if(!selected?.online) return result(selected??problem('no_game_instance'));
      try {return result(await run(selected,args));}
      catch(e) {return result(problem('survey_failed',{message:e.message}));}
    });
  }
  async function historical(selected,args) {
    const s=stored.get(args.snapshotId);
    if(!s||Date.now()-s.created>300_000) {stored.delete(args.snapshotId);return problem('snapshot_expired');}
    if(s.instanceId!==selected.instanceId||s.worldSession!==session(selected)||args.dimension&&args.dimension!==s.dimension) {
      return problem('incompatible_snapshot');
    }
    // Revalidate both session and permission, including for cached pages.
    const current=await call(selected,'/v1/capabilities',{},'GET');
    if(!current.ok) return current;
    if(!current.permissions?.observe) return problem('permission_denied',{permission:'observe'});
    if(current.worldSession!==s.worldSession) return problem('session_changed');
    return s;
  }
  for(const terrain of [false,true]) {
    tool(terrain?'scan_terrain':'scan_snapshot',terrain?
      'Sample terrain between inclusive bounds. Returns support heights, slope, water, foliage, obstructions and unknowns. Read pages using snapshotId.':
      'Survey loaded chunks in bounded tiles. Unloaded cells stay unknown. Request details for lossless XYZ palette runs or use minecraft_read_snapshot.',
    {...region,details:z.boolean().optional(),compareTo:z.string().optional(),...(terrain?{step:z.int().min(1).max(16).optional()}:{})},async(selected,args)=>{
      let old;
      if(args.compareTo) {
        old=await historical(selected,{...args,snapshotId:args.compareTo});
        if(!old.ok) return old;
      }
      const s=await survey(selected,call,args,terrain);
      if(!s.ok) return s;
      const settings=selected.capabilities.limits??{};
      if(!old&&settings.incremental) old=[...stored.values()].reverse().find(v=>Date.now()-v.created<300000&&
        v.instanceId===s.instanceId&&v.worldSession===s.worldSession&&v.dimension===s.dimension&&v.kind===s.kind&&v.step===s.step&&
        v.lo.join()===s.lo.join()&&v.hi.join()===s.hi.join());
      const output=surveySummary(s);
      if(old) {
        const diff=changedSince(old,s,0,32);
        if(!diff.ok) return diff;
        output.delta={comparedWith:old.snapshotId,changed:diff.changed,changes:diff.changes,nextCursor:diff.nextCursor};
      }
      if(args.details??settings.scanDetails) Object.assign(output,snapshotPage(s));
      return output;
    });
  }
  tool('read_snapshot','Read an immutable five-minute survey page. Use compareTo for changes against a matching earlier survey. Null cells are unknown.',
    {...base,snapshotId:z.string(),cursor:z.int().min(0).optional(),limit:z.int().min(1).max(65536).optional(),compareTo:z.string().optional()},async(selected,args)=>{
      const s=await historical(selected,args);
      if(!s.ok) return s;
      if(args.compareTo) {
        const old=await historical(selected,{...args,snapshotId:args.compareTo});
        if(!old.ok) return old;
        return changedSince(old,s,args.cursor??0,Math.min(128,args.limit??64));
      }
      return snapshotPage(s,args.cursor,args.limit);
    });
  tool('find_build_site','Rank clear natural sites near anchor/player. No excavation, overwrites or chunk loads. Set requireFoundation to prohibit alternate sites.',
    {...site,height:z.int().positive().max(512).optional(),allowSupports:z.boolean().optional(),maxRise:z.int().min(0).max(8).optional(),
      requireFoundation:z.boolean().optional(),rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).optional(),
      approach:coord.optional(),mirror:z.enum(['none','x','z']).optional()},(s,a)=>findBuildSite(s,call,a));
  tool('detect_foundation','Read nearby connected material layers. Missing, incomplete or ambiguous matches require review and never relocate the build.',
    site,(s,a)=>detectFoundation(s,call,a));
  tool('analyze_structure','Inspect a block snapshot or new bounded survey. Provide room bounds, entry and target foot coordinates for collision-aware return routes.',
    {...base,from:point.optional(),to:point.optional(),snapshotId:z.string().optional(),entry:coord.optional(),
      targets:z.array(z.object({name:z.string(),at:coord,kind:z.string().optional()})).max(128).optional(),
      rooms:z.array(z.object({name:z.string(),from:coord,to:coord})).max(64).optional(),
      levels:z.array(z.int()).max(16).optional(),sectionX:z.int().optional()},async(selected,args)=>{
      if(!args.snapshotId && (!args.from||!args.to)) return problem('region_or_snapshot_required');
      const s=args.snapshotId?await historical(selected,args):await scanRegion(selected,call,args);
      if(!s.ok) return s;
      if(!args.snapshotId) remember(s);
      return structure(s,args);
    });
}

