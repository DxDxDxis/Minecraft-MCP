import {AsyncLocalStorage} from 'node:async_hooks';
import { randomUUID, createHash } from 'node:crypto';

export const DEFAULT_BRIDGE_URLS = Object.freeze(['http://127.0.0.1:8765','http://127.0.0.1:8766']);
const endpoints = [...new Set((process.env.MINECRAFT_MCP_BRIDGE_URLS || process.env.MINECRAFT_MCP_BRIDGE_URL || DEFAULT_BRIDGE_URLS.join(','))
  .split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean))];
const token = process.env.MINECRAFT_MCP_TOKEN || '';
const timeout = Math.max(500, Number(process.env.MINECRAFT_MCP_TIMEOUT_MS) || 15000);
const ttl = Math.max(0, Number(process.env.MINECRAFT_MCP_DISCOVERY_MS ?? 15000));
const contexts=new AsyncLocalStorage();
export const newMetrics=()=>({probes:0,business:0,elapsedMs:0,sentBytes:0,receivedBytes:0,active:0,peakConcurrency:0});
const metrics=newMetrics();
export const withMetrics=(task,fn)=>contexts.run(task,fn);
export const bridgeMetrics = () => ({...metrics});
let cache, pending;
export function invalidateDiscovery() { cache = undefined; }
export async function requestBridge(url,path,body,method = body === undefined ? 'GET' : 'POST',probe=false) {
  const headers = {accept:'application/json'};
  if (token) headers['X-Minecraft-MCP-Token'] = token;
  if (body !== undefined) headers['content-type']='application/json';
  const encoded = body === undefined ? undefined : JSON.stringify(body);
  const length = Buffer.byteLength(encoded ?? '');
  if (length > 1_000_000) return {ok:false,error:'request_too_large',bytes:length};
  const start = performance.now();
  const counters=[metrics,contexts.getStore()].filter(Boolean);
  for(const m of counters){m[probe?'probes':'business']++;m.sentBytes+=length;m.active++;m.peakConcurrency=Math.max(m.peakConcurrency,m.active);}
  try {
    const response = await fetch(url+path,{method,headers,body:encoded,signal:AbortSignal.timeout(timeout)});
    const text = await response.text(); for(const m of counters)m.receivedBytes+=Buffer.byteLength(text);
    let value;
    try { value = JSON.parse(text); } catch { return {ok:false,error:'invalid_bridge_response',status:response.status}; }
    if (!value || typeof value !== 'object') return {ok:false,error:'invalid_bridge_response'};
    return response.ok ? value : {...value,ok:false,status:response.status};
  } catch (e) {
    return {ok:false,error:['AbortError','TimeoutError'].includes(e.name)?'bridge_timeout':'bridge_unreachable',message:e.message};
  } finally { for(const m of counters){m.elapsedMs+=performance.now()-start;m.active--;} }
}
export async function discoverInstances(force=true) {
  if (pending) return pending;
  if (!force && cache && performance.now() < cache.expires) return cache.instances;
  pending = Promise.all(endpoints.map(async endpoint=>{
    const health = await requestBridge(endpoint,'/health',undefined,'GET',true);
    if (!health.ok) return {endpoint,online:false,error:health.error,message:health.message};
    const capabilities = await requestBridge(endpoint,'/v1/capabilities',undefined,'GET',true);
    if (!capabilities.ok || health.instanceId !== capabilities.instanceId || (health.worldSession && health.worldSession !== capabilities.worldSession))
      return {endpoint,online:false,error:capabilities.error || 'instance_changed'};
    return {...health,endpoint,online:true,capabilities,worldSession:capabilities.worldSession};
  })).then(instances=>{
    cache = {instances,expires:performance.now()+ttl}; return instances;
  }).finally(()=>{pending=undefined;});
  return pending;
}
export async function chooseInstance(instanceId, force=false) {
  const available = await discoverInstances(force);
  const live = available.filter(x=>x.online);
  if (instanceId) {
    const found = live.find(x=>x.instanceId===instanceId);
    if (!found && !force) return chooseInstance(instanceId,true);
    return found ?? {ok:false,error:'instance_not_found',instanceId,available};
  }
  if (live.length===1) return live[0];
  return {ok:false,error:live.length?'instance_required':'no_game_instance',available};
}
export async function chooseServer(instanceId,force=false) {
  if(instanceId){const s=await chooseInstance(instanceId,force);return !s.online||s.side==='server'?s:{ok:false,error:'server_instance_required'};}
  const servers=(await discoverInstances(force)).filter(s=>s.online&&s.side==='server');
  if(servers.length===1)return servers[0];
  return {ok:false,error:servers.length?'instance_required':'no_game_instance',available:servers.map(({instanceId,world,loader})=>({instanceId,world,loader}))};
}
export const modern = selected => Number(selected?.capabilities?.protocolVersion) >= 2 && !!selected.worldSession;
const writePaths = new Set(['/v1/world/set_block','/v1/world/fill','/v1/command','/v1/tasks','/v1/tasks/cancel','/v1/tasks/pause','/v1/tasks/resume','/v1/build','/v1/build/undo','/v1/build/commit','/v1/player/action']);
const uncertain = new Set(['bridge_timeout','bridge_unreachable','invalid_bridge_response','execution_unknown']);
export async function call(selected,path,body={},method='POST') {
  if (!selected?.online) return selected;
  const {instanceId:ignored,...args} = body;
  const write = writePaths.has(path);
  const v2 = modern(selected);
  if (!v2 && write) {
    // A v1 bridge cannot enforce a session token. Never use a stale selection for a mutation.
    const live = await chooseInstance(selected.instanceId,true);
    if (!live.online || live.endpoint !== selected.endpoint || live.worldSession!==selected.worldSession) return {ok:false,error:'instance_changed'};
  }
  if (v2) {
    if (path.startsWith('/v1/world/') || path==='/v1/build' || path==='/v1/build/commit' || (path==='/v1/tasks' && ['fill','fill_region'].includes(args.type))) args.dimension ||= 'minecraft:overworld';
    args.expectedInstanceId=selected.instanceId; args.expectedWorldSession=selected.worldSession;
    if (args.dimension) args.expectedDimension=args.dimension;
    if (write) args.requestId ||= randomUUID();
  }
  let value = await requestBridge(selected.endpoint,path,method==='GET'?undefined:args,method);
  if (method==='GET' && value.ok && (value.instanceId!==selected.instanceId || (v2 && selected.worldSession!==value.worldSession))) value={ok:false,error:'instance_changed'};
  if (uncertain.has(value.error) || ['instance_changed','session_changed','dimension_changed','unauthorized'].includes(value.error)) invalidateDiscovery();
  if (v2 && write && uncertain.has(value.error)) {
    const status=await requestBridge(selected.endpoint,'/v1/requests/get',{requestId:args.requestId,expectedInstanceId:selected.instanceId,expectedWorldSession:selected.worldSession});
    if (status.ok && status.result) return {...status.result,recovered:true,requestId:args.requestId};
    return {...value,requestId:args.requestId,outcome:'unknown',lookup:status.error ?? 'pending',retrySafe:false};
  }
  if (v2 && write) value.requestId=args.requestId;
  if (path==='/v1/capabilities' && value.ok) selected.capabilities=value;
  return value;
}
export async function submitLarge(selected,body) {
  const requestId=body.requestId || randomUUID();
  const bytes=Buffer.from(JSON.stringify({...body,requestId}));
  if (bytes.length < 990000) return call(selected,'/v1/build',{...body,requestId});
  if (bytes.length > 32*1024*1024) return {ok:false,error:'upload_too_large'};
  const size=735000, total=Math.ceil(bytes.length/size);
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const uploadId=randomUUID();
  for (let index=0;index<total;index++) {
    const part={uploadId,index,total,sha256,data:bytes.subarray(index*size,(index+1)*size).toString('base64')};
    let res=await call(selected,'/v1/build/part',part);
    if (uncertain.has(res.error)) res=await call(selected,'/v1/build/part',part);
    if (!res.ok) return {...res,uploadId,index,total,requestId};
  }
  const result=await call(selected,'/v1/build/commit',{uploadId,sha256,requestId,dimension:body.dimension});
  return {...result,upload:{uploadId,total,bytes:bytes.length}};
}
export function result(value) {
  const keys=['ok','error','message','status','requestId','reportId','previewId','dimension','entryDoor','bounds','counts','checks','taskId','blueprintId','revision','snapshotId','known','count','changed','verified','nextCursor','summary','conflicts','issueCount','coverage','estimatedEdits'];
  const full=JSON.stringify(value);
  const text=full.length<1500 ? full : JSON.stringify({...Object.fromEntries(keys.filter(k=>k in value).map(k=>[k,value[k]])),details:'structuredContent'});
  return {content:[{type:'text',text}],structuredContent:value,...(value.ok===false?{isError:true}:{})};
}

