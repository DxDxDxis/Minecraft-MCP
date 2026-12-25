package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.MotionMesh;
import net.minecraft.client.renderer.chunk.RenderChunkRegion;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(RenderChunkRegion.class)
abstract class RenderRegionMixin {
    @Shadow @Final protected Level level;
    @Inject(method="getBlockState", at=@At("HEAD"), cancellable=true)
    private void minecraftMcp$mask(BlockPos pos, CallbackInfoReturnable<BlockState> cir) {
        if (MotionMesh.hidden(level, pos)) cir.setReturnValue(Blocks.AIR.defaultBlockState());
    }
}
