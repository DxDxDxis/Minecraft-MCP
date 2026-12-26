package com.minecraftmcp.forge;

import com.minecraftmcp.common.BuildMotion;
import com.minecraftmcp.common.McpConfig;
import com.minecraftmcp.common.ServerBridge;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.event.server.ServerStoppingEvent;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.loading.FMLPaths;

/** Both server types share this entry point. Never resolve client classes here. */
@Mod(ForgeMinecraftMcp.MOD_ID)
public final class ForgeMinecraftMcp {
    public static final String MOD_ID = "minecraft_mcp";
    static final String LOADER = "forge";

    public ForgeMinecraftMcp() {
        BuildMotion.setModVersion(versionOf(MOD_ID));
        ForgeMotion.register();
        McpConfig.load(FMLPaths.CONFIGDIR.get());
        MinecraftForge.EVENT_BUS.register(this);
    }

    static String versionOf(String mod) {
        return ModList.get().getModContainerById(mod).orElseThrow().getModInfo().getVersion().toString();
    }

    @SubscribeEvent
    public void onServerStarted(ServerStartedEvent event) {
        ServerBridge.start(event.getServer(), LOADER, versionOf("forge"));
    }

    @SubscribeEvent
    public void onServerTick(TickEvent.ServerTickEvent event) {
        if (event.phase == TickEvent.Phase.END) ServerBridge.tick(event.getServer());
    }

    @SubscribeEvent
    public void onServerStopping(ServerStoppingEvent event) {
        ServerBridge.stop(event.getServer());
    }
}
