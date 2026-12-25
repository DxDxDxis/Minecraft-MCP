package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionMesh;
import net.minecraft.client.renderer.chunk.SectionRenderDispatcher;
import net.minecraft.core.BlockPos;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(SectionRenderDispatcher.RenderSection.class)
abstract class SectionInstalledMixin {
    @Shadow public abstract BlockPos getOrigin();
    @Inject(method="setCompiled", at=@At("TAIL"))
    private void minecraftMcp$installed(SectionRenderDispatcher.CompiledSection mesh, CallbackInfo ci) {
        MotionMesh.uploaded(getOrigin(), mesh);
    }
}
