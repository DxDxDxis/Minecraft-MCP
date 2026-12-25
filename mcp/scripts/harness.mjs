import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/index.mjs';
import { invalidateDiscovery } from '../src/bridge.mjs';

export async function harness(invoke){
  const previous=globalThis.fetch,requests=[];
  globalThis.fetch=async(url,opts)=>{
    const {pathname:path,port}=new URL(url);const body=opts.body?JSON.parse(opts.body):undefined;
    requests.push({port,path,body,bytes:Buffer.byteLength(opts.body??'')});
    const side=port==='8765'?'server':'client';
    const defaults={ok:true,instanceId:side,side,worldSession:'test-session',protocolVersion:'2',operations:['build','snapshot','terrain'],limits:{maxScanBlocks:10000},permissions:{observe:true,world:true,automation:true}};
    const result=await invoke?.({port,path,body,defaults,requests});
    return new Response(JSON.stringify(result??(path==='/health'||path==='/v1/capabilities'?defaults:{ok:true,changed:true})),{status:200});
  };
  invalidateDiscovery();
  const server=createMcpServer(),client=new Client({name:'test',version:'1.0'}),[a,b]=InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a),client.connect(b)]);
  return {requests,client,tool:(name,args={})=>client.callTool({name:'minecraft_'+name,arguments:args}),
    async close(){await client.close();await server.close();globalThis.fetch=previous;invalidateDiscovery();}};
}
export const air={block:'minecraft:air',state:{},collision:[],fluid:'',air:true,sturdy:false,replaceable:true,blockEntity:false};
export const solid={block:'minecraft:stone',state:{},collision:[[0,0,0,1,1,1]],fluid:'',air:false,sturdy:true,replaceable:false,blockEntity:false};
export const single={instanceId:'server',x:5,y:64,z:2,block:'minecraft:stone'};
