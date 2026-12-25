package com.minecraftmcp.common;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Function;

/** Loopback-only HTTP bridge. The client handler performs game access on its own main thread. */
public final class McpHttpServer implements AutoCloseable {
    public static final int DEFAULT_PORT=8765, DEFAULT_CLIENT_PORT=8766;
    private static final Gson JSON=new Gson();
    private final HttpServer server;
    private final ExecutorService executor=Executors.newVirtualThreadPerTaskExecutor();
    private final String instanceId=UUID.randomUUID().toString();
    private final RequestLedger ledger=new RequestLedger();
    private final String token;
    private final GameBridge bridge;
    private final Function<Map<String,Object>,Map<String,Object>> player;
    private final String loader,version,dimension;

    public McpHttpServer(GameBridge bridge,int port,String token,String loader,String version)throws IOException{
        this(bridge,port,token,loader,version,"",null);
    }
    private McpHttpServer(GameBridge bridge,int port,String token,String loader,String version,String dimension,
                          Function<Map<String,Object>,Map<String,Object>> player)throws IOException {
        this.bridge=bridge;this.token=token;this.loader=loader;this.version=version;this.dimension=dimension;this.player=player;
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",port),0);
        server.setExecutor(executor);server.createContext("/",this::handle);
    }
    public static McpHttpServer open(String loader,String loaderVersion,String side,String worldName,
                                     Executor executor,Function<Map<String,Object>,Map<String,Object>> handler){
        var cfg=McpConfig.current();
        try{var h=new McpHttpServer(null,cfg.clientPort(),cfg.token(),loader,loaderVersion,worldName,handler);h.start();
            System.err.println("[minecraft-mcp] "+loader+" "+side+" bridge listening on 127.0.0.1:"+h.port());return h;}
        catch(IOException e){System.err.println("[minecraft-mcp] client bridge unavailable: "+e);return null;}
    }
    public void start(){server.start();}
    public int port(){return server.getAddress().getPort();}
    @Override public void close(){server.stop(0);executor.shutdownNow();}
    private String clientSession(){String paired=BuildMotion.pairedSession();return paired==null||paired.isEmpty()?instanceId:paired;}
    private Map<String,Object> clientInfo(boolean capabilities){
        Map<String,Object> r=new LinkedHashMap<>();r.put("ok",true);r.put("service","minecraft-mcp-bridge");r.put("side","client");
        r.put("instanceId",instanceId);r.put("worldSession",clientSession());r.put("paired",!clientSession().equals(instanceId));
        r.put("loader",loader);r.put("loaderVersion",version);r.put("world",dimension);r.put("dimension",dimension);r.put("running",true);
        r.put("modVersion",BuildMotion.modVersion());
        if(capabilities){r.put("protocolVersion","2");r.put("operations",List.of("player_action","capture_views"));r.put("motion",BuildMotion.stats());
            r.put("motionFeatures",Map.of("channel","motion_v2","intent","intent_v2","adaptive",true,"taskActivity",true));
            r.put("capture",BuildMotion.camera());
            r.put("permissions",Map.of("configured",McpConfig.permissionList(),"default","observe","player_observe",McpConfig.permitted("player_observe"),"player",McpConfig.permitted("player"),"player_command",McpConfig.permitted("player_command")));}
        return r;
    }
    private boolean authorized(HttpExchange ex){return token.isEmpty()||token.equals(ex.getRequestHeaders().getFirst("Authorization"))||token.equals(ex.getRequestHeaders().getFirst("X-Minecraft-MCP-Token"));}
    private void handle(HttpExchange ex)throws IOException{
        String path=ex.getRequestURI().getPath();
        try{
            if(!authorized(ex)){respond(ex,401,Map.of("ok",false,"error","unauthorized"));return;}
            if("/health".equals(path)||"/v1/capabilities".equals(path)){
                boolean caps=path.endsWith("capabilities");respond(ex,200,bridge==null?clientInfo(caps):caps?bridge.capabilities():bridge.health());return;
            }
            if(!"POST".equals(ex.getRequestMethod())){respond(ex,405,Map.of("ok",false,"error","method_not_allowed"));return;}
            byte[] bytes=ex.getRequestBody().readNBytes(1_000_001);
            if(bytes.length>1_000_000){respond(ex,413,Map.of("ok",false,"error","request_too_large"));return;}
            Map<String,Object> body=JSON.fromJson(new String(bytes,StandardCharsets.UTF_8),new TypeToken<Map<String,Object>>(){}.getType());
            if(body==null)throw new IllegalArgumentException("JSON object required");
            Map<String,Object> result;
            if(bridge!=null)result=bridge.request(path,body);
            else if(!instanceId.equals(body.get("expectedInstanceId"))||!clientSession().equals(body.get("expectedWorldSession")))result=Map.of("ok",false,"error","session_changed");
            else if(body.containsKey("dimension")&&!dimension.equals(body.get("dimension"))||body.containsKey("expectedDimension")&&!dimension.equals(body.get("expectedDimension")))result=Map.of("ok",false,"error","dimension_changed");
            else if(path.equals("/v1/requests/get"))result=ledger.lookup(body);
            else if(!path.equals("/v1/player/action"))result=Map.of("ok",false,"error","not_found");
            else if(Set.of("state","inventory","screenshot","capture_view").contains(String.valueOf(body.get("action"))))result=player.apply(body);
            else result=ledger.run(path,body,()->player.apply(body));
            respond(ex,"not_found".equals(result.get("error"))?404:200,result);
        }catch(RuntimeException e){respond(ex,400,Map.of("ok",false,"error","invalid_request","message",String.valueOf(e.getMessage())));}
        finally{ex.close();}
    }
    public static void respond(HttpExchange ex,int status,Map<String,Object> value)throws IOException{
        byte[] bytes=JSON.toJson(value).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type","application/json; charset=utf-8");ex.getResponseHeaders().set("Cache-Control","no-store");
        ex.sendResponseHeaders(status,bytes.length);try(var stream=ex.getResponseBody()){stream.write(bytes);}
    }
}
