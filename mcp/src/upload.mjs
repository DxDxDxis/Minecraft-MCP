import {createHash} from 'node:crypto';
import {z} from 'zod/v4';
import {createBlueprint} from './blueprints.mjs';

// Host -> MCP is a different transport from MCP -> game. Neither step writes a partial design.
const uploads=new Map();
const error=(error,extra={})=>({ok:false,error,...extra});
const ttl=5*60_000;
export const partSchema={
  uploadId:z.string().min(1).max(128),index:z.int().min(0).max(127),total:z.int().min(1).max(128),
  sha256:z.string().regex(/^[0-9a-f]{64}$/),data:z.string().min(4).max(960000).describe('Base64 of one byte slice of a UTF-8 minecraft_create_blueprint argument object.'),
};
export function uploadBlueprint({uploadId,index,total,sha256,data}){
  for(const [k,v] of uploads)if(Date.now()-v.updated>ttl)uploads.delete(k);
  if(index>=total)return error('invalid_part');
  const bytes=Buffer.from(data,'base64');if(!bytes.length||bytes.toString('base64')!==data)return error('invalid_base64');
  const entry=uploads.get(uploadId)??{parts:new Map(),bytes:0,sha256,total};
  if(entry.total!==total||entry.sha256!==sha256)return error('part_conflict');
  const digest=createHash('sha256').update(bytes).digest('hex');
  if(entry.hashes)return entry.hashes.get(index)===digest?entry.result:error('part_conflict');
  if(entry.parts.has(index)&&!entry.parts.get(index).equals(bytes))return error('part_conflict');
  if(!entry.parts.has(index)){
    if(!uploads.has(uploadId)&&uploads.size>=64)return error('upload_busy');
    if(entry.bytes+bytes.length>32*1024*1024||[...uploads.values()].reduce((n,v)=>n+v.bytes,bytes.length)>64*1024*1024)return error('upload_too_large');
    entry.parts.set(index,bytes);entry.bytes+=bytes.length;
  }
  entry.updated=Date.now();uploads.set(uploadId,entry);
  const indices=Array.from({length:total},(_,i)=>i),missing=indices.filter(i=>!entry.parts.has(i));
  if(missing.length)return {ok:true,complete:false,uploadId,received:entry.parts.size,missing,writePerformed:false};
  const raw=Buffer.concat(indices.map(i=>entry.parts.get(i)));
  if(createHash('sha256').update(raw).digest('hex')!==sha256){uploads.delete(uploadId);return error('digest_mismatch');}
  let args;try{args=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{uploads.delete(uploadId);return error('invalid_blueprint_json');}
  entry.hashes=new Map([...entry.parts].map(([i,part])=>[i,createHash('sha256').update(part).digest('hex')]));
  entry.parts.clear();entry.bytes=0;
  entry.result={...createBlueprint(args),uploadId,complete:true,writePerformed:false};return entry.result;
}
