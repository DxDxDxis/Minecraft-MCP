package com.minecraftmcp.common;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.block.BlockModelRenderState;
import net.minecraft.client.renderer.block.BlockModelResolver;
import net.minecraft.client.renderer.block.model.BlockDisplayContext;
import net.minecraft.client.renderer.state.level.LevelRenderState;
import net.minecraft.client.renderer.texture.OverlayTexture;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;

/** Per-state snapshots keep the render pass independent of world access and mutable animation maps. */
public final class MotionFrame {
    private record Draw(BlockPos position, BlockModelRenderState model, float scale, int light) {}
    private static final Map<LevelRenderState, List<Draw>> FRAMES = Collections.synchronizedMap(new WeakHashMap<>());
    private final BlockModelResolver resolver = new BlockModelResolver(Minecraft.getInstance().getModelManager());
    private final BlockDisplayContext context = BlockDisplayContext.create();
    private final List<Draw> draws = new ArrayList<>();

    void add(BlockPos position, int light, BlockState state, float scale) {
        if (state.isAir() || scale < .001f) return;
        var model = new BlockModelRenderState();
        resolver.update(model, state, context);
        draws.add(new Draw(position.immutable(), model, scale, light));
    }

    void publish(LevelRenderState level) {
        FRAMES.put(level, List.copyOf(draws));
    }

    static void clear(LevelRenderState level) { FRAMES.remove(level); }
    static void reset() { FRAMES.clear(); }

    public static void submit(PoseStack pose, LevelRenderState level, SubmitNodeCollector collector) {
        var draws = FRAMES.get(level);
        if (draws == null) return;
        var eye = level.cameraRenderState.pos;
        for (var draw : draws) {
            var p = draw.position;
            pose.pushPose();
            try {
                pose.translate(p.getX() + .5 - eye.x, p.getY() + .5 - eye.y, p.getZ() + .5 - eye.z);
                pose.scale(draw.scale, draw.scale, draw.scale);
                pose.translate(-.5, -.5, -.5);
                draw.model.submit(pose, collector, draw.light, OverlayTexture.NO_OVERLAY, 0);
            } finally { pose.popPose(); }
        }
    }
}
