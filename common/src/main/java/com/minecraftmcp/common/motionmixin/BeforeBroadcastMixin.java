package com.minecraftmcp.common.motionmixin;

import com.minecraftmcp.common.BuildMotion;
import com.minecraftmcp.common.ServerBridge;
import net.minecraft.server.level.ChunkHolder;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.chunk.LevelChunk;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Queue confirmed changes on the same connection before vanilla emits its block updates. */
@Mixin(ChunkHolder.class)
abstract class BeforeBroadcastMixin {
    @Inject(method="broadcastChanges", at=@At("HEAD"), require=0)
    private void minecraftMcp$beforeUpdates(LevelChunk chunk, CallbackInfo ci) {
        if (BuildMotion.hasChanges() && chunk.getLevel() instanceof ServerLevel level)
            BuildMotion.flush(level.getServer(), ServerBridge.worldSession());
    }
}
