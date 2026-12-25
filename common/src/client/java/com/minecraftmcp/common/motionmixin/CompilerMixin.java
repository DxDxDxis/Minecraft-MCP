package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionMesh;
import net.minecraft.client.renderer.chunk.SectionCompiler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(SectionCompiler.class)
abstract class CompilerMixin {
    @Inject(method="compile", at=@At("HEAD"))
    private void minecraftMcp$start(CallbackInfoReturnable<SectionCompiler.Results> cir) { MotionMesh.begin(); }
    @Inject(method="compile", at=@At("RETURN"))
    private void minecraftMcp$finish(CallbackInfoReturnable<SectionCompiler.Results> cir) { MotionMesh.finish(); }
}
