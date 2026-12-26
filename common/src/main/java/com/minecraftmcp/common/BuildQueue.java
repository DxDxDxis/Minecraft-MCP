package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.DoubleBlockHalf;
import net.minecraft.world.level.block.state.properties.Property;
import java.util.*;
import static com.minecraftmcp.common.ServerBridge.*;

/** One round-robin queue per save. No world objects are touched by HTTP threads. */
final class BuildQueue {
    private static final Set<String> TERMINAL=Set.of("completed","failed","cancelled","interrupted");
    private final ServerBridge bridge;
    private final Map<String,Job> jobs=new LinkedHashMap<>();
    private final Deque<Job> active=new ArrayDeque<>();
    private final BuildBudget budget = new BuildBudget();
    private static final int HISTORY_JOBS=256, HISTORY_CELLS=500_000;
    private int lastVisited, lastChanged, immediateChanged, evicted;
    private double averageMspt, p95Mspt, maxMspt;
    private long lastNanos;
    private int immediateUsed;
    private long immediateNanos;
    BuildQueue(ServerBridge bridge){this.bridge=bridge;}

    static BlockPos[] box(ServerLevel world,Map<String,Object> req,int max){
        var a=pos(req.get("from"));var b=pos(req.get("to"));
        if(!valid(world,a)||!valid(world,b))throw new IllegalArgumentException("invalid_position");
        int limit=Math.min(number(req,"maxBlocks",max),max);
        long x=Math.abs((long)a.getX()-b.getX())+1,y=Math.abs((long)a.getY()-b.getY())+1,z=Math.abs((long)a.getZ()-b.getZ())+1;
        if(x>limit||y>limit/x||z>limit/(x*y))throw new IllegalArgumentException("limit_exceeded: "+limit);
        return new BlockPos[]{BlockPos.min(a,b),BlockPos.max(a,b)};
    }
    private record Material(BlockState state,Set<String> keys){
        Material(Map<String,Object> spec){this(parse(spec),Set.copyOf(obj(spec.getOrDefault("state",Map.of())).keySet()));}
        boolean matches(BlockState other){
            if(state==other)return true;if(other.getBlock()!=state.getBlock())return false;
            for(Property<?> prop:state.getProperties())if(keys.contains(prop.getName())&&!other.getValue(prop).equals(state.getValue(prop)))return false;
            return true;
        }
    }
    private static final class Edit {
        final BlockPos p;final Material target;final String phase; BlockState expected; boolean replaceExpected;
        Edit(BlockPos p,Material target,String phase,BlockState expected){this.p=p;this.target=target;this.phase=phase;this.expected=expected;}
    }
    private record Saved(BlockState before,BlockState after,CompoundTag data){}
    private static CompoundTag tag(ServerLevel w,BlockPos p){var be=w.getBlockEntity(p);return be==null?null:be.saveWithFullMetadata(w.registryAccess());}
    private static BlockPos partner(BlockState state,BlockPos p){
        if(state.getBlock() instanceof DoorBlock)return state.getValue(DoorBlock.HALF)==DoubleBlockHalf.LOWER?p.above():p.below();
        if(state.getBlock() instanceof BedBlock)return p.relative(BedBlock.getConnectedDirection(state));
        return null;
    }
    private interface Preparation { boolean advance(); }
    private record SortKey(int phase, int y, int x, int z, int ordinal) implements Comparable<SortKey> {
        @Override public int compareTo(SortKey other) {
            int c = Integer.compare(phase,other.phase);
            if(c==0)c=Integer.compare(y,other.y);
            if(c==0)c=Integer.compare(x,other.x);
            if(c==0)c=Integer.compare(z,other.z);
            return c==0?Integer.compare(ordinal,other.ordinal):c;
        }
    }
    private static final class Job {
        final String id=uuid(),type;final ServerLevel w;final long start=System.nanoTime();
        final Map<BlockPos,Edit> byPos=new LinkedHashMap<>();final List<List<Edit>> groups=new ArrayList<>();
        final Map<BlockPos,Saved> history=new LinkedHashMap<>();final List<Map<String,Object>> issues=new ArrayList<>();
        final Set<BlockPos> clearance=new LinkedHashSet<>(),supports=new LinkedHashSet<>();
        final List<BlockPos[]> protectedAreas=new ArrayList<>();
        final List<BlockPos> changes=new ArrayList<>();
        final Set<String> replaceAtWrites=new HashSet<>();
        final Deque<Preparation> preparation=new ArrayDeque<>();
        final Map<String,Object> context=new LinkedHashMap<>();
        final Map<String,Integer> phases=new LinkedHashMap<>();
        final Map<SortKey,Edit> sorted=new TreeMap<>();
        final Set<BlockPos> grouped=new HashSet<>();
        String anchor="";
        int requested, clearanceCount, resumeAt, preflightIssueBase, preflightConflictBase;
        long prepareNanos,preflightNanos,writeNanos,verifyNanos,neighborNanos,firstStep;
        boolean supportsStage, verificationChecks;
        <T> void prepare(Iterator<T> items, java.util.function.Consumer<T> action){
            preparation.add(()->{if(!items.hasNext())return false;action.accept(items.next());return true;});
        }
        void configure(Map<String,Object> req){
            for(String k:List.of("regionId","projectId","baseRevision","requestId")){
                Object v=req.get(k);if(v instanceof Number||v instanceof String s&&s.length()<=256)context.put(k,v);
            }
            anchor=text(req,"anchorPlayer","");
            var protect=list(req.getOrDefault("protect",List.of()));var preserve=list(req.getOrDefault("preserve",List.of()));
            if(protect.size()+preserve.size()>512)throw new IllegalArgumentException("limit_exceeded: protection regions");
            for(var areas:List.of(protect,preserve))for(var area:areas)protectedAreas.add(box(w,obj(area),Integer.MAX_VALUE));
        }
        boolean prepareOne(){
            while(!preparation.isEmpty()){
                if(preparation.peek().advance())return true;
                preparation.removeFirst();
            }
            return false;
        }
        final Set<BlockPos> processed=new HashSet<>(), protectedUndo=new HashSet<>();
        Job original; String replace="",status="queued",stage="preparing",reason="",phase="",blueprint="";int revision;
        int index,changed,correct,filtered,conflicts,failed,issueCount,verified,verificationErrors; boolean overwrite;
        long firstWrite,writeEnd,done,verifyTick;BlockPos lo,hi;
        Iterator<BlockPos> checks;
        Job(String type,ServerLevel w){this.type=type;this.w=w;}
        boolean isFill(){return type.equals("fill")||type.equals("set_block");}
        boolean undo(){return original!=null;}
        boolean terminal(){return TERMINAL.contains(status);}
        void issue(BlockPos p,String why){issueCount++;issues.add(Map.of("at",xyz(p),"reason",why,"stage",stage));}
        void add(Edit e){
            if(byPos.putIfAbsent(e.p,e)!=null)throw new IllegalArgumentException("duplicate_position: "+xyz(e.p));
            if(!blueprint.isEmpty()){
                int phase=phases.computeIfAbsent(e.phase,k->phases.size());
                sorted.put(new SortKey(phase,e.p.getY()>>4,e.p.getX()>>4,e.p.getZ()>>4,byPos.size()),e);
            }
        }
        void group(Edit e){
            if(!grouped.add(e.p))return;
            var state=undo()?e.expected:e.target.state;var peer=partner(state,e.p);
            if(peer==null){groups.add(List.of(e));return;}
            Edit second=byPos.get(peer);
            if(second==null){if(!undo())throw new IllegalArgumentException("incomplete_pair: "+xyz(e.p));groups.add(List.of(e));return;}
            var other=undo()?second.expected:second.target.state;
            if(other.getBlock()!=state.getBlock()||!e.p.equals(partner(other,peer))||!grouped.add(peer))throw new IllegalArgumentException("inconsistent_pair: "+xyz(e.p));
            if(state.getBlock() instanceof DoorBlock && (state.getValue(DoorBlock.FACING)!=other.getValue(DoorBlock.FACING)
                    ||state.getValue(DoorBlock.HINGE)!=other.getValue(DoorBlock.HINGE)
                    ||state.getValue(DoorBlock.OPEN)!=other.getValue(DoorBlock.OPEN)
                    ||state.getValue(DoorBlock.POWERED)!=other.getValue(DoorBlock.POWERED)))throw new IllegalArgumentException("inconsistent_pair: "+xyz(e.p));
            groups.add(List.of(e,second));
        }
        void startGrouping(){
            prepare((sorted.isEmpty()?byPos.values():sorted.values()).iterator(),this::group);
        }
        void prepared(){
            checks=clearance.iterator();stage="preflight";grouped.clear();sorted.clear();phases.clear();
        }
        void recheckRemaining(){
            if(stage.equals("preparing")||stage.equals("verifying"))return;
            if(!stage.equals("preflight")){
                resumeAt=index;
                preflightIssueBase=issueCount;
                preflightConflictBase=conflicts;
            }else{
                issues.subList(preflightIssueBase,issues.size()).clear();
                issueCount=preflightIssueBase;
                conflicts=preflightConflictBase;
            }
            // Never replay the completed prefix. Retain its original observations and counters.
            index=resumeAt;stage="preflight";phase="";supportsStage=false;checks=clearance.iterator();
        }
        Map<String,Object> info(){
            var r=ok();r.put("taskId",id);r.put("type",type);r.put("status",status);r.put("stage",stage);r.put("phase",phase);r.put("dimension",dimension(w));r.put("worldSession",worldSession());
            if(!reason.isEmpty())r.put("reason",reason);
            if(!blueprint.isEmpty()){r.put("blueprintId",blueprint);r.put("revision",revision);}
            r.putAll(context);r.put("preparedPositions",byPos.size());
            r.put("prepareMs",prepareNanos/1e6);r.put("preflightMs",preflightNanos/1e6);
            r.put("writeMs",writeNanos/1e6);r.put("neighborMs",neighborNanos/1e6);r.put("verifyMs",verifyNanos/1e6);
            r.put("queueWaitMs",((firstStep==0?(done==0?System.nanoTime():done):firstStep)-start)/1e6);
            r.put("undo",Map.of("scope","worldSession","recorded",history.size(),"available",terminal()&&!type.equals("undo")&&!history.isEmpty()));
            int total=requested,visited=changed+correct+filtered+conflicts+failed;
            r.put("requested",total);r.put("changed",changed);r.put("correct",correct);r.put("filtered",filtered);r.put("skipped",correct+filtered+conflicts);r.put("conflicts",conflicts);r.put("failed",failed);r.put("pending",total-visited);
            r.put("progress",status.equals("completed")?1.0:visited/(double)Math.max(1,total));r.put("verifiedPositions",verified);r.put("verificationErrors",verificationErrors);
            r.put("issueCount",issueCount);r.put("issues",List.copyOf(issues.subList(0,Math.min(100,issues.size()))));r.put("truncatedIssues",Math.max(0,issueCount-100));
            if(lo!=null)r.put("writtenBounds",Map.of("from",xyz(lo),"to",xyz(hi)));
            r.put("elapsedMs",((done==0?System.nanoTime():done)-start)/1e6);
            if(firstWrite!=0)r.put("firstWriteMs",(firstWrite-start)/1e6);
            if(writeEnd!=0)r.put("writeFinishedMs",(writeEnd-start)/1e6);
            if(done!=0&&stage.equals("verifying"))r.put("verificationFinishedMs",(done-start)/1e6);
            r.put("animation",BuildMotion.pairedPlayers(w)==0?"unavailable":"client_timeline");
            if(terminal())r.put("result",Map.of("ok",status.equals("completed")&&conflicts==0&&verificationErrors==0,"requested",total,"changed",changed,"skipped",correct+filtered+conflicts,"dimension",dimension(w),"verified",verified));
            return r;
        }
    }
    private void transition(Job j,String state,String reason){
        if(j.terminal())return;j.status=state;j.reason=reason;if(j.terminal()){j.done=System.nanoTime();j.preparation.clear();j.grouped.clear();j.sorted.clear();j.phases.clear();if(j.undo())j.original=null;}
        bridge.event("task_updated",Map.of("taskId",j.id,"status",state,"reason",reason,"changed",j.changed));
    }
    void interruptAll(){
        for(var task:jobs.values())if(!task.terminal())transition(task,"interrupted","world_changed");
        active.clear();
    }
    Map<String,Object> historyLimits(){
        return Map.of("scope","worldSession","maxTasks",HISTORY_JOBS,"maxPositions",HISTORY_CELLS,"evictedTasks",evicted,
                "retainedTasks",jobs.size(),"recordedChanges",jobs.values().stream().mapToInt(j->j.history.size()).sum(),
                "retainedPositions",jobs.values().stream().mapToLong(j->j.requested).sum(),"crossRestart",false);
    }
    private Map<String,Object> enqueue(Job j){
        j.preparation.add(()->{j.startGrouping();return false;});
        // Keep legacy immediate validation for tiny bodies. Large plans yield to the same scheduler as writing.
        for(int n=0;n<64&&j.requested<=32&&(n==0||System.nanoTime()-j.start<500_000L);n++){
            if(!j.prepareOne()){j.prepared();break;}
        }
        j.prepareNanos=System.nanoTime()-j.start;immediateNanos+=j.prepareNanos;
        jobs.put(j.id,j);active.addLast(j);trim();return j.info();
    }
    private void trim(){
        long cells=0;for(var j:jobs.values())cells+=j.requested;
        var iter=jobs.values().iterator();while(iter.hasNext()&&(jobs.size()>HISTORY_JOBS||cells>HISTORY_CELLS)){
            var j=iter.next();if(j.terminal()){cells-=j.requested;iter.remove();evicted++;}
        }
    }
    private static <T extends Comparable<T>> String stateName(BlockState state,Property<T> key){return key.getName(state.getValue(key));}
    private static Map<String,Object> stateInfo(BlockState state){
        var properties = new TreeMap<String,String>();
        for(var key:state.getProperties())properties.put(key.getName(),stateName(state,key));
        return Map.of("block",id(state),"state",properties,"blockEntity",state.hasBlockEntity());
    }
    Map<String,Object> detail(String taskId,Map<String,Object> req){
        var j=jobs.get(taskId);if(j==null)return error("task_not_found",taskId);
        if(req.containsKey("dimension")&&!dimension(j.w).equals(req.get("dimension")))return error("dimension_changed");
        String section=text(req,"section","changes");
        if(!Set.of("changes","conflicts").contains(section))return error("invalid_section");
        boolean changes=section.equals("changes");
        int total=changes?j.changes.size():j.issues.size();int cursor=number(req,"cursor",0),limit=Math.max(1,Math.min(512,number(req,"limit",100)));
        if(cursor<0||cursor>total)return error("invalid_cursor");
        var items=new ArrayList<Map<String,Object>>();int end=Math.min(cursor+limit,total);
        for(int i=cursor;i<end;i++){
            if(!changes){items.add(j.issues.get(i));continue;}
            BlockPos p=j.changes.get(i);Saved saved=j.history.get(p);
            items.add(Map.of("at",xyz(p),"before",stateInfo(saved.before),"after",stateInfo(saved.after),"phase",j.byPos.get(p).phase));
        }
        var result=ok();result.putAll(j.context);result.put("taskId",taskId);result.put("section",section);result.put("items",items);
        result.put("total",total);result.put("cursor",cursor);result.put("nextCursor",end<total?end:null);result.put("status",j.status);
        result.put("worldSession",worldSession());result.put("dimension",dimension(j.w));return result;
    }
    private Job fillPlan(ServerLevel w,Map<String,Object> req,boolean single,boolean direct){
        var j=new Job(single?"set_block":"fill",w);var cfg=McpConfig.current();
        var bounds=single?new BlockPos[]{pos(req),pos(req)}:box(w,req,cfg.maxFillBlocks());
        var a=bounds[0];var b=bounds[1];long total=(long)(b.getX()-a.getX()+1)*(b.getY()-a.getY()+1)*(b.getZ()-a.getZ()+1);
        if(direct&&total>cfg.synchronousFillBlocks())throw new IllegalArgumentException("task_required: use minecraft_submit_task");
        j.configure(req);j.requested=(int)total;
        if(direct){check(w,a);check(w,b);for(int x=a.getX()>>4;x<=b.getX()>>4;x++)for(int z=a.getZ()>>4;z<=b.getZ()>>4;z++)if(!w.hasChunk(x,z))throw new IllegalArgumentException("chunk_not_loaded");}
        var state=parse(req);var mat=new Material(state,state.getProperties().stream().map(Property::getName).collect(java.util.stream.Collectors.toSet()));
        j.replace=text(req,"replace","");if(!j.replace.isEmpty())j.replace=id(parse(Map.of("block",j.replace)));
        if(partner(state,a)!=null)throw new IllegalArgumentException("incomplete_pair");
        var cells=BlockPos.betweenClosed(a,b).iterator();
        if(direct)cells.forEachRemaining(p->j.add(new Edit(p.immutable(),mat,j.type,null)));
        else j.prepare(cells,p->j.add(new Edit(p.immutable(),mat,j.type,null)));
        return j;
    }
    Map<String,Object> fill(ServerLevel w,Map<String,Object> req){return enqueue(fillPlan(w,req,false,false));}
    Map<String,Object> direct(ServerLevel w,Map<String,Object> req,boolean single){
        var cfg=McpConfig.current();var j=fillPlan(w,req,single,true);
        j.prepareNanos=System.nanoTime()-j.start;immediateNanos+=j.prepareNanos;
        if(j.requested>cfg.fillBlocksPerTick())return error("task_required","Use minecraft_submit_task for a larger fill");
        if(immediateUsed+j.requested>budget.limit(cfg.fillBlocksPerTick())||immediateNanos-j.prepareNanos>=cfg.tickBudgetMs()*1_000_000L)return error("tick_busy","Use a queued task or a new request id on the next tick");
        long start=System.nanoTime();j.firstStep=start;var first=j.byPos.keySet().iterator().next();var old=w.getBlockState(first);
        try{
            j.stage="preflight";
            for(var e:j.byPos.values()){
                check(w,e.p);var actual=w.getBlockState(e.p);
                if(!j.replace.isEmpty()&&!id(actual).equals(j.replace))continue;
                var reason=conflict(j,e,actual);
                if(reason!=null){var r=error(reason);r.put("at",xyz(e.p));r.put("changed",0);return r;}
                e.expected=actual;
            }
            j.preflightNanos=System.nanoTime()-start;
            j.stage="direct";
            for(var e:j.byPos.values())apply(j,List.of(e));
            j.writeNanos=System.nanoTime()-start-j.preflightNanos;
        }finally{immediateUsed+=j.requested;immediateChanged+=j.changed;immediateNanos+=System.nanoTime()-start;}
        j.status=j.failed==0?"completed":"failed";j.done=j.writeEnd=System.nanoTime();j.stage="direct";if(!j.history.isEmpty()){jobs.put(j.id,j);trim();}
        var r=j.info();var actual=w.getBlockState(first);
        if(single){r.put("position",xyz(first));r.put("oldBlock",id(old));r.put("block",id(actual));r.put("state",actual.toString());r.put("changed",j.changed>0);}
        else {var box=box(w,req,cfg.maxFillBlocks());r.put("from",xyz(box[0]));r.put("to",xyz(box[1]));}
        if(j.failed+j.conflicts>0){r.put("ok",false);r.put("error",j.failed>0?"write_failed":"protected_block");}
        return r;
    }
    Map<String,Object> submit(ServerLevel w,Map<String,Object> req){
        var j=new Job(Boolean.TRUE.equals(req.get("repair"))?"repair":"build",w);
        j.blueprint=text(req,"blueprintId","");j.revision=number(req,"revision",1);j.overwrite=Boolean.TRUE.equals(req.get("overwrite"));
        int max=McpConfig.current().maxFillBlocks();var edits=list(req.get("edits"));var palette=list(req.get("palette"));
        if(edits.isEmpty()||edits.size()>max||palette.isEmpty()||palette.size()>max)throw new IllegalArgumentException("limit_exceeded");
        j.configure(req);j.requested=edits.size();
        var expectedSpecs=list(req.getOrDefault("expectedPalette",List.of()));
        var supports=list(req.getOrDefault("supports",List.of()));var clear=list(req.getOrDefault("keepClear",List.of()));
        var allowed=list(req.getOrDefault("replaceAtWrites",List.of()));
        if(expectedSpecs.size()>max||supports.size()>max||clear.size()>max||allowed.size()>max)throw new IllegalArgumentException("limit_exceeded");
        var materials=new ArrayList<Material>();var expected=new ArrayList<BlockState>();
        j.prepare(allowed.iterator(),v->j.replaceAtWrites.add(id(parse(Map.of("block",v)))));
        j.prepare(palette.iterator(),v->materials.add(new Material(obj(v))));
        j.prepare(expectedSpecs.iterator(),v->expected.add(parse(obj(v))));
        j.prepare(edits.iterator(),raw->{
            var e=obj(raw);var p=pos(e.get("at"));if(!valid(w,p))throw new IllegalArgumentException("invalid_position: "+xyz(p));
            int i=integer(e.get("paletteIndex"));if(i<0||i>=materials.size())throw new IllegalArgumentException("unknown_palette_index");
            int before=number(e,"expectedIndex",-1);if(before>=expected.size()||before< -1)throw new IllegalArgumentException("invalid_expected_index");
            Edit edit=new Edit(p,materials.get(i),text(e,"phase",j.type),before<0?null:expected.get(before));
            edit.replaceExpected=Boolean.TRUE.equals(e.get("replaceExpected"));
            if(edit.replaceExpected&&before<0)throw new IllegalArgumentException("expected_state_required");
            j.add(edit);
        });
        j.preparation.add(new Preparation(){
            final Iterator<?> areas=clear.iterator();Iterator<BlockPos> cells=Collections.emptyIterator();
            public boolean advance(){
                if(!cells.hasNext()){
                    if(!areas.hasNext())return false;
                    var bb=box(w,obj(areas.next()),max);cells=BlockPos.betweenClosed(bb[0],bb[1]).iterator();
                }
                if(++j.clearanceCount>max)throw new IllegalArgumentException("limit_exceeded: clearance");
                j.clearance.add(cells.next().immutable());return true;
            }
        });
        j.prepare(supports.iterator(),raw->j.supports.add(pos(raw).below()));
        return enqueue(j);
    }
    // Walk the original history lazily, including on Java 17 where List.reversed is unavailable.
    private static <T> Iterator<T> backwards(List<T> items) {
        var it = items.listIterator(items.size());
        return new Iterator<>() {
            public boolean hasNext() { return it.hasPrevious(); }
            public T next() { return it.previous(); }
        };
    }
    Map<String,Object> undo(String id,Map<String,Object> req){
        var old=jobs.get(id);if(old==null)return error("task_not_found");if(!old.terminal())return error("task_not_terminal");
        if(old.type.equals("undo"))return error("undo_of_undo_unsupported");
        if(req.containsKey("dimension")&&!dimension(old.w).equals(req.get("dimension")))return error("dimension_changed");
        var j=new Job("undo",old.w);j.original=old;j.context.putAll(old.context);j.context.remove("requestId");j.configure(req);
        Set<BlockPos> selection=new HashSet<>();boolean selective=req.containsKey("positions");
        if(selective){
            var positions=list(req.get("positions"));if(positions.isEmpty()||positions.size()>old.changes.size())return error("invalid_selection");
            j.requested=positions.size();j.prepare(positions.iterator(),raw->{
                var p=pos(raw);if(!old.history.containsKey(p)||!selection.add(p))throw new IllegalArgumentException("invalid_selection: "+xyz(p));
            });
        }else j.requested=old.changes.size();
        j.prepare(backwards(old.changes),p->{
            if(selective&&!selection.contains(p))return;
            var saved=old.history.get(p);var pair=partner(saved.after,p);
            if(selective&&pair!=null&&!selection.contains(pair))throw new IllegalArgumentException("incomplete_pair: "+xyz(p));
            j.add(new Edit(p,new Material(saved.before,Set.of()),"undo",saved.after));
        });
        return enqueue(j);
    }
    Map<String,Object> control(String id,String path){
        var j=jobs.get(id);if(j==null)return error("task_not_found",id);
        if(!j.terminal())switch(path){
            case "/v1/tasks/pause" -> transition(j,"paused","user");
            case "/v1/tasks/cancel" -> transition(j,"cancelled","user");
            case "/v1/tasks/resume" -> {if(j.status.equals("paused")||j.status.equals("waiting_chunks")){
                if(!permitted("world"))return denied("world");if(!j.isFill()&&!permitted("observe"))return denied("observe");
                j.recheckRemaining();transition(j,"running","");if(!active.contains(j))active.addLast(j);
            }}
            case "/v1/tasks/get" -> {}
            default -> {return error("not_found");}
        }
        return j.info();
    }
    private boolean matches(Job j,Edit edit,BlockState actual){return j.undo()||j.isFill()?edit.target.state==actual:edit.target.matches(actual);}
    private String conflict(Job j,Edit e,BlockState actual){
        if(!j.undo()&&matches(j,e,actual))return null;
        for(var box:j.protectedAreas)if(e.p.getX()>=box[0].getX()&&e.p.getX()<=box[1].getX()&&e.p.getY()>=box[0].getY()&&e.p.getY()<=box[1].getY()&&e.p.getZ()>=box[0].getZ()&&e.p.getZ()<=box[1].getZ())return "protected_area";
        if(j.undo()){
            if(j.protectedUndo.contains(e.p)||actual!=e.expected||!Objects.equals(tag(j.w,e.p),j.original.history.get(e.p).data))return "changed_after_build";
            var other=partner(actual,e.p);if(other!=null&&!j.byPos.containsKey(other))return "incomplete_pair";
        }else{
            if(e.expected!=null&&actual!=e.expected)return "snapshot_changed";
            if(actual.hasBlockEntity()||j.w.getBlockEntity(e.p)!=null)return "protected_block_entity";
            if(partner(actual,e.p)!=null||actual.getBlock() instanceof DoublePlantBlock)return "existing_multiblock";
            if(!j.isFill()&&!actual.isAir()){
                if(!actual.getFluidState().isEmpty())return "protected_fluid";
                boolean permittedReplacement=actual.canBeReplaced()&&j.replaceAtWrites.contains(id(actual));
                if(!j.overwrite&&!e.replaceExpected&&!permittedReplacement)return "occupied";
            }
        }
        String occupied=BuildGuard.occupied(j.w,e.p);if(occupied!=null)return occupied;
        // A later undo group can remove its own attachments. Recheck actual neighbours after it has done so.
        if(!j.stage.equals("preflight")||!j.undo())return BuildGuard.dependent(j.w,e.p,actual,e.target.state);
        return null;
    }
    private static boolean transientConflict(String reason){return "player_occupied".equals(reason)||"entity_occupied".equals(reason);}
    private void preflight(Job j,List<Edit> group){
        for(var e:group){var actual=j.w.getBlockState(e.p);
            String why=conflict(j,e,actual);
            if(why!=null){
                if(transientConflict(why)){transition(j,"paused",why+": "+xyz(e.p));return;}
                if(j.undo()){
                    for(var part:group){
                        j.protectedUndo.add(part.p);
                        // Later user changes to dependent structures must not be destroyed indirectly by removing the support.
                        if(partner(actual,part.p)!=null || actual.hasBlockEntity() || !actual.isAir()&&!actual.isSolidRender(j.w,part.p))
                            j.protectedUndo.add(part.p.below());
                    }
                }else {j.issue(e.p,why);j.conflicts++;}
            }
            if(e.expected==null)e.expected=actual;
        }
    }
    private void apply(Job j,List<Edit> group){
        var w=j.w;String reason=null;
        for(var e:group){var actual=w.getBlockState(e.p);
            if(!j.replace.isEmpty()&&!id(actual).equals(j.replace)){j.filtered++;return;}
            String why=conflict(j,e,actual);if(why!=null){reason=why;break;}
        }
        if(reason!=null){
            if(transientConflict(reason)&&!j.stage.equals("direct")){transition(j,"paused",reason+": "+xyz(group.get(0).p));return;}
            for(var e:group){j.issue(e.p,reason);j.conflicts++;}return;
        }
        var changed=new ArrayList<Edit>();
        var scope=begin(j.id,j.isFill()||j.undo()||j.type.equals("repair")?j.type:group.get(0).phase);
        try {
        for(var e:group){var old=w.getBlockState(e.p);j.phase=e.phase;
            if(matches(j,e,old)){j.correct++;continue;}
            // Only defer shape propagation while the two halves are being installed together.
            int flags=group.size()>1?Block.UPDATE_CLIENTS | Block.UPDATE_KNOWN_SHAPE:Block.UPDATE_ALL;
            capture(w,e.p);
            w.setBlock(e.p,e.target.state,flags);var after=w.getBlockState(e.p);
            if(after==old){j.failed++;j.issue(e.p,"write_rejected");continue;}
            if(j.firstWrite==0)j.firstWrite=System.nanoTime();j.changed++;changed.add(e);
            j.lo=j.lo==null?e.p:BlockPos.min(j.lo,e.p);j.hi=j.hi==null?e.p:BlockPos.max(j.hi,e.p);
            j.history.put(e.p,new Saved(old,after,tag(w,e.p)));j.changes.add(e.p);

        }
        if(group.size()>1){
            long started=System.nanoTime();
            if(changed.size()+group.stream().filter(e->!changed.contains(e)&&matches(j,e,w.getBlockState(e.p))).count()!=group.size()){
                // Restore partial pair when the engine rejects the second half. No intermediate motion escapes the scope.
                for(Edit e:changed){Saved saved=j.history.remove(e.p);w.setBlock(e.p,saved.before,Block.UPDATE_CLIENTS|Block.UPDATE_KNOWN_SHAPE);
                    j.changed--;j.changes.remove(j.changes.size()-1);j.failed++;j.issue(e.p,"pair_write_rejected");}
                transition(j,"failed","pair_write_rejected");return;
            }
            for(var e:changed){var state=w.getBlockState(e.p);w.blockUpdated(e.p,state.getBlock());state.updateNeighbourShapes(w,e.p,Block.UPDATE_ALL);}
            j.neighborNanos+=System.nanoTime()-started;
        }
        } finally {
            // Only advance a saved state when this exact write synchronously changed its neighbours.
            // A different pre-existing value is a real conflict, even when the block id is the same.
            finish(scope,(world,p,before,after)->{
                if(world!=w || before==after)return;
                Edit future=j.byPos.get(p);
                if(j.undo() && future!=null && future.expected==before && !j.protectedUndo.contains(p) &&
                        before.getBlock()==after.getBlock() && !before.hasBlockEntity())future.expected=after;
                var saved=j.history.get(p);
                if(saved!=null && saved.after==before && before.getBlock()==after.getBlock()&&!before.hasBlockEntity())
                    j.history.put(p,new Saved(saved.before,after,null));
            });
        }
    }
    private boolean available(Job j,BlockPos p){
        if(!valid(j.w,p)){j.issue(p,"outside_bounds");transition(j,"failed","invalid_position");return false;}
        if(!j.w.hasChunkAt(p)){transition(j,"waiting_chunks","chunk_not_loaded: "+xyz(p));return false;}return true;
    }
    private int checkSpace(Job j,boolean verification){
        if(j.checks.hasNext()){
            BlockPos p=j.checks.next();
            if(!available(j,p)){
                j.checks=(j.supportsStage?j.supports:j.clearance).iterator();
                return 1;
            }
            var edit=j.byPos.get(p);
            var state=verification||edit==null||j.processed.contains(p)?j.w.getBlockState(p):edit.target.state;
            boolean invalid=j.supportsStage?(!state.isFaceSturdy(j.w,p,Direction.UP)||!state.getFluidState().isEmpty()):!state.isAir();
            if(invalid){
                j.issue(p,j.supportsStage?"unsupported_foundation":"clearance_blocked");
                if(verification)j.verificationErrors++;
            }
            return 1;
        }
        if(!j.supportsStage){j.supportsStage=true;j.phase="supports";j.checks=j.supports.iterator();return 0;}
        return -1;
    }
    private int step(Job j,MinecraftServer server,int remaining){
        if(!permitted("world")||!permitted("automation")||(!j.isFill()&&!permitted("observe"))){transition(j,"paused","permission_revoked");return 0;}
        if(server.getLevel(j.w.dimension())!=j.w){transition(j,"interrupted","world_changed");return 0;}
        if(j.requested>McpConfig.current().maxFillBlocks()||j.clearanceCount>McpConfig.current().maxFillBlocks()){transition(j,"paused","limit_reduced");return 0;}
        if(!j.anchor.isBlank()&&j.w.players().stream().noneMatch(p->p.getUUID().toString().equalsIgnoreCase(j.anchor)||p.getGameProfile().getName().equalsIgnoreCase(j.anchor))){transition(j,"paused","anchor_player_unavailable");return 0;}
        if(j.status.equals("queued"))transition(j,"running","");
        if(j.stage.equals("preparing")){
            if(j.prepareOne())return 1;
            j.prepared();return 0;
        }
        if(j.stage.equals("preflight")&&j.index>=j.groups.size()){
            int n=checkSpace(j,false);if(n>=0)return n;
            if(j.issueCount>j.preflightIssueBase){transition(j,"failed","preflight_conflict");return 0;}
            j.stage=j.undo()?"undoing":j.type.equals("repair")?"repairing":"writing";j.index=j.resumeAt;j.phase="";
            return 0;
        }
        if(j.stage.equals("verifying")&&server.getTickCount()<j.verifyTick)return -1;
        if(j.index>=j.groups.size()){
            if(j.stage.equals("verifying")){
                if(!j.verificationChecks){j.verificationChecks=true;j.supportsStage=false;j.checks=j.clearance.iterator();j.phase="clearance";}
                int n=checkSpace(j,true);if(n>=0)return n;
                transition(j,j.failed>0||j.verificationErrors>0?"failed":"completed",j.verificationErrors>0?"readback_mismatch":j.conflicts>0?"conflicts_skipped":"");return 0;
            }
            j.writeEnd=System.nanoTime();j.index=0;
            if(j.isFill()){transition(j,j.failed>0?"failed":"completed",j.conflicts>0?"conflicts_skipped":"");return 0;}
            j.stage="verifying";j.verifyTick=server.getTickCount()+2;return -1;
        }
        var group=j.groups.get(j.index);if(group.size()>remaining)return -1;
        for(var e:group)if(!available(j,e.p))return 1;
        if(j.stage.equals("preflight")){
            if(j.replace.isEmpty()||id(j.w.getBlockState(group.get(0).p)).equals(j.replace))preflight(j,group);
            else group.get(0).expected=j.w.getBlockState(group.get(0).p);
        }
        else if(j.stage.equals("verifying")){
            for(var e:group){if(!j.processed.contains(e.p))continue;var actual=j.w.getBlockState(e.p);
                if(!matches(j,e,actual)){j.verificationErrors++;j.issue(e.p,"readback_mismatch");}
                else j.verified++;
            }
        }else{
            for(var edit:group){
                BlockPos below=edit.p.below();
                if(!j.supports.contains(below))continue;
                if(!available(j,below))return 1;
                var support=j.w.getBlockState(below);
                if(!support.isFaceSturdy(j.w,below,Direction.UP)||!support.getFluidState().isEmpty()){
                    j.issue(below,"unsupported_foundation");transition(j,"failed","support_changed");return group.size();
                }
            }
            int skipped=j.conflicts,failed=j.failed;apply(j,group);
            if(j.conflicts==skipped&&j.failed==failed&&j.status.equals("running"))for(var e:group)j.processed.add(e.p);
            if(j.conflicts!=skipped&&!j.undo()&&!j.isFill()){transition(j,"failed","write_conflict");return group.size();}
        }
        if(!j.status.equals("running"))return group.size();
        j.index++;return group.size();
    }
    void tick(MinecraftServer s){
        var cfg=McpConfig.current();int max=cfg.fillBlocksPerTick();long start=System.nanoTime();
        var times=s.getTickTimesNanos().clone();Arrays.sort(times);
        averageMspt=s.getAverageTickTimeNanos()/1e6;p95Mspt=times[(int)Math.ceil(times.length*.95)-1]/1e6;maxMspt=times[times.length-1]/1e6;
        long budgetNanos=cfg.tickBudgetMs()*1_000_000L;
        int allowed=budget.update(max,budgetNanos,cfg.adaptive(),averageMspt,p95Mspt,lastNanos);
        int left=Math.max(0,allowed-immediateUsed);long alreadySpent=immediateNanos,deadline=start+budgetNanos-alreadySpent;
        lastVisited=immediateUsed;lastChanged=immediateChanged;immediateUsed=0;immediateNanos=0;immediateChanged=0;
        int idle=0;
        while(left>0&&!active.isEmpty()&&System.nanoTime()<deadline&&idle<active.size()){
            var j=active.removeFirst();if(j.terminal()||j.status.equals("paused")||j.status.equals("waiting_chunks"))continue;
            int before=j.changed;long prev=System.nanoTime();String stage=j.stage;
            int capacity=budget.capacity(stage,deadline-prev,left,cfg.adaptive());
            // Allow one indivisible group on a fresh tick, even if a cold-start sample was expensive.
            if(lastVisited==0)capacity=Math.min(left,Math.max(capacity,2));
            if(capacity<=0){active.addLast(j);idle++;continue;}
            if(j.firstStep==0)j.firstStep=prev;
            int n=0;
            try{n=step(j,s,capacity);if(n<0)idle++;else{idle=0;left-=n;lastVisited+=n;}}
            catch(Exception ex){transition(j,"failed",String.valueOf(ex.getMessage()));}
            long elapsed=System.nanoTime()-prev;
            budget.sample(stage,elapsed,n);
            switch(stage){
                case "preparing"->j.prepareNanos+=elapsed;
                case "preflight"->j.preflightNanos+=elapsed;
                case "verifying"->j.verifyNanos+=elapsed;
                default->j.writeNanos+=elapsed;
            }
            lastChanged+=j.changed-before;
            if(j.status.equals("running"))active.addLast(j);
            if(j.terminal())trim();
        }
        lastNanos=System.nanoTime()-start+alreadySpent;
    }
    Map<String,Object> metrics(MinecraftServer s){
        var stats=new LinkedHashMap<String,Object>();
        stats.put("budget",budget.limit(McpConfig.current().fillBlocksPerTick()));stats.put("active",active.size());
        stats.put("visited",lastVisited);stats.put("changed",lastChanged);stats.put("queueMs",lastNanos/1e6);
        stats.put("averageMspt",averageMspt);stats.put("p95Mspt",p95Mspt);stats.put("maxMspt",maxMspt);
        stats.put("trendMspt",budget.trend());stats.put("reason",budget.reason());stats.put("costMicros",budget.costsMicros());
        return stats;
    }
}
