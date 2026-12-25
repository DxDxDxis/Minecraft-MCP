import {registerFreeBuild,isProject,projectControl,hasReceipt} from './free-build.mjs';
import {canonical} from './geometry.mjs';
import {randomUUID} from 'node:crypto';
import {partSchema,uploadBlueprint} from './upload.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {z} from 'zod/v4';
import {blueprintSchema, createBlueprint, getBlueprint, placeBlueprint, previewBlueprint} from './blueprints.mjs';
import {registerSpatial, scanRegion, inspectPlacement, findBuildSite} from './spatial.mjs';
import {call, chooseInstance as select, discoverInstances, result, modern, submitLarge, bridgeMetrics} from './bridge.mjs';

const dimension=z.string().min(1).default('minecraft:overworld');
const requestId=z.string().min(1).max(128).optional();
const id=z.string().min(1).max(128);
const triple=z.array(z.int()).length(3);
const spec=z.object({block:z.string().min(1),state:z.record(z.string(),z.string()).optional()});
const edit=z.object({at:triple,paletteIndex:z.int().nonnegative(),phase:id.optional()});
const region=z.object({from:triple,to:triple});
const rotation=z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).optional();
const designRef={blueprintId:id,revision:z.int().positive()};
const jobs=new Map(), previews=new Map(), submissions=new Map();
const failure=(error,extra={})=>({ok:false,error,...extra});
const key=at=>at.join(',');
const pos=([x,y,z])=>({x,y,z});
const fullId=b=>b.includes(':')?b:`minecraft:${b}`;
const isAir=cell=>cell?.air||['minecraft:air','minecraft:void_air','minecraft:cave_air'].includes(cell?.block);
const matches=(target,cell)=>!!cell&&fullId(target.block)===cell.block&&Object.entries(target.state??{}).every(([k,v])=>cell.state[k]===v);
const protectedAt=(regions,at)=>(regions??[]).some(({from,to})=>at.every((v,i)=>v>=Math.min(from[i],to[i])&&v<=Math.max(from[i],to[i])));
const keep=(map,k,value,limit=128)=>{map.set(k,value);while(map.size>limit)map.delete(map.keys().next().value);return value;};
const originOf=b=>pos(b.origin);
const identity=(s,b,d)=>({instanceId:s.instanceId,worldSession:s.worldSession,dimension:d,blueprintId:b.blueprintId,revision:b.revision,origin:originOf(b),rotation:b.rotation,mirror:b.mirror});
const checkServer=s=>!s.online?s:s.side!=='server'?failure('server_instance_required'):!modern(s)||!s.capabilities.operations?.includes('build')?failure('unsupported_capability',{operation:'build'}):null;
const publicState=c=>c?{block:c.block,state:c.state}:null;
function bindSupports(b,columns){
  if(!columns?.length)return;
  const i=b.palette.push({block:'minecraft:stone_bricks'})-1,edits=[];
  for(const {from:[x,y,z],to} of columns)for(let h=y;h<=to[1];h++)edits.push({at:[x,h,z],paletteIndex:i,phase:'foundation'});
  b.edits.unshift(...edits);
  b.supports.push(...columns.map(c=>c.from));
}
async function locate(s,args) {
  if(args.taskId){
    const record=jobs.get(args.taskId);
    if(!record)return failure('placement_not_found',{message:'Supply the saved blueprint revision and transform after an MCP restart.'});
    if(record.worldSession!==s.worldSession||record.instanceId!==s.instanceId)return failure('session_changed');
    if(args.dimension&&args.dimension!==record.dimension||args.blueprintId&&args.blueprintId!==record.blueprintId||args.revision!=null&&args.revision!==record.revision||args.origin&&key([args.origin.x,args.origin.y,args.origin.z])!==key(record.placed.origin))return failure('placement_mismatch');
    return record;
  }
  if(!args.blueprintId||!args.revision)return failure('blueprint_revision_required');
  const raw=getBlueprint(args.blueprintId,args.revision);
  if(raw.compiler||raw.constraints||raw.localProtect?.length||raw.preserve?.length)return failure('use_unified_build',{message:'Use minecraft_build with this blueprintRef to preserve free-design checks and replacement rules.'});
  let {origin,rotation,mirror='none',dimension='minecraft:overworld'}=args,site;
  const requireFoundation=!!(args.requireFoundation||raw.requireFoundation||args.hit||args.materials?.length);
  if(!origin||(requireFoundation&&!args.exactTransform)){
    const siteResult=await findBuildSite(s,call,{...args,requireFoundation,anchor:args.anchor??origin,dimension,width:raw.size[0],height:raw.size[1],depth:raw.size[2],approach:raw.approach,mirror});
    if(!siteResult.ok||!siteResult.candidates?.length)return {...siteResult,ok:false,writePerformed:false};
    site=siteResult.candidates[0];origin=site.origin;rotation=site.rotation??rotation;
  }
  const placed=placeBlueprint(raw,{origin,rotation,mirror});bindSupports(placed,site?.supports);
  return {...identity(s,placed,dimension),placed,protect:args.protect??[],site};
}
// Compare only properties the designer specified. The game computes connections and transient states.
export async function assess(s,placement,read=call,includePaths=false){
  const {placed:b,dimension:d,protect}=placement;
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  const include=a=>a.forEach((v,i)=>{lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v);});
  for(const e of b.edits)include(e.at);
  for(const r of b.keepClear??[]){include(r.from);include(r.to);}
  for(const [x,y,z] of b.supports??[])include([x,y-1,z]);
  if(includePaths){
    for(const p of [b.entry,b.approach,...(b.targets??[]).map(t=>t.at)].filter(Boolean))include(p);
    const dim=s.capabilities.dimensions?.find(v=>v.id===d);lo[1]=Math.max(dim?.minY??-64,lo[1]-1);hi[1]=Math.min(dim?.maxY??319,hi[1]+2);
  }
  const snapshot=await scanRegion(s,read,{dimension:d,from:pos(lo),to:pos(hi)});
  if(!snapshot.ok)return snapshot;
  const expectedPalette=[],states=new Map(),edits=[],diff=[],conflicts=[];
  const expectedIndex=cell=>{const state=publicState(cell),signature=JSON.stringify(state);if(!states.has(signature)){states.set(signature,expectedPalette.length);expectedPalette.push(state);}return states.get(signature);};
  const planned=new Map(b.edits.map(e=>[key(e.at),b.palette[e.paletteIndex]]));
  for(const e of b.edits){
    const actual=snapshot.get(...e.at),target=b.palette[e.paletteIndex];
    if(!actual){conflicts.push({at:e.at,reason:'unknown'});continue;}
    const before=publicState(actual);
    const op={...e,expectedIndex:expectedIndex(actual)};edits.push(op);
    if(matches(target,actual))continue;
    const reason=protectedAt(protect,e.at)?'protected_area':actual.blockEntity?'protected_block_entity':actual.fluid?'fluid':!actual.replaceable?'occupied':null;
    if(reason)conflicts.push({at:e.at,reason});
    diff.push({at:e.at,expected:target,actual:before,reason:reason??'missing_or_wrong',phase:e.phase});
  }
  for(const r of b.keepClear??[])for(let x=r.from[0];x<=r.to[0];x++)for(let y=r.from[1];y<=r.to[1];y++)for(let z=r.from[2];z<=r.to[2];z++){
    const at=[x,y,z],cell=planned.get(key(at))??snapshot.get(...at);
    if(!isAir(cell))conflicts.push({at,reason:cell?'clearance_blocked':'unknown',target:r.reason,
      ...(cell?{actual:publicState(cell),expectedIndex:expectedIndex(cell),protected:!!cell.blockEntity||!!cell.fluid||protectedAt(protect,at)}:{})});
  }
  for(const [x,y,z] of b.supports??[]){const at=[x,y-1,z],actual=snapshot.get(...at);if(!planned.has(key(at))&&(!actual?.sturdy||actual.fluid))conflicts.push({at,reason:actual?'support_missing':'unknown'});}
  return {ok:true,...(includePaths?{snapshot}:{}),edits,expectedPalette,diff,conflicts,known:snapshot.known,total:snapshot.count,sampledTicks:snapshot.sampledTicks,missingChunks:snapshot.missingChunks};
}
const page=(list,cursor=0,limit=100)=>({items:list.slice(cursor,cursor+limit),total:list.length,nextCursor:cursor+limit<list.length?cursor+limit:null});
function brief(a,args){return {known:a.known,total:a.total,sampledTicks:a.sampledTicks,missingChunks:a.missingChunks,estimatedChanges:a.diff.length,differences:page(a.diff,args.cursor,args.limit),conflictCount:a.conflicts.length,conflicts:a.conflicts.slice(0,100)};}
async function verify(s,placement,args,paths){
  const a=await assess(s,placement,call,paths);if(!a.ok)return a;
  const checks=paths?inspectPlacement(a.snapshot,placement.placed):undefined;
  return {ok:true,...identity(s,placement.placed,placement.dimension),...brief(a,args),matches:a.diff.length===0&&a.known===a.total,
    ...(paths?{verified:a.diff.length===0&&a.known===a.total&&checks.ok&&a.conflicts.length===0,structure:checks,visualVerified:false}:{}),checkedAt:new Date().toISOString()};
}
const waitFor=async(s,taskId,ms)=>{
  const end=performance.now()+ms;
  do{await delay(65);const task=await call(s,'/v1/tasks/get',{taskId});if(!task.ok||!['queued','running'].includes(task.status))return task;}while(performance.now()<end);
  return {ok:true,taskId,status:'pending',message:'Still running. Continue with minecraft_get_task.'};
};
async function instantiate(s,args,repair=false){
  const plan=args.previewId?previews.get(args.previewId):null;
  if(args.previewId&&(!plan||Date.now()-plan.created>300000))return failure('preview_expired');
  const placement=plan?.placement??await locate(s,args);if(placement.error)return placement;
  if(s.worldSession!==placement.worldSession||s.instanceId!==placement.instanceId)return failure('session_changed');
  const {placed:b,dimension:d}=placement;
  if(plan&&(args.requireFoundation||args.hit||args.materials?.length)&&placement.site?.evidence!=='connected_sturdy_layer'&&!placement.site?.materialCounts)return failure('foundation_preview_required');
  if(plan&&(args.blueprintId!==b.blueprintId||args.revision!==b.revision||args.dimension!==d||args.origin&&key(Object.values(args.origin))!==key(b.origin)||args.rotation!=null&&args.rotation!==b.rotation||args.mirror&&args.mirror!==b.mirror))return failure('preview_mismatch');
  const a=plan?.assessment??await assess(s,placement);if(!a.ok)return a;
  const overwrite=args.overwrite===true;
  if(repair&&overwrite&&!args.positions?.length)return failure('select_repair_positions',{message:'Overwriting occupied cells requires an explicit list of differing positions.'});
  let edits=a.edits;
  const palette=[...b.palette];
  const allowedClear=new Set();
  if(repair){
    const changed=new Set(a.diff.map(x=>key(x.at)));
    const selected=args.positions?new Set(args.positions.map(key)):null;
    const required=new Set(edits.filter(e=>changed.has(key(e.at))&&(!selected||selected.has(key(e.at)))).map(e=>key(e.at)));
    const groups=new Set(edits.filter(e=>e.group&&required.has(key(e.at))).map(e=>e.group));
    edits=edits.filter(e=>required.has(key(e.at))||groups.has(e.group));
    if(args.clearObstructions){
      if(!selected?.size)return failure('select_repair_positions');
      const air=palette.push({block:'minecraft:air'})-1;
      for(const c of a.conflicts){
        const k=key(c.at);
        if(c.reason!=='clearance_blocked'||!selected.has(k)||allowedClear.has(k)||required.has(k))continue;
        if(c.protected||protectedAt(args.protect,c.at))return failure('protected_obstruction',{at:c.at});
        allowedClear.add(k);edits.push({at:c.at,paletteIndex:air,expectedIndex:c.expectedIndex,phase:'repair'});
      }
    }
    if(!edits.length)return {ok:true,changed:0,status:'no_matching_differences',verification:await verify(s,placement,args,true)};
  }
  const included=new Set(edits.map(e=>key(e.at)));
  const hard=a.conflicts.filter(c=>!allowedClear.has(key(c.at))&&!(overwrite&&['occupied','fluid'].includes(c.reason))&&(!repair||included.has(key(c.at))||c.reason==='unknown'));
  if(hard.length||a.known!==a.total)return failure('preflight_conflict',{writePerformed:false,...brief(a,args),blocking:hard.slice(0,100)});
  const body={dimension:d,blueprintId:b.blueprintId,revision:b.revision,palette,edits,expectedPalette:a.expectedPalette,
    protect:[...placement.protect,...(args.protect??[])],keepClear:repair?[]:b.keepClear,supports:repair?[]:b.supports,overwrite:overwrite||allowedClear.size>0,repair,requestId:args.requestId};
  const task=await submitLarge(s,body);if(!task.taskId)return task;
  keep(jobs,task.taskId,placement);
  const progress=args.waitMs?await waitFor(s,task.taskId,args.waitMs):task;
  const response={...progress,requestId:task.requestId,upload:task.upload,...identity(s,b,d),site:placement.site,estimatedChanges:a.diff.length};
  if(progress.status==='completed'&&(args.verify||repair))response.verification=await verify(s,placement,args,true);
  return response;
}
// Retransmitting the original design request must not reselect a site or generate a new revision.
async function once(s,args,kind,fn){
  if(!args.requestId)return fn();
  const cacheKey=`${s.worldSession}/${args.requestId}`;
  const {waitMs,response,...input}=args;const signature=canonical({kind,input});const prev=submissions.get(cacheKey);
  if(prev)return prev.signature===signature?prev.promise:failure('request_conflict');
  const promise=fn();keep(submissions,cacheKey,{signature,promise},512);return promise;
}
export async function playerAction(client,args){
  const response=await call(client,'/v1/player/action',args);
  if(!['place_block','break_block'].includes(args.action)||!response.actionId||response.attribution!=='pending_server')return response;
  const server=(await discoverInstances(false)).find(s=>s.side==='server'&&s.worldSession===client.worldSession&&s.instanceId!==client.instanceId);
  if(!server)return {...response,attribution:'server_not_paired'};
  for(let n=0;n<5;n++){
    await delay(65);const log=await call(server,'/v1/events',{limit:200});if(!log.ok)return {...response,attribution:log.error};
    const change=log.events.find(e=>e.taskId===response.actionId&&e.dimension===client.dimension&&
      (args.action==='place_block'?response.expectedBlock&&e.block===response.expectedBlock&&[response.position,response.candidate].some(p=>key(e.position)===key(p)):e.block==='minecraft:air'&&key(e.position)===key(response.position)));
    if(change)return {...response,confirmed:true,changed:true,actualPosition:change.position,actualBlock:change.block,attribution:'server_event'};
  }
  return {...response,confirmed:false,attribution:'no_matching_server_change'};
}
async function capture(s,args){
  const client=(await discoverInstances()).find(c=>c.online&&c.side==='client'&&c.capabilities?.paired&&c.instanceId===args.clientInstanceId&&c.worldSession===s.worldSession&&c.dimension===args.dimension);
  if(!client)return result(failure('paired_client_required',{visualVerified:false}));
  if(client.capabilities?.capture?.available===false)return result(failure(client.capabilities.capture.reason??'capture_unavailable',{visualVerified:false}));
  let ready=false;
  for(let n=0;n<35;n++){const caps=await call(client,'/v1/capabilities',{},'GET');if(!caps.ok)return result(caps);if(caps.motion?.active===0){ready=true;break;}await delay(100);}
  if(!ready)return result(failure('animation_pending',{visualVerified:false}));
  const content=[],views=[];
  for(const view of args.views){
    const r=await call(client,'/v1/player/action',{action:'capture_view',dimension:args.dimension,...view});
    const {data,...meta}=r;views.push(meta);if(!r.ok)break;content.push({type:'image',data,mimeType:r.mimeType});
  }
  const ok=content.length===args.views.length;
  const value={ok,views,captured:content.length,visualVerified:false,...(!ok?{error:views.at(-1).error}:{})};
  return {...result(value),content:[...content,{type:'text',text:JSON.stringify(value)}]};
}
const skills=[
  ['build','build','observe world automation','Compile an original design, find a safe site, build and verify in one call. Use design offline or preview for a read-only check.',{mode:'build',placement:{kind:'near_player'},program:{version:1,ops:[{op:'ellipsoid',center:[0,2,0],radii:[3,2,3],thickness:1,use:'quartz_block'}]}}],
  ['verify','build_report','observe','Read a paginated report. Offline design reports do not need a game.',{reportId:'id',section:'changes',limit:50}],
  ['survey','scan_snapshot','observe','Lossless tiled collision snapshot',{from:{x:0,y:60,z:0},to:{x:15,y:75,z:15},details:true}],
  ['survey','read_snapshot','observe','Read a page or compare two scans',{snapshotId:'snapshot',cursor:0}],
  ['survey','scan_terrain','observe','Column heights, slopes, water, known coverage',{from:{x:-8,y:-64,z:-8},to:{x:8,y:319,z:8}}],
  ['survey','find_build_site','observe','Find a clear site near a player or anchor',{width:15,depth:15}],
  ['survey','detect_foundation','observe','Identify an existing foundation without substitution',{materials:['minecraft:stone_bricks']}],
  ['survey','analyze_structure','observe','Inspect levels, openings and sections',{from:{x:0,y:60,z:0},to:{x:12,y:76,z:12}}],
  ['design','upload_blueprint','','Upload a large UTF-8 design in base64 slices',{uploadId:'id',index:0,total:2,sha256:'full digest',data:'base64'}],
  ['design','create_blueprint','','Design from text, extracted references or components',{prompt:'在我旁边建一栋温馨的两层木屋'}],
  ['design','preview_blueprint','','Local floor plans and stair section. Optional in-world preflight',{blueprintId:'house',revision:1}],
  ['build','build_blueprint','observe world automation','Build a revision at an origin or automatically select a site',{blueprintId:'house',revision:1,waitMs:8000,verify:true}],
  ['build','batch_edit','observe world automation','Multi-material world-coordinate edits',{palette:[{block:'stone'}],edits:[{at:[0,64,0],paletteIndex:0}]}],
  ['build','build_house','observe world automation','Survey, design, build and verify a residence',{prompt:'在我旁边建一栋两层木屋'}],
  ['verify','diff_blueprint','observe','List differences from a fresh survey',{taskId:'task'}],
  ['manage','resume_task','automation','Resume after loading chunks or restoring permissions',{taskId:'task'}],
  ['manage','request_status','','Recover a request receipt',{requestId:'id'}],
  ['verify','verify_build','observe','Compare live blocks and check paths',{taskId:'task'}],
  ['verify','repair_blueprint','observe world automation','Repair differences at selected coordinates',{taskId:'task',positions:[[0,64,0]]}],
  ['manage','undo_build','observe world automation','Restore unchanged positions from task history',{taskId:'task'}],
  ['manage','pause_task','automation','Pause a task, then resume with minecraft_resume_task',{taskId:'task'}],
  ['observe','capture_views','player_observe','Paired camera views, remote spectator only',{clientInstanceId:'client',views:[{x:0,y:68,z:10,yaw:180,pitch:10}]}],
];
export function registerBuildTools(server,instanceId,point){
  registerSpatial(server,{select,call,result,instanceId,point});
  const register=(name,description,inputSchema,handler)=>server.registerTool('minecraft_'+name,{description,inputSchema},async args=>{
    try{const value=await handler(args);return value?.content?value:result(value);}
    catch(e){return result(failure(e.code??'invalid_request',{message:e.message,details:e.details??e.issues}));}
  });
  registerFreeBuild(register);
  const live=(fn)=>async args=>{const s=await select(args.instanceId);return checkServer(s)??fn(s,args);};
  const placement={instanceId,dimension,player:z.string().optional(),origin:point.optional(),rotation,mirror:z.enum(['none','x','z']).optional(),anchor:point.optional(),radius:z.int().min(1).max(120).optional(),requireFoundation:z.boolean().optional(),materials:z.array(z.string()).optional(),hit:point.optional(),allowSupports:z.boolean().optional(),maxRise:z.int().min(0).max(8).optional(),protect:z.array(region).max(256).optional()};
  const wait={requestId,waitMs:z.int().min(0).max(120000).optional(),verify:z.boolean().optional()};
  const lookup={...placement,dimension:z.string().min(1).optional(),taskId:id.optional(),blueprintId:id.optional(),revision:z.int().positive().optional(),cursor:z.int().min(0).optional(),limit:z.int().min(1).max(500).optional()};
  register('skills','Discover tools, dependencies, unavailability and examples by category or keyword.',{instanceId,category:z.string().optional(),keyword:z.string().optional(),available:z.boolean().optional()},async a=>{
    const target=a.instanceId?await select(a.instanceId):null;
    const list=skills.map(([category,name,needs,description,example])=>{
      const required=needs.split(' ').filter(Boolean);const missing=required.filter(k=>!target?.capabilities?.permissions?.[k]);
      const available=required.length===0||!!(target?.online&&modern(target)&&!missing.length);
      return {category,tool:'minecraft_'+name,required,description,example,available,reason:available?undefined:!target?'select_instance':!modern(target)?'unsupported_capability':'missing_permissions: '+missing.join(',')};
    }).filter(v=>(!a.category||v.category===a.category)&&(!a.keyword||JSON.stringify(v).toLowerCase().includes(a.keyword.toLowerCase()))&&(a.available==null||a.available===v.available));
    return {ok:true,skills:list,bridge:bridgeMetrics()};
  });
  register('upload_blueprint','Send unordered, repeatable parts of a large design over HTTP. Only a complete, checksum-verified design can create a revision. No world writes.',partSchema,uploadBlueprint);
  register('create_blueprint','Create an immutable design from a brief, extracted image features, components or a complete local blueprint. No world writes.',blueprintSchema,createBlueprint);
  register('preview_blueprint','Read-only plans, materials and checks. Supply an origin or autoSite=true for a session-bound live preflight.',{...placement,...designRef,autoSite:z.boolean().optional()},async args=>{
    const raw=getBlueprint(args.blueprintId,args.revision);const preview=previewBlueprint(raw);
    if(!args.origin&&!args.autoSite&&!args.requireFoundation&&!args.hit&&!args.materials?.length)return preview;
    const s=await select(args.instanceId);const error=checkServer(s);if(error)return error;
    const p=await locate(s,args);if(p.error)return p;
    const a=await assess(s,p);if(!a.ok)return a;
    const previewId=randomUUID();keep(previews,previewId,{placement:p,assessment:a,created:Date.now()},24);
    return {...preview,previewId,placement:identity(s,p.placed,p.dimension),site:p.site,worldChecked:true,writePerformed:false,...brief(a,args)};
  });
  register('build_blueprint','Submit one mixed-material job. Omit origin to survey near the player, or use a bound previewId. Never choose a substitute for a requested foundation.',{...designRef,...placement,...wait,previewId:id.optional(),overwrite:z.boolean().optional()},live((s,a)=>once(s,a,'build',()=>instantiate(s,a))));
  register('build_house','Design and build a residence in one call. On a server with no players provide an anchor or origin. The host may pass extracted reference features.',{...placement,...wait,prompt:blueprintSchema.prompt,design:blueprintSchema.design,reference:blueprintSchema.reference},live((s,a)=>once(s,a,'house',async()=>{
    const created=createBlueprint({prompt:a.prompt,design:a.design,reference:a.reference,requireFoundation:a.requireFoundation});if(!created.ok)return created;
    return {...await instantiate(s,{...a,blueprintId:created.blueprintId,revision:created.revision,waitMs:a.waitMs??10000,verify:a.verify??true}),design:created};
  })));
  register('batch_edit','Submit explicit world-coordinate edits. Unlisted blocks stay untouched. Occupied blocks require overwrite.',{instanceId,dimension,...wait,palette:z.array(spec).min(1).max(100000),edits:z.array(edit).min(1).max(100000),protect:z.array(region).max(256).optional(),overwrite:z.boolean().optional()},live(async(s,a)=>{
    const task=await submitLarge(s,a);if(!task.taskId||!a.waitMs)return task;
    return {...await waitFor(s,task.taskId,a.waitMs),requestId:task.requestId,upload:task.upload};
  }));
  for(const [name,paths] of [['verify_build',true],['diff_blueprint',false]])register(name,'Compare immutable design and fresh world state. Pass a taskId or a blueprint revision and exact transform.',lookup,live(async(s,a)=>{
    if(!a.taskId&&!a.origin)return failure('explicit_placement_required');const p=await locate(s,{...a,exactTransform:true});return p.error?p:verify(s,p,a,paths);
  }));
  register('repair_blueprint','One bounded repair pass and fresh verification. Only listed design differences are eligible. Occupied blocks need explicit overwrite.',{...lookup,...wait,positions:z.array(triple).optional(),clearObstructions:z.boolean().optional().describe("Explicitly clear only listed obstructed keepClear positions after a fresh survey. Never clears containers, fluids or protected cells."),overwrite:z.boolean().optional()},live((s,a)=>{
    if(!a.taskId&&!a.origin)return failure('explicit_placement_required');return once(s,a,'repair',()=>instantiate(s,{...a,exactTransform:true,waitMs:a.waitMs??10000},true));
  }));
  for(const [name,path] of [['pause_task','/v1/tasks/pause'],['resume_task','/v1/tasks/resume'],['undo_build','/v1/build/undo']])register(name,'Control a job in the selected world session. Undo preserves intervening changes and reports conflicts.',{instanceId,taskId:id,requestId,waitMs:wait.waitMs},args=>isProject(args.taskId)?projectControl(name,args):live(async(s,a)=>{
    const job=await call(s,path,a);return job.taskId&&name==='undo_build'&&a.waitMs?{...await waitFor(s,job.taskId,a.waitMs),requestId:job.requestId}:job;
  })(args));
  register('request_status','Look up the original receipt after a lost response without repeating the write.',{instanceId,requestId:id},async a=>{if(hasReceipt(a.requestId))return projectControl('request_status',a);const s=await select(a.instanceId);return modern(s)?call(s,'/v1/requests/get',a):failure('unsupported_capability');});
  register('capture_views','Capture loaded camera poses on a paired client after animation settles. Does not teleport the player.',{instanceId,clientInstanceId:id,dimension,views:z.array(z.object({x:z.number(),y:z.number(),z:z.number(),yaw:z.number(),pitch:z.number().min(-90).max(90)})).min(1).max(8)},live(capture));
}

