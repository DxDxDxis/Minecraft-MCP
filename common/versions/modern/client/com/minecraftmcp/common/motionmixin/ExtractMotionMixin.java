package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionRenderer;
import net.minecraft.client.renderer.GameRenderer;
import net.minecraft.client.renderer.state.GameRenderState;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameRenderer.class)
abstract class ExtractMotionMixin {
    @Shadow @Final private GameRenderState gameRenderState;

    @Inject(method = "extract", at = @At("RETURN"))
    private void minecraftMcp$extract(CallbackInfo ci) {
        MotionRenderer.extract(gameRenderState.levelRenderState);
    }
}
