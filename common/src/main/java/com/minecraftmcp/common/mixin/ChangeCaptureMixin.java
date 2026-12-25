package com.minecraftmcp.common.mixin;

import com.minecraftmcp.common.ServerBridge;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.state.BlockState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(Level.class)
abstract class ChangeCaptureMixin {
    @Inject(method="setBlock(Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/level/block/state/BlockState;II)Z",at=@At("HEAD"))
    private void mcp$before(BlockPos p,BlockState target,int flags,int recursion,CallbackInfoReturnable<Boolean> ci){
        ServerBridge.capture((Level)(Object)this,p);
    }
}
