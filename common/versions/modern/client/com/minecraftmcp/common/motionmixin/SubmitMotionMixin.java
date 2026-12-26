package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionFrame;
import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.state.level.LevelRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(LevelRenderer.class)
abstract class SubmitMotionMixin {
    @Inject(method = "submitEntities", at = @At("RETURN"))
    private void minecraftMcp$submit(PoseStack pose, LevelRenderState level, SubmitNodeCollector collector, CallbackInfo ci) {
        MotionFrame.submit(pose, level, collector);
    }
}
