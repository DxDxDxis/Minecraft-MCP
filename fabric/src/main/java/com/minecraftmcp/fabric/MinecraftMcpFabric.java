package com.minecraftmcp.fabric;

import com.minecraftmcp.common.ServerBridge;
import com.minecraftmcp.common.BuildMotion;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;
import net.minecraft.server.level.ServerPlayer;
import com.minecraftmcp.common.McpConfig;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class MinecraftMcpFabric implements ModInitializer {
    public static final String MOD_ID = "minecraft_mcp";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    @Override
    public void onInitialize() {
        BuildMotion.setModVersion(modVersion(MOD_ID));
        McpConfig.load(FabricLoader.getInstance().getConfigDir());
        PayloadTypeRegistry.playS2C().register(BuildMotion.Batch.TYPE, BuildMotion.Batch.CODEC);
        PayloadTypeRegistry.playC2S().register(BuildMotion.Intent.TYPE, BuildMotion.Intent.CODEC);
        ServerPlayNetworking.registerGlobalReceiver(BuildMotion.Intent.TYPE, (intent, context) -> intent.handle(context.player()));
        BuildMotion.register(new BuildMotion.Channel() {
            public boolean supports(ServerPlayer player) { return ServerPlayNetworking.canSend(player, BuildMotion.Batch.TYPE); }
            public void send(ServerPlayer player, BuildMotion.Batch batch) { ServerPlayNetworking.send(player, batch); }
        });
        ServerLifecycleEvents.SERVER_STARTED.register(server -> {
            String loaderVersion = modVersion("fabricloader");
            LOGGER.info("Minecraft MCP {} Fabric adapter starting (Minecraft {}, Fabric Loader {})",
                    BuildMotion.modVersion(), server.getServerVersion(), loaderVersion);
            ServerBridge.start(server, "fabric", loaderVersion);
        });
        ServerTickEvents.END_SERVER_TICK.register(ServerBridge::tick);
        ServerLifecycleEvents.SERVER_STOPPING.register(server -> {
            try {
                ServerBridge.stop(server);
            } finally {
                LOGGER.info("Minecraft MCP Fabric adapter stopped");
            }
        });
    }

    private static String modVersion(String modId) {
        return FabricLoader.getInstance().getModContainer(modId)
                .map(container -> container.getMetadata().getVersion().getFriendlyString())
                .orElse("unknown");
    }
}

