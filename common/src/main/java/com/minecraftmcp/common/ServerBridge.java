package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

/** All world access, including task state transitions, runs on the owning game's thread. */
public final class ServerBridge implements GameBridge {
    private static volatile ServerBridge current;
    private final String instanceId=uuid(), session=uuid();
    private final MinecraftServer server;
    private final String loader,loaderVersion;
    private final RequestLedger ledger=new RequestLedger();
    private final ArrayDeque<Map<String,Object>> log=new ArrayDeque<>();
    private final BuildQueue builds=new BuildQueue(this);
    private final Map<String,Map<String,Object>> commands=new LinkedHashMap<>();
    private final Map<UUID,Intent> actions=new HashMap<>();
    private long cursor;
    private McpHttpServer http;
    private static final Set<String> WRITES=Set.of("/v1/world/set_block","/v1/world/fill","/v1/tasks","/v1/command","/v1/tasks/pause","/v1/tasks/resume","/v1/tasks/cancel","/v1/build","/v1/build/commit","/v1/build/undo");
    private static final Set<String> TARGETED=Set.of("/v1/world/set_block","/v1/world/fill","/v1/build","/v1/build/commit");
    private ServerBridge(MinecraftServer s,String loader,String version){server=s;this.loader=loader;loaderVersion=version;}
    public static String worldSession(){var b=current;return b==null?"":b.session;}
    public static synchronized void start(MinecraftServer s,String loader,String version){
        if(current!=null)stop(current.server);
        current=new ServerBridge(s,loader,version);current.restartHttp();
    }
    public static synchronized void stop(MinecraftServer s){
        var b=current;if(b==null||b.server!=s)return;b.builds.interruptAll();current=null;
        if(b.http!=null)b.http.close();BuildMotion.stop();
    }
    public static void reloadConfiguration(){var b=current;if(b!=null)b.server.execute(()->{if(current==b)b.restartHttp();});}
    private void restartHttp(){
        if(http!=null)http.close();http=null;
        try{var cfg=McpConfig.current();http=new McpHttpServer(this,cfg.serverPort(),cfg.token(),loader,loaderVersion);http.start();
            event("bridge_started",Map.of("port",http.port()));System.err.println("[minecraft-mcp] "+loader+" bridge listening on 127.0.0.1:"+http.port());}
        catch(IOException e){System.err.println("[minecraft-mcp] failed to start HTTP bridge: "+e);}
    }
    public static void tick(MinecraftServer s){
        var b=current;if(b==null||b.server!=s)return;
        if(s.isDedicatedServer()&&s.getTickCount()%10==0)McpConfig.checkDedicatedPermissions();
        if(ACTIVE.get()!=null)ACTIVE.remove();
        b.actions.values().removeIf(a->s.getTickCount()-a.tick>5);
        b.builds.tick(s);BuildMotion.flush(s,b.session);
    }
    private Map<String,Object> onServer(Supplier<Map<String,Object>> action){
        if(server.isSameThread())return action.get();
        CompletableFuture<Map<String,Object>> future=new CompletableFuture<>();
        server.execute(()->{
            if(future.isCancelled())return;
            try{future.complete(current==this?action.get():error("session_changed"));}
            catch(Exception e){future.complete(exception(e));}
        });
        // Only the HTTP virtual thread waits. A caller timing out can still query the actual receipt.
        try{return future.get(60,TimeUnit.SECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();return error("execution_unknown");}
        catch(Exception e){future.cancel(false);return error("execution_unknown");}
    }
    static String uuid(){return UUID.randomUUID().toString();}
    static Map<String,Object> ok(){return new LinkedHashMap<>(Map.of("ok",true));}
    static Map<String,Object> error(String code){return error(code,code);}
    static Map<String,Object> error(String code,String msg){return new LinkedHashMap<>(Map.of("ok",false,"error",code,"message",msg));}
    static Map<String,Object> denied(String permission){return error("permission_denied","Disabled in mod settings: "+permission);}
    static Map<String,Object> exception(Exception e){String message=String.valueOf(e.getMessage());String code=message.split(":",2)[0];return error(code.matches("[a-z_]{1,60}")?code:"invalid_request",message);}
    static String text(Map<String,Object> m,String key,String fallback){return Objects.toString(m.get(key),fallback);}
    static int integer(Object value){if(!(value instanceof Number n)||!Double.isFinite(n.doubleValue())||n.doubleValue()!=n.intValue())throw new IllegalArgumentException("integer_required");return n.intValue();}
    static int number(Map<String,Object> m,String key,int fallback){return m.containsKey(key)?integer(m.get(key)):fallback;}
    @SuppressWarnings("unchecked") static Map<String,Object> obj(Object o){if(!(o instanceof Map<?,?>))throw new IllegalArgumentException("object_required");return (Map<String,Object>)o;}
    static List<?> list(Object v){if(!(v instanceof List<?> l))throw new IllegalArgumentException("array_required");return l;}
    static BlockPos pos(Object o){
        if(o instanceof List<?> l&&l.size()==3)return new BlockPos(integer(l.get(0)),integer(l.get(1)),integer(l.get(2)));
        var m=obj(o);return new BlockPos(integer(m.get("x")),integer(m.get("y")),integer(m.get("z")));
    }
    static List<Integer> xyz(BlockPos p){return List.of(p.getX(),p.getY(),p.getZ());}
    static String id(BlockState state){return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();}
    static String dimension(ServerLevel w){return w.dimension().location().toString();}
    static boolean permitted(String p){return McpConfig.permitted(p);}
    static boolean valid(ServerLevel w,BlockPos p){return w.isInWorldBounds(p)&&w.getWorldBorder().isWithinBounds(p);}
    static void check(ServerLevel w,BlockPos p){if(!valid(w,p))throw new IllegalArgumentException("invalid_position: "+xyz(p));if(!w.hasChunkAt(p))throw new IllegalArgumentException("chunk_not_loaded: "+xyz(p));}
    private ServerLevel world(Map<String,Object> req){
        var key=ResourceKey.create(net.minecraft.core.registries.Registries.DIMENSION,ResourceLocation.parse(text(req,"dimension","minecraft:overworld")));
        var w=server.getLevel(key);if(w==null)throw new IllegalArgumentException("dimension_not_loaded");return w;
    }
    @SuppressWarnings({"unchecked","rawtypes"}) static BlockState parse(Map<String,Object> spec){
        String name=text(spec,"block","");if(name.isBlank())throw new IllegalArgumentException("block_required");
        Block b=BuiltInRegistries.BLOCK.getOptional(ResourceLocation.parse(name)).orElseThrow(()->new IllegalArgumentException("unknown_block: "+name));
        BlockState state=b.defaultBlockState();
        for(var e:obj(spec.getOrDefault("state",Map.of())).entrySet()){
            Property prop=b.getStateDefinition().getProperty(e.getKey());
            if(prop==null)throw new IllegalArgumentException("unknown_block_property: "+e.getKey());
            Optional value=prop.getValue(String.valueOf(e.getValue()));
            if(value.isEmpty())throw new IllegalArgumentException("invalid_block_property_value: "+e);
            state=state.setValue(prop,(Comparable)value.get());
        }
        return state;
    }
    void event(String type,Map<String,Object> fields){
        var e=new LinkedHashMap<>(fields);e.put("cursor",cursor++);e.put("type",type);e.put("gameTime",server.overworld().getGameTime());
        log.addLast(e);if(log.size()>1000)log.removeFirst();
    }
    private Map<String,Object> events(Map<String,Object> req){
        int limit=Math.max(1,Math.min(200,number(req,"limit",50)));long oldest=cursor-log.size();
        long start=req.get("cursor") instanceof Number n?Math.max(0,n.longValue()):Math.max(0,cursor-limit);
        long next=Math.max(oldest,Math.min(cursor,start));var out=new ArrayList<Map<String,Object>>();
        for(var e:log)if((long)e.get("cursor")>=next&&out.size()<limit)out.add(e);
        var r=ok();r.put("cursor",start);r.put("nextCursor",next+out.size());r.put("events",out);r.put("worldSession",session);r.put("oldestCursor",oldest);
        if(start<oldest||start>cursor){r.put("gap",true);r.put("missing",List.of(Math.min(start,next),Math.max(start,next)-1));r.put("resync","Rescan affected regions. Events only cover attributed MCP changes.");}
        return r;
    }
    @Override public Map<String,Object> health(){return onServer(()->{
        var r=ok();r.put("service","minecraft-mcp-bridge");r.put("instanceId",instanceId);r.put("worldSession",session);r.put("loader",loader);r.put("loaderVersion",loaderVersion);r.put("side","server");r.put("minecraftVersion",server.getServerVersion());r.put("running",server.isRunning());r.put("players",server.getPlayerCount());r.put("port",http==null?0:http.port());r.put("world",server.getWorldData().getLevelName());return r;
    });}
    @Override public Map<String,Object> capabilities(){return onServer(()->{
        var r=health();var c=McpConfig.current();r.put("protocolVersion","2");r.put("modVersion",BuildMotion.modVersion());
        r.put("buildFeatures",Map.of("playerGuard",true,"replaceAtWrites",true,"expectedState",true,"perEditExpected",true,
            "taskPages",true,"selectiveRestore",true,"anchorPlayer",true,"historyScope","worldSession","sectionRevision",false));
        r.put("surveyFeatures",Map.of("topBlock",true,"topReplaceable",true,"topFluid",true,"topBlockEntity",true,
            "shortGrass",true,"supportReason",true,"sectionRevision",false,"sparseWindows",false));
        r.put("motionFeatures",Map.of("channel","motion_v2","intent","intent_v2","batchSize",512));
        r.put("history",builds.historyLimits());
        r.put("operations",List.of("state","set_block","fill_region","scan_blocks","execute_command","tasks","events","snapshot","terrain","build","pause","resume","undo","motion_v2","request_status","task_detail"));
        r.put("transfer",Map.of("maxParts",128,"maxAssembledBytes",32*1024*1024,"uploadLifetimeSeconds",300,"retainedReceipts",4096,"scope","worldSession"));
        r.put("permissions",Map.of("observe",c.observe(),"world",c.world(),"automation",c.automation(),"command",c.command()));
        var limits=Map.<String,Object>of("maxFillBlocks",c.maxFillBlocks(),"maxScanBlocks",c.maxScanBlocks(),"synchronousFillBlocks",c.synchronousFillBlocks(),"fillBlocksPerTick",c.fillBlocksPerTick(),"tickBudgetMs",c.tickBudgetMs(),"adaptive",c.adaptive(),"scanStep",c.scanStep(),"scanDetails",c.scanDetails(),"incremental",c.incremental(),"requestBytes",1000000);
        r.put("limits",limits);var safety=new LinkedHashMap<>(limits);safety.put("bind","127.0.0.1");safety.put("tokenConfigured",!c.token().isEmpty());r.put("safety",safety);
        var dimensions=new ArrayList<>();for(var w:server.getAllLevels()){var border=w.getWorldBorder();dimensions.add(Map.of("id",dimension(w),"minY",w.getMinBuildHeight(),"maxY",w.getMaxBuildHeight()-1,"minX",border.getMinX(),"maxX",border.getMaxX(),"minZ",border.getMinZ(),"maxZ",border.getMaxZ()));}r.put("dimensions",dimensions);
        r.put("pairBy","worldSession + dimension");r.put("performance",builds.metrics(server));return r;
    });}
    @Override public Map<String,Object> request(String path,Map<String,Object> req){
        if(!instanceId.equals(req.get("expectedInstanceId")))return error("instance_changed");
        if(!session.equals(req.get("expectedWorldSession"))||current!=this)return error("session_changed");
        if(path.equals("/v1/requests/get"))return permitted("observe")?ledger.lookup(req):denied("observe");
        if(path.equals("/v1/build/part")){
            for(String p:List.of("world","automation","observe"))if(!permitted(p))return denied(p);
            return ledger.part(req);
        }
        if(TARGETED.contains(path)&&(!req.containsKey("dimension")||!Objects.equals(req.get("dimension"),req.get("expectedDimension"))))return error("dimension_changed");
        Supplier<Map<String,Object>> action=()->{
            var data=path.equals("/v1/build/commit")?ledger.assemble(req):req;
            return onServer(()->dispatch(path,data));
        };
        if(WRITES.contains(path)){
            if(path.startsWith("/v1/tasks")||path.startsWith("/v1/build")){if(!permitted("automation"))return denied("automation");}
            if(path.startsWith("/v1/build")&&!permitted("observe"))return denied("observe");
            if((TARGETED.contains(path)||path.equals("/v1/build/undo"))&&!permitted("world"))return denied("world");
            return ledger.run(path,req,action);
        }
        return action.get();
    }
    private Map<String,Object> dispatch(String path,Map<String,Object> req){
        if(current!=this)return error("session_changed");
        if(req.containsKey("expectedDimension")&&!Objects.equals(req.get("dimension"),req.get("expectedDimension")))return error("dimension_changed");
        if(path.equals("/v1/world/set_block")||path.equals("/v1/world/fill")){
            if(!permitted("world"))return denied("world");return builds.direct(world(req),req,path.endsWith("set_block"));
        }
        if(path.equals("/v1/command"))return command(req,uuid());
        if(path.startsWith("/v1/tasks")||path.startsWith("/v1/build")){
            if(!permitted("automation"))return denied("automation");
            String id=text(req,"taskId","");
            if(path.equals("/v1/tasks/detail"))return permitted("observe")?builds.detail(id,req):denied("observe");
            if(path.startsWith("/v1/tasks/")&&!Set.of("/v1/tasks/get","/v1/tasks/pause","/v1/tasks/resume","/v1/tasks/cancel").contains(path))return error("not_found");
            if(path.startsWith("/v1/tasks/"))return commands.containsKey(id)?commands.get(id):builds.control(id,path);
            if(path.equals("/v1/tasks")&&Set.of("command","execute_command").contains(text(req,"type",""))){
                id=uuid();var result=command(req,id);if(!result.containsKey("submitted"))return result;
                var task=ok();task.put("taskId",id);task.put("type","command");task.put("result",result);task.put("progress",1.0);task.put("status",Boolean.TRUE.equals(result.get("ok"))?"completed":"failed");commands.put(id,task);return task;
            }
            if(!permitted("world"))return denied("world");
            if(path.equals("/v1/tasks")){
                if(!Set.of("fill","fill_region").contains(text(req,"type","")))return error("unsupported_task");
                if(!req.containsKey("dimension")||!Objects.equals(req.get("dimension"),req.get("expectedDimension")))return error("dimension_changed");
                return builds.fill(world(req),req);
            }
            if(!permitted("observe"))return denied("observe");
            if(path.equals("/v1/build/undo"))return builds.undo(id,req);
            if(path.equals("/v1/build")||path.equals("/v1/build/commit"))return builds.submit(world(req),req);
            return error("not_found");
        }
        if(!permitted("observe"))return denied("observe");
        return switch(path){
            case "/v1/state" -> state(req);
            case "/v1/events" -> events(req);
            case "/v1/world/snapshot" -> survey(req,false);
            case "/v1/world/terrain" -> survey(req,true);
            case "/v1/world/scan" -> legacyScan(world(req),req);
            default -> error("not_found");
        };
    }
    private Map<String,Object> survey(Map<String,Object> req,boolean terrain){
        var r=new LinkedHashMap<>(terrain?WorldSurvey.terrain(world(req),req):WorldSurvey.scan(world(req),req));
        r.put("worldSession",session);return r;
    }
    private Map<String,Object> state(Map<String,Object> req){
        var r=ok();r.put("gameTime",server.overworld().getGameTime());r.put("dayTime",server.overworld().getDayTime());r.put("worldSession",session);
        List<String> dims=new ArrayList<>();for(var w:server.getAllLevels())dims.add(dimension(w));r.put("dimensions",dims);
        var players=new ArrayList<>();
        for(var p:server.getPlayerList().getPlayers()){
            var box=p.getBoundingBox();
            players.add(Map.of("name",p.getGameProfile().getName(),"uuid",p.getUUID().toString(),
                "dimension",p.level().dimension().location().toString(),"position",xyz(p.blockPosition()),
                "health",p.getHealth(),"food",p.getFoodData().getFoodLevel(),"yaw",p.getYRot(),"pitch",p.getXRot(),
                "spectator",p.isSpectator(),"bounds",List.of(box.minX,box.minY,box.minZ,box.maxX,box.maxY,box.maxZ)));
        }
        r.put("players",players);
        if(req.containsKey("x")||req.containsKey("y")||req.containsKey("z")){
            var w=world(req);var p=new BlockPos(number(req,"x",0),number(req,"y",0),number(req,"z",0));check(w,p);
            r.put("target",Map.of("dimension",dimension(w),"position",xyz(p),"block",id(w.getBlockState(p)),"biome",w.getBiome(p).unwrapKey().map(k->k.location().toString()).orElse("unknown")));
        }return r;
    }
    private Map<String,Object> legacyScan(ServerLevel w,Map<String,Object> req){
        var box=BuildQueue.box(w,req,McpConfig.current().maxScanBlocks());var blocks=new ArrayList<>();
        for(int x=box[0].getX();x<=box[1].getX();x++)for(int y=box[0].getY();y<=box[1].getY();y++)for(int z=box[0].getZ();z<=box[1].getZ();z++){var p=new BlockPos(x,y,z);check(w,p);var state=w.getBlockState(p);blocks.add(Map.of("position",xyz(p),"block",id(state),"state",state.toString()));}
        return Map.of("ok",true,"blocks",blocks,"count",blocks.size(),"dimension",dimension(w));
    }
    private Map<String,Object> command(Map<String,Object> req,String task){
        if(!permitted("command"))return denied("command");
        String cmd=text(req,"command","").trim().replaceFirst("^/","");if(cmd.isBlank())return error("invalid_request");
        // The command source is privileged. Only non-mutating built-ins are usable without world permission.
        if(!permitted("world")&&!cmd.matches("(?:minecraft:)?(?:list|seed|help|time query (?:day|gametime|daytime))"))return denied("world");
        int[] counts=new int[3];var source=server.createCommandSourceStack().withCallback((success,value)->{counts[0]++;if(success)counts[1]++;counts[2]+=value;});
        var scope=begin(task,"command");try{server.getCommands().performPrefixedCommand(source,cmd);}finally{finish(scope);}
        var r=ok();r.put("submitted",true);r.put("command",cmd);r.put("taskId",task);r.put("confirmed",counts[0]>0);r.put("successCount",counts[1]);r.put("value",counts[2]);r.put("changed",scope.changed);r.put("coverage","synchronous Level.setBlock only");
        if(counts[1]==0){r.put("ok",false);r.put("error",counts[0]==0?"command_unconfirmed":"command_failed");}
        event("command_executed",Map.of("taskId",task,"confirmed",counts[0]>0,"changed",scope.changed));return r;
    }
    private record Target(ServerLevel level,BlockPos pos){}
    private record Intent(String id,BlockPos hit,String face,String type,int tick){}
    private static final ThreadLocal<Scope> ACTIVE=new ThreadLocal<>();
    static final class Scope {
        final String task,phase;final Map<Target,BlockState> before=new LinkedHashMap<>();int changed;
        Scope(String task,String phase){this.task=task;this.phase=phase;}
    }
    static Scope begin(String task,String phase){var scope=new Scope(task,phase);ACTIVE.set(scope);return scope;}
    public static void capture(Level world,BlockPos pos){
        var scope=ACTIVE.get();if(scope==null||!(world instanceof ServerLevel w)||!w.hasChunkAt(pos))return;
        scope.before.putIfAbsent(new Target(w,pos.immutable()),w.getBlockState(pos));
    }
    @FunctionalInterface interface ChangeListener {void changed(ServerLevel world,BlockPos pos,BlockState before,BlockState after);}
    static void finish(Scope scope){finish(scope,null);}
    static void finish(Scope scope,ChangeListener listener){
        ACTIVE.remove();var b=current;if(b==null||scope==null)return;
        scope.before.forEach((t,old)->{var w=t.level;if(w.getServer()!=b.server||!w.hasChunkAt(t.pos))return;var actual=w.getBlockState(t.pos);
            if(old==actual)return;if(listener!=null)listener.changed(w,t.pos,old,actual);scope.changed++;b.changed(w,t.pos,old,actual,scope.task,scope.phase);});
    }
    void changed(ServerLevel w,BlockPos pos,BlockState old,BlockState actual,String task,String phase){
        if(old==actual)return;
        event("block_changed",Map.of("taskId",task,"source",phase,"dimension",dimension(w),"position",xyz(pos),"oldState",old.toString(),"state",actual.toString(),"block",id(actual),"worldSession",session));
        BuildMotion.change(w,pos,old,actual,task,phase);
    }
    public static void markAction(ServerPlayer player,String id,BlockPos hit,String face,String type){
        var b=current;if(b==null||player.getServer()!=b.server)return;
        b.actions.put(player.getUUID(),new Intent(id,hit,face,type,b.server.getTickCount()));
    }
    public static void beginPlayer(ServerPlayer player,BlockPos hit,String face,String type){
        var b=current;if(b==null||!b.server.isSameThread()||ACTIVE.get()!=null)return;
        var a=b.actions.remove(player.getUUID());if(a==null||!a.hit.equals(hit)||!a.face.equals(face)||!a.type.equals(type)||b.server.getTickCount()-a.tick>5)return;
        begin(a.id,"player_"+type);
    }
    public static void endPlayer(){var s=ACTIVE.get();if(s!=null&&s.phase.startsWith("player_"))finish(s);}
}
