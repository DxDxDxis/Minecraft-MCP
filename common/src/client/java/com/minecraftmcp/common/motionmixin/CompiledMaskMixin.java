package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionMesh;
import net.minecraft.client.renderer.chunk.SectionRenderDispatcher;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(SectionRenderDispatcher.CompiledSection.class)
abstract class CompiledMaskMixin implements MotionMesh.Stamped {
    @Unique private MotionMesh.Stamp minecraftMcp$stamp;
    @Inject(method="<init>", at=@At("RETURN"))
    private void minecraftMcp$attach(CallbackInfo ci) { minecraftMcp$stamp = MotionMesh.take(); }
    @Override public MotionMesh.Stamp minecraftMcp$takeStamp() {
        MotionMesh.Stamp value = minecraftMcp$stamp;
        minecraftMcp$stamp = null;
        return value;
    }
}
