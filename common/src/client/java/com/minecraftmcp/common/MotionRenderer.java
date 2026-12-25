package com.minecraftmcp.common;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.LightTexture;
import net.minecraft.core.Direction;
import net.minecraft.client.renderer.MultiBufferSource;
import net.minecraft.client.renderer.culling.Frustum;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.RenderShape;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.Vec3;

import java.util.*;

/** Client-thread animation timeline. The CPU section compiler only sees MotionMesh's immutable masks. */
public final class MotionRenderer {
    private MotionRenderer() {}
    private static final int MAX_ACTIVE = 32768;
    private static final Map<Long,Section> sections = new LinkedHashMap<>();
    private static ClientLevel level;
    private static long sequence, degraded, finished, received, frames;
    private static int active;
    private static final Map<String,Long> reasons = new LinkedHashMap<>();
    private static final Map<String,Integer> activeByTask = new HashMap<>();
    private static long previousFrame, lastReceived, firstDraw, lastPublished;
    private static double frameMs;
    private static int displayBudget = MAX_ACTIVE;
    private static Set<Long> visibleSections = Set.of();
    private static void degrade(String reason, int count) {
        if(count <= 0)return;
        degraded += count;
        reasons.merge(reason, (long)count, Long::sum);
    }
    private static void remove(Animation animation) {
        active--;
        activeByTask.computeIfPresent(animation.task, (id, n) -> n <= 1 ? null : n-1);
    }
    private static volatile Map<String,Object> counters = Map.of("active",0);
    private static final class Section {
        final SectionPos pos;
        final AABB box;
        final Map<BlockPos,Animation> cells = new LinkedHashMap<>();
        final BitSet mask = new BitSet(4096);
        boolean dirty;
        Section(long id) {
            pos = SectionPos.of(id);
            box = new AABB(pos.minBlockX()-1, pos.minBlockY()-1, pos.minBlockZ()-1,
                    pos.maxBlockX()+2, pos.maxBlockY()+2, pos.maxBlockZ()+2);
        }
        void rebuild() {
            MotionMesh.request(pos.asLong(), mask);
            Minecraft.getInstance().levelRenderer.setSectionDirtyWithNeighbors(pos.x(), pos.y(), pos.z());
            dirty = false;
        }
    }
    private static final class Animation {
        final BlockState before, after;
        final long receivedAt, version;
        final int delay;
        final float initial;
        final String task;
        long start = -1, restoredAt = -1;
        boolean confirmed;
        Animation(BlockState before, BlockState after, long now, long version, int delay, float initial, String task) {
            this.before=before; this.after=after; this.receivedAt=now; this.version=version; this.delay=delay; this.initial=initial;
            this.task=task;
        }
        float oldScale(long now, McpConfig.Options o) {
            if (start < 0) return initial;
            return initial * MotionCurve.remove(now - start, after.isAir() ? o.duration() : o.duration() * .45);
        }
        float newScale(long now, McpConfig.Options o) {
            if (start < 0 || now < start) return 0;
            return MotionCurve.place(now-start, o.duration(), o.damping());
        }
    }
    public static Map<String,Object> stats() { return counters; }
    private static void publish() {
        var stats = new LinkedHashMap<String,Object>();
        stats.put("active",active);stats.put("received",received);stats.put("degraded",degraded);
        stats.put("lastFinishedMs",finished);stats.put("renderFrames",frames);stats.put("meshReady",MotionMesh.ready());
        stats.put("meshHooks",MotionMesh.hooks());stats.put("sequence",sequence);stats.put("frameMs",Math.round(frameMs*10)/10.0);
        stats.put("displayBudget",displayBudget);stats.put("degradedReasons",Map.copyOf(reasons));stats.put("activeByTask",Map.copyOf(activeByTask));
        stats.put("lastReceivedMs",lastReceived);stats.put("firstDrawMs",firstDraw);
        stats.put("adaptive",McpConfig.current().options().motionAdaptive());
        counters=Map.copyOf(stats);lastPublished=clock();
    }
    private static long clock() { return System.nanoTime() / 1_000_000; }
    public static void disconnect() {
        sections.clear(); active=0; level=null; sequence=0; degraded=0; received=0; finished=0; frames=0;
        reasons.clear();activeByTask.clear();visibleSections=Set.of();frameMs=0;previousFrame=0;lastReceived=0;firstDraw=0;displayBudget=MAX_ACTIVE;
        BuildMotion.pairedSession(""); MotionMesh.reset(null); publish();
    }
    private static void syncWorld() {
        ClientLevel current = Minecraft.getInstance().level;
        if (current != level) {
            disconnect(); level = current; MotionMesh.reset(current);
        }
    }
    private static boolean enabled(McpConfig.Options o, BlockState old, BlockState next) {
        return old.isAir() ? o.place() : next.isAir() ? o.remove() : o.replace();
    }
    private static boolean supported(BlockState state) {
        // Fluids and dynamic block entity renderers need their own models. Never hide them.
        return state.isAir() || (state.getRenderShape() == RenderShape.MODEL && !state.hasBlockEntity() && state.getFluidState().isEmpty());
    }
    public static void receive(BuildMotion.Batch packet) {
        syncWorld();
        if (level == null || !level.dimension().location().toString().equals(packet.dimension())) return;
        if (packet.changes().isEmpty() && packet.phase().equals("hello")) {
            BuildMotion.pairedSession(packet.session()); sequence=packet.sequence(); publish(); return;
        }
        if (!BuildMotion.pairedSession().equals(packet.session()) || packet.sequence() <= sequence) return;
        sequence=packet.sequence();
        McpConfig.Options o=McpConfig.current().options();
        long key=packet.section(), now=clock();
        SectionPos pos=SectionPos.of(key);
        received += packet.changes().size();lastReceived=System.currentTimeMillis();
        if (!MotionMesh.ready() || !level.hasChunk(pos.x(), pos.z())) {
            degrade(MotionMesh.ready()?"chunk_unloaded":"mesh_unavailable",packet.changes().size());
            publish(); return;
        }
        Vec3 eye=Minecraft.getInstance().gameRenderer.getMainCamera().getPosition();
        Section section=sections.computeIfAbsent(key, Section::new);
        long version=MotionMesh.version(key);
        for (var change : packet.changes()) {
            BlockPos cell=pos.relativeToBlockPos(change.local());
            BlockState before=Block.stateById(change.before()), after=Block.stateById(change.after());
            if (before == after) continue;
            double dist=eye.distanceToSqr(Vec3.atCenterOf(cell));
            Animation prior=section.cells.remove(cell);
            if (prior != null) { remove(prior); section.mask.clear(change.local()); section.dirty=true; }
            if (!enabled(o,before,after)) { degrade("disabled",1);continue; }
            if (!supported(before) || !supported(after)) { degrade("unsupported_state",1);continue; }
            if (o.distanceCulling() && dist > 96*96) { degrade("distance",1);continue; }
            if (active >= displayBudget) { degrade("display_budget",1);continue; }
            if (o.motionAdaptive() && dist > 16*16) {
                if (active >= displayBudget*3/4) { degrade("backlog",1);continue; }
                if (frameMs > 38 && dist > 48*48) { degrade("frame_time",1);continue; }
                if (active >= displayBudget/2 && !visibleSections.contains(key)) { degrade("outside_view",1);continue; }
            }
            float initial=1;
            if (prior != null && prior.start >= 0 && prior.after==before) {
                initial=prior.newScale(now,o);
                if (initial <= 0 && !prior.before.isAir()) { before=prior.before; initial=prior.oldScale(now,o); }
            }
            int y=SectionPos.sectionRelativeY(change.local());
            int wave=(o.upwards() ? y : 15-y) % 4;
            int delay=dist < 25 || (o.distanceCulling() && dist > 32*32) ? 0 : Math.min(120, wave*o.interval());
            section.cells.put(cell,new Animation(before,after,now,version,delay,initial,packet.task()));
            activeByTask.merge(packet.task(),1,Integer::sum);
            active++; section.mask.set(change.local()); section.dirty=true;
        }
        // Publish the mask before the next vanilla packet invalidates the section. Coalesce dirty calls in tick.
        if (section.dirty) MotionMesh.request(key, section.mask);
        publish();
    }
    public static void preferencesChanged() {
        for (var s : sections.values()) {
            s.mask.clear(); s.rebuild();
        }
        sections.clear(); activeByTask.clear();active=0;displayBudget=MAX_ACTIVE; MotionMesh.reset(level); publish();
    }
    public static void tick() {
        syncWorld();
        if (sections.isEmpty()) {
            if (!Objects.equals(counters.get("meshReady"), MotionMesh.ready()) || clock()-lastPublished>500) publish();
            return;
        }
        long now=clock(); McpConfig.Options o=McpConfig.current().options();
        for (Iterator<Map.Entry<Long,Section>> it=sections.entrySet().iterator(); it.hasNext();) {
            var e=it.next(); Section s=e.getValue(); long key=e.getKey();
            if (!level.hasChunk(s.pos.x(),s.pos.z())) {
                degrade("chunk_unloaded",s.cells.size());s.cells.values().forEach(MotionRenderer::remove); MotionMesh.forget(key); it.remove(); continue;
            }
            for (var ci=s.cells.entrySet().iterator(); ci.hasNext();) {
                var entry=ci.next(); BlockPos p=entry.getKey(); Animation a=entry.getValue();
                BlockState actual=level.getBlockState(p);
                if (actual == a.after) a.confirmed=true;
                boolean masked=MotionMesh.masked(key,p);
                boolean stale = actual != a.after && (a.confirmed || now-a.receivedAt > 500 || actual != a.before);
                boolean timedOut = a.start < 0 && now-a.receivedAt > 750;
                if (a.restoredAt < 0 && (stale || timedOut || (a.start >= 0 && now-a.start >= o.duration()))) {
                    a.restoredAt=now; s.mask.clear(SectionPos.sectionRelativePos(p)); s.dirty=true;
                    if (stale || timedOut) degrade(stale?"superseded":"mesh_timeout",1);
                }
                if (a.restoredAt >= 0 && (!masked || now-a.restoredAt > 1500 || stale)) {
                    if (masked) s.dirty=true;
                    ci.remove(); remove(a);
                }
            }
            if (s.dirty) s.rebuild();
            if (s.cells.isEmpty()) { MotionMesh.forget(key); it.remove(); }
        }
        if (active == 0) finished=System.currentTimeMillis();
        publish();
    }
    public static void render(PoseStack pose, Camera camera, Frustum frustum) {
        if (pose == null || level == null || level != Minecraft.getInstance().level) return;
        var mc=Minecraft.getInstance(); var o=McpConfig.current().options();
        long frame=System.nanoTime();
        double delta=(frame-previousFrame)/1e6;
        if(previousFrame!=0 && delta>0 && delta<500)frameMs=frameMs==0?delta:frameMs+.1*(delta-frameMs);
        previousFrame=frame;
        int target=frameMs>60?256:frameMs>40?768:frameMs>26?2048:frameMs>20?4096:MAX_ACTIVE;
        displayBudget=o.motionAdaptive()?Math.min(target,displayBudget+128):MAX_ACTIVE;
        if(sections.isEmpty()){visibleSections=Set.of();return;}
        var visible=new HashSet<Long>();
        MultiBufferSource.BufferSource buffers=mc.renderBuffers().bufferSource();
        long now=clock(); Vec3 eye=camera.getPosition(); frames++;
        for (var entry : sections.entrySet()) {
            long key=entry.getKey(); Section s=entry.getValue();
            if (frustum!=null && !frustum.isVisible(s.box)) continue;
            visible.add(key);
            for (var cell : s.cells.entrySet()) {
                BlockPos p=cell.getKey(); Animation a=cell.getValue();
                boolean hidden=MotionMesh.masked(key,p);
                if (!hidden && (!a.after.isAir() || MotionMesh.version(key)<=a.version)) continue;
                if (a.start < 0) {
                    if (a.restoredAt >= 0 || level.getBlockState(p) != a.after) continue;
                    a.confirmed=true; a.start=now+a.delay;
                }
                if (frustum!=null && !frustum.isVisible(new AABB(p))) continue;
                int light = faceLight(p);
                pose.pushPose();
                try {
                    pose.translate(p.getX()+.5-eye.x, p.getY()+.5-eye.y, p.getZ()+.5-eye.z);
                    float oldScale=a.oldScale(now,o),newScale=a.newScale(now,o);
                    draw(mc, pose, buffers, light, a.before, oldScale);
                    draw(mc, pose, buffers, light, a.after, newScale);
                    if(firstDraw==0 && ((!a.before.isAir() && oldScale>=.001f)||(!a.after.isAir()&&newScale>=.001f)))
                        firstDraw=System.currentTimeMillis();
                } finally { pose.popPose(); }
            }
        }
        visibleSections=visible;
    }
    // Opaque blocks have zero light *inside* the block. Sample adjacent lit faces instead,
    // matching the light convention used by vanilla's section tessellator.
    private static final Direction[] FACES = Direction.values();
    private static int faceLight(BlockPos p) {
        int packed=LevelRenderer.getLightColor(level,p);
        int block=LightTexture.block(packed), sky=LightTexture.sky(packed);
        for (Direction dir : FACES) {
            int light=LevelRenderer.getLightColor(level,p.relative(dir));
            block=Math.max(block,LightTexture.block(light)); sky=Math.max(sky,LightTexture.sky(light));
            if (sky==15 && block==15) break;
        }
        return LightTexture.pack(block,sky);
    }
    private static void draw(Minecraft mc, PoseStack pose, MultiBufferSource buffers, int light, BlockState state, float scale) {
        if (state.isAir() || scale < .001f) return;
        pose.pushPose();
        try {
            pose.scale(scale,scale,scale); pose.translate(-.5,-.5,-.5);
            mc.getBlockRenderer().renderSingleBlock(state,pose,buffers,light,OverlayTexture.NO_OVERLAY);
        } finally { pose.popPose(); }
    }
}

