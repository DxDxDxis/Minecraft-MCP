package com.minecraftmcp.neoforge.clientmixin;

import com.minecraftmcp.common.MotionMesh;
import net.minecraft.client.renderer.chunk.SectionCompiler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** NeoForge rebuild tasks invoke the patched overload with additional geometry renderers. */
@Mixin(SectionCompiler.class)
abstract class NeoSectionCompilerMixin {
    private static final String TARGET = "compile(Lnet/minecraft/core/SectionPos;Lnet/minecraft/client/renderer/chunk/RenderChunkRegion;"
            + "Lcom/mojang/blaze3d/vertex/VertexSorting;Lnet/minecraft/client/renderer/SectionBufferBuilderPack;Ljava/util/List;)"
            + "Lnet/minecraft/client/renderer/chunk/SectionCompiler$Results;";
    @Inject(method=TARGET, at=@At("HEAD"), remap=false)
    private void minecraftMcp$startPatched(CallbackInfoReturnable<SectionCompiler.Results> cir) { MotionMesh.begin(); }
    @Inject(method=TARGET, at=@At("RETURN"), remap=false)
    private void minecraftMcp$finishPatched(CallbackInfoReturnable<SectionCompiler.Results> cir) { MotionMesh.finish(); }
}
