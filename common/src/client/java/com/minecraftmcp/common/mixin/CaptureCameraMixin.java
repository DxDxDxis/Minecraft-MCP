package com.minecraftmcp.common.mixin;

import com.minecraftmcp.common.ClientBridge;
import net.minecraft.client.Camera;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockGetter;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** The view is temporary, local and does not move the player or request chunks. */
@Mixin(Camera.class)
abstract class CaptureCameraMixin {
    @Shadow protected abstract void setPosition(double x,double y,double z);
    @Shadow protected abstract void setRotation(float yaw,float pitch);
    @Inject(method="setup",at=@At("RETURN"))
    private void mcp$pose(BlockGetter level,Entity entity,boolean detached,boolean reverse,float partial,CallbackInfo ci){
        var view=ClientBridge.capturePose();
        if(view!=null){setPosition(view.x(),view.y(),view.z());setRotation(view.yaw(),view.pitch());view.rendered();}
    }
}
