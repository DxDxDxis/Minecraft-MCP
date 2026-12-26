package com.minecraftmcp.common.mixin;

import com.minecraftmcp.common.ModernCapture;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.GameRenderer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameRenderer.class)
abstract class FrameCaptureMixin {
    @Inject(method = "render", at = @At("RETURN"))
    private void minecraftMcp$readFrame(CallbackInfo ci) {
        ModernCapture.render(Minecraft.getInstance().gameRenderer.mainRenderTarget());
    }
}
