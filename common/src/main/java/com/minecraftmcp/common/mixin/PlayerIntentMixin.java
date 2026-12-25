package com.minecraftmcp.common.mixin;

import com.minecraftmcp.common.ServerBridge;
import net.minecraft.network.protocol.game.*;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.world.InteractionHand;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerGamePacketListenerImpl.class)
abstract class PlayerIntentMixin {
    @Shadow public ServerPlayer player;
    @Inject(method="handleUseItemOn",at=@At("HEAD"))
    private void mcp$use(ServerboundUseItemOnPacket packet, CallbackInfo ci){
        if(packet.getHand()!=InteractionHand.MAIN_HAND)return;
        var hit=packet.getHitResult();ServerBridge.beginPlayer(player,hit.getBlockPos(),hit.getDirection().getName(),"place");
    }
    @Inject(method="handlePlayerAction",at=@At("HEAD"))
    private void mcp$break(ServerboundPlayerActionPacket packet,CallbackInfo ci){
        if(packet.getAction()==ServerboundPlayerActionPacket.Action.START_DESTROY_BLOCK)
            ServerBridge.beginPlayer(player,packet.getPos(),packet.getDirection().getName(),"break");
    }
    @Inject(method={"handleUseItemOn","handlePlayerAction"},at=@At("RETURN"))
    private void mcp$done(CallbackInfo ci){ServerBridge.endPlayer();}
}
