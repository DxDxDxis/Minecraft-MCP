package com.minecraftmcp.common;

import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.Base64;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;


/** Client-side, current-player bridge. It never creates a fake player. */
public final class ClientBridge {
    private static volatile ClientBridge current;
    private final String loader;
    private final String loaderVersion;
    private McpHttpServer http;
    private Minecraft minecraft;
    private long tick;
    private long releaseAtTick=-1;
    private Object boundLevel;
    private long nextOpenTick;
    private CapturePose pose;
    private String captureSession;
    private boolean previousHud;
    public record CapturePose(double x,double y,double z,float yaw,float pitch,CompletableFuture<Map<String,Object>> result,int[] frames,long deadline) {
        public void rendered(){frames[0]++;}
    }
    public static CapturePose capturePose(){return current==null?null:current.pose;}
    public static void handoffNow(){if(current!=null){current.releaseControls();current.restoreView("handoff");}}
    private void restoreView(String why){
        if(pose==null)return;var old=pose;pose=null;minecraft.options.hideGui=previousHud;
        if(!old.result.isDone())old.result.complete(error("capture_cancelled",why));
    }
    private void advanceCapture(){
        if(pose==null)return;
        if(pose.result.isDone()||minecraft.level!=boundLevel||!captureReason().isEmpty()||
                !BuildMotion.pairedSession().equals(captureSession)||System.nanoTime()>pose.deadline||
                !minecraft.level.hasChunkAt(BlockPos.containing(pose.x,pose.y,pose.z))||
                minecraft.player.distanceToSqr(pose.x,pose.y,pose.z)>128*128){restoreView("world, permission, camera or timeout");return;}
        if(pose.frames[0]<2)return;
        try{var r=new LinkedHashMap<>(screenshot());r.put("camera",Map.of("x",pose.x,"y",pose.y,"z",pose.z,"yaw",pose.yaw,"pitch",pose.pitch,"fov",minecraft.options.fov().get()));r.put("gameTime",minecraft.level.getGameTime());pose.result.complete(r);}
        catch(RuntimeException ex){pose.result.complete(error("capture_failed",String.valueOf(ex.getMessage())));}
        finally{restoreView("finished");}
    }
    private void beginCapture(Map<String,Object> req,CompletableFuture<Map<String,Object>> f){
        if(req.containsKey("expectedWorldSession")&&!BuildMotion.pairedSession().isEmpty()&&
                !BuildMotion.pairedSession().equals(req.get("expectedWorldSession"))){f.complete(error("session_changed","Pairing changed"));return;}
        if(!permitted("player_observe")){f.complete(error("permission_denied","player_observe"));return;}
        if(pose!=null){f.complete(error("capture_busy","Another view is being rendered"));return;}
        if(!minecraft.hasSingleplayerServer()&&!minecraft.player.isSpectator()){f.complete(error("capture_unavailable","Remote camera requires spectator mode"));return;}
        double x=decimal(req,"x",Double.NaN),y=decimal(req,"y",Double.NaN),z=decimal(req,"z",Double.NaN);
        if(!Double.isFinite(x+y+z)||!minecraft.level.hasChunkAt(BlockPos.containing(x,y,z))||minecraft.player.distanceToSqr(x,y,z)>128*128){f.complete(error("invalid_camera","Choose a loaded view within 128 blocks"));return;}
        float yaw=(float)decimal(req,"yaw",0), pitch=(float)decimal(req,"pitch",0);
        if(!Float.isFinite(yaw)||!Float.isFinite(pitch)||Math.abs(pitch)>90){f.complete(error("invalid_camera","Invalid yaw or pitch"));return;}
        captureSession=BuildMotion.pairedSession();previousHud=minecraft.options.hideGui;minecraft.options.hideGui=true;
        pose=new CapturePose(x,y,z,yaw,pitch,f,new int[1],System.nanoTime()+6_000_000_000L);
    }
    private String captureReason(){
        if(minecraft.level==null||minecraft.player==null)return "world_not_ready";
        if(!permitted("player_observe"))return "permission_denied";
        if(!minecraft.hasSingleplayerServer()&&!minecraft.player.isSpectator())return "spectator_required";
        return "";
    }

    private ClientBridge(String loader, String loaderVersion) { this.loader=loader; this.loaderVersion=loaderVersion; }

    public static synchronized void start(String loader, String loaderVersion) {
        stop();
        ClientBridge bridge = new ClientBridge(loader, loaderVersion);
        current = bridge;
        bridge.tick();
    }
    public static void tick() {
        ClientBridge b=current;
        if (b == null) return;
        b.minecraft = Minecraft.getInstance();
        BuildMotion.captureReason(b.captureReason());
        b.advanceCapture();
        if(b.releaseAtTick>=0&&!permitted("player"))b.releaseControls();
        if(b.http!=null&&b.minecraft.level!=b.boundLevel){b.releaseControls();b.http.close();b.http=null;b.boundLevel=null;}
        if (b.minecraft.player != null && b.minecraft.level != null && b.http == null && b.tick>=b.nextOpenTick) b.open();
        if ((b.minecraft.player == null || b.minecraft.level == null) && b.http != null) { b.http.close(); b.http=null; }
        b.tick++;
        if(b.releaseAtTick>=0&&b.tick>=b.releaseAtTick)b.releaseControls();
    }
    public static synchronized void disconnect() {
        ClientBridge b=current;
        if(b==null)return;
        b.restoreView("disconnect");b.releaseControls();
        if(b.http!=null)b.http.close();
        b.http=null;b.boundLevel=null;b.nextOpenTick=b.tick+1;
        BuildMotion.captureReason("world_not_ready");
    }
    public static synchronized void stop() { disconnect();current=null; }
    public static void reloadConfiguration() {
        ClientBridge bridge = current;
        if (bridge == null || bridge.minecraft == null) return;
        bridge.minecraft.execute(() -> {
            bridge.restoreView("reload");bridge.releaseControls();
            if (bridge.http != null) bridge.http.close();
            bridge.http = null;
            bridge.boundLevel = null;
            bridge.nextOpenTick = bridge.tick;
            bridge.tick();
        });
    }
    private void open() {
        var expectedLevel=minecraft.level;
        Function<Map<String,Object>,Map<String,Object>> handler=request->{
            var future=new CompletableFuture<Map<String,Object>>();
            minecraft.execute(()->{
                if(future.isCancelled())return;
                try{
                    if(current!=this||minecraft.level!=expectedLevel||minecraft.player==null){future.complete(error("session_changed","World disconnected"));return;}
                    if("capture_view".equals(request.get("action")))beginCapture(request,future);
                    else future.complete(handle(request));
                }catch(Exception ex){future.complete(error("client_action_failed",String.valueOf(ex.getMessage())));}
            });
            try{return future.get(8,TimeUnit.SECONDS);}
            catch(Exception e){future.cancel(false);return error("execution_unknown","Timed out waiting for the client thread");}
        };
        boundLevel=minecraft.level;
        http = McpHttpServer.open(loader, loaderVersion, "client", minecraft.level.dimension().location().toString(), minecraft, handler);
        if(http==null)nextOpenTick=tick+100;
    }
    private static Map<String,Object> ok() { return new LinkedHashMap<>(Map.of("ok",true)); }
    private static Map<String,Object> error(String code,String message) { return new LinkedHashMap<>(Map.of("ok",false,"error",code,"message",message)); }
    private static String text(Map<String,Object> m,String key,String fallback){Object v=m.get(key);return v==null?fallback:String.valueOf(v);}
    private static int number(Map<String,Object> m,String key,int fallback){Object v=m.get(key);if(v instanceof Number n)return n.intValue();try{return Integer.parseInt(String.valueOf(v));}catch(Exception e){return fallback;}}
    private static double decimal(Map<String,Object> m,String key,double fallback){Object v=m.get(key);if(v instanceof Number n)return n.doubleValue();try{return Double.parseDouble(String.valueOf(v));}catch(Exception e){return fallback;}}
    private static Map<String,Object> position(LocalPlayer p){return Map.of("x",p.getX(),"y",p.getY(),"z",p.getZ());}
    private static Map<String,Object> playerState(LocalPlayer p){Map<String,Object> r=ok();r.put("loader",current.loader);r.put("loaderVersion",current.loaderVersion);r.put("dimension",p.level().dimension().location().toString());r.put("position",position(p));r.put("yaw",p.getYRot());r.put("pitch",p.getXRot());r.put("health",p.getHealth());r.put("food",p.getFoodData().getFoodLevel());r.put("gamemode",current.minecraft.gameMode==null?"unknown":current.minecraft.gameMode.getPlayerMode().getName());r.put("tick",current.tick);return r;}
    private Map<String,Object> handle(Map<String,Object> req) {
        LocalPlayer p=minecraft.player;
        if(p==null||minecraft.level==null)return error("world_not_ready","connect to a world first");
        String action=text(req,"action","");
        String required=switch(action){case "state","inventory","screenshot"->"player_observe";case "command"->"player_command";default->"player";};
        if(!action.equals("handoff")&&!permitted(required))return error("permission_denied","Minecraft MCP permission '"+required+"' is disabled in the mod settings");
        try { return switch(action) {
            case "state" -> playerState(p);
            case "inventory" -> inventory(p);
            case "look","look_at" -> look(p,req);
            case "move" -> move(p,req);
            case "jump" -> jump(p);
            case "sprint" -> sprint(p,req);
            case "select_slot" -> selectSlot(p,req);
            case "break_block" -> breakBlock(p,req);
            case "attack" -> attack(p);
            case "place_block","interact" -> interact(p,req);
            case "use_item" -> useItem(p,req);
            case "chat" -> chat(req);
            case "command" -> command(req);
            case "screenshot" -> screenshot();
            case "handoff" -> handoff();
            default -> error("unknown_action",action);
        }; } catch(Exception e) { return error("client_action_failed",String.valueOf(e.getMessage())); }
    }
    private Map<String,Object> inventory(LocalPlayer p){List<Map<String,Object>> items=new ArrayList<>();for(int i=0;i<p.getInventory().getContainerSize();i++){ItemStack s=p.getInventory().getItem(i);if(s.isEmpty())continue;items.add(Map.of("slot",i,"item",BuiltInRegistries.ITEM.getKey(s.getItem()).toString(),"count",s.getCount(),"name",s.getHoverName().getString()));}Map<String,Object>r=ok();r.put("selectedSlot",p.getInventory().selected);r.put("items",items);return r;}
    private Map<String,Object> look(LocalPlayer p,Map<String,Object> req){ if(req.containsKey("x")&&req.containsKey("y")&&req.containsKey("z")){double dx=decimal(req,"x",p.getX())-p.getX(),dy=decimal(req,"y",p.getY()+p.getEyeHeight())-(p.getY()+p.getEyeHeight()),dz=decimal(req,"z",p.getZ())-p.getZ();double h=Math.sqrt(dx*dx+dz*dz);p.setYRot((float)(Math.atan2(dz,dx)*180/Math.PI-90));p.setXRot((float)(-Math.atan2(dy,h)*180/Math.PI));}else{if(req.containsKey("yaw"))p.setYRot((float)decimal(req,"yaw",p.getYRot()));if(req.containsKey("pitch"))p.setXRot((float)Math.max(-90,Math.min(90,decimal(req,"pitch",p.getXRot()))));}Map<String,Object>r=ok();r.put("yaw",p.getYRot());r.put("pitch",p.getXRot());return r;}
    private Map<String,Object> move(LocalPlayer p,Map<String,Object> req){String keys=text(req,"keys","");if(req.get("keys") instanceof List<?> list)keys=String.join(",",list.stream().map(String::valueOf).toList());for(var pair:List.of(List.of("forward",minecraft.options.keyUp),List.of("back",minecraft.options.keyDown),List.of("left",minecraft.options.keyLeft),List.of("right",minecraft.options.keyRight),List.of("jump",minecraft.options.keyJump),List.of("sneak",minecraft.options.keyShift),List.of("sprint",minecraft.options.keySprint))){((net.minecraft.client.KeyMapping)pair.get(1)).setDown(keys.contains(String.valueOf(pair.get(0))));}int duration=Math.max(1,Math.min(200,number(req,"ticks",20)));releaseAtTick=tick+duration;double forward=decimal(req,"forward",keys.contains("forward")?1:keys.contains("back")?-1:0),strafe=decimal(req,"strafe",keys.contains("right")?1:keys.contains("left")?-1:0);Vec3 look=p.getLookAngle();Vec3 right=new Vec3(-look.z,0,look.x).normalize();Vec3 dir=new Vec3(look.x,0,look.z).normalize().scale(forward).add(right.scale(strafe));if(dir.lengthSqr()>1)dir=dir.normalize();p.setDeltaMovement(dir.x*decimal(req,"speed",0.1),p.getDeltaMovement().y,dir.z*decimal(req,"speed",0.1));if(req.containsKey("sprinting"))p.setSprinting(Boolean.parseBoolean(String.valueOf(req.get("sprinting"))));return Map.of("ok",true,"velocity",List.of(p.getDeltaMovement().x,p.getDeltaMovement().y,p.getDeltaMovement().z),"durationTicks",duration,"warning","client movement remains subject to server correction");}
    private Map<String,Object> jump(LocalPlayer p){if(p.onGround())p.jumpFromGround();return Map.of("ok",true,"onGround",p.onGround());}
    private Map<String,Object> sprint(LocalPlayer p,Map<String,Object> req){boolean value=Boolean.parseBoolean(String.valueOf(req.getOrDefault("enabled",true)));p.setSprinting(value);return Map.of("ok",true,"enabled",p.isSprinting());}
    private BlockHitResult target(LocalPlayer p,Map<String,Object> req){double distance=Math.max(1,Math.min(6,decimal(req,"distance",5)));Vec3 from=p.getEyePosition(1);Vec3 to=from.add(p.getViewVector(1).scale(distance));HitResult raw=p.level().clip(new ClipContext(from,to,ClipContext.Block.OUTLINE,ClipContext.Fluid.NONE,p));return raw instanceof BlockHitResult b && raw.getType()==HitResult.Type.BLOCK?b:null;}
    private Map<String,Object> breakBlock(LocalPlayer p,Map<String,Object> req){
        var hit=target(p,req);if(hit==null)return error("no_target","No block under crosshair");
        var pos=hit.getBlockPos();if(req.containsKey("x")&&!pos.equals(new BlockPos(number(req,"x",0),number(req,"y",0),number(req,"z",0))))return error("target_mismatch","Aim at the requested block first");
        if(minecraft.gameMode==null)return error("game_mode_unavailable","No multiplayer game mode");
        String id=UUID.randomUUID().toString();boolean marked=BuildMotion.markAction(id,pos,hit.getDirection().getName(),"break");
        boolean sent=minecraft.gameMode.startDestroyBlock(pos,hit.getDirection());
        if(!p.isCreative())minecraft.gameMode.stopDestroyBlock();
        return Map.of("ok",sent,"submitted",sent,"actionId",id,"position",ServerBridge.xyz(pos),"attribution",marked?"pending_server":"unpaired","confirmed",false,"note","Survival mining requires sustained interaction; only a normal initial action was sent.");
    }
    private Map<String,Object> interact(LocalPlayer p,Map<String,Object> req){
        var hit=target(p,req);if(hit==null)return error("no_target","No block under crosshair");
        var pos=hit.getBlockPos();var side=hit.getDirection();var candidate=p.level().getBlockState(pos).canBeReplaced()?pos:pos.relative(side);
        String action=UUID.randomUUID().toString();var held=p.getMainHandItem().copy();
        boolean place="place_block".equals(req.get("action"));boolean marked=place&&minecraft.gameMode!=null&&BuildMotion.markAction(action,pos,side.getName(),"place");
        var result=minecraft.gameMode==null?InteractionResult.FAIL:minecraft.gameMode.useItemOn(p,InteractionHand.MAIN_HAND,hit);
        var r=ok();r.put("ok",result.consumesAction());r.put("result",result.toString());r.put("position",ServerBridge.xyz(pos));r.put("face",side.getName());r.put("candidate",ServerBridge.xyz(candidate));r.put("held",BuiltInRegistries.ITEM.getKey(held.getItem()).toString());r.put("actionId",action);r.put("submitted",minecraft.gameMode!=null);r.put("confirmed",false);r.put("attribution",marked?"pending_server":"unavailable");
        if(held.getItem() instanceof net.minecraft.world.item.BlockItem block)r.put("expectedBlock",BuiltInRegistries.BLOCK.getKey(block.getBlock()).toString());
        return r;
    }
    private Map<String,Object> attack(LocalPlayer p){if(minecraft.gameMode==null)return error("game_mode_unavailable","no multiplayer game mode");if(!(minecraft.hitResult instanceof EntityHitResult hit))return error("no_target","no entity under crosshair");minecraft.gameMode.attack(p,hit.getEntity());p.swing(InteractionHand.MAIN_HAND);return Map.of("ok",true,"target",hit.getEntity().getType().toString(),"uuid",hit.getEntity().getUUID().toString());}
    private Map<String,Object> selectSlot(LocalPlayer p,Map<String,Object> req){int slot=Math.max(0,Math.min(8,number(req,"slot",p.getInventory().selected)));p.getInventory().selected=slot;return Map.of("ok",true,"slot",slot);}
    private Map<String,Object> useItem(LocalPlayer p,Map<String,Object> req){InteractionResult result=minecraft.gameMode==null?InteractionResult.FAIL:minecraft.gameMode.useItem(p,InteractionHand.MAIN_HAND);return Map.of("ok",result.consumesAction(),"result",result.toString());}
    private Map<String,Object> chat(Map<String,Object> req){String message=text(req,"message","");if(message.isBlank())return error("invalid_request","message is required");if(minecraft.getConnection()==null)return error("connection_unavailable","not connected");minecraft.getConnection().sendChat(message);return Map.of("ok",true,"message",message);}
    private Map<String,Object> command(Map<String,Object> req){String command=text(req,"command","").trim();if(command.startsWith("/"))command=command.substring(1);if(command.isBlank())return error("invalid_request","command is required");if(minecraft.getConnection()==null)return error("connection_unavailable","not connected");minecraft.getConnection().sendCommand(command);return Map.of("ok",true,"command",command,"submitted",true,"confirmed",false,"attribution","remote_command_unavailable");}
    private Map<String,Object> screenshot(){try(var image=Screenshot.takeScreenshot(minecraft.getMainRenderTarget())){String data=Base64.getEncoder().encodeToString(image.asByteArray());return Map.of("ok",true,"mimeType","image/png","data",data,"width",minecraft.getWindow().getWidth(),"height",minecraft.getWindow().getHeight());}catch(IOException e){return error("screenshot_failed",e.getMessage());}}
    private Map<String,Object> handoff(){handoffNow();return Map.of("ok",true,"mode","user_control","message","AI released client controls");}
    private void releaseControls(){if(minecraft==null)return;for(var key:List.of(minecraft.options.keyUp,minecraft.options.keyDown,minecraft.options.keyLeft,minecraft.options.keyRight,minecraft.options.keyJump,minecraft.options.keyShift,minecraft.options.keySprint))key.setDown(false);releaseAtTick=-1;}
    private static boolean permitted(String permission){return McpConfig.permitted(permission);}
}





