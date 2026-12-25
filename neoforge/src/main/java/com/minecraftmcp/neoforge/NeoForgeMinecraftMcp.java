package com.minecraftmcp.neoforge;

import com.minecraftmcp.common.ServerBridge;
import com.minecraftmcp.common.BuildMotion;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.network.PacketDistributor;
import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;
import net.minecraft.server.level.ServerPlayer;
import com.minecraftmcp.common.McpConfig;
import net.neoforged.fml.loading.FMLPaths;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.ModList;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.event.server.ServerStartedEvent;
import net.neoforged.neoforge.event.server.ServerStoppingEvent;
import net.neoforged.neoforge.event.tick.ServerTickEvent;

/** Receives both dedicated and integrated server events. */
@Mod(NeoForgeMinecraftMcp.MOD_ID)
public final class NeoForgeMinecraftMcp {
    public static final String MOD_ID = "minecraft_mcp";

    public NeoForgeMinecraftMcp(IEventBus modBus, ModContainer container) {
        BuildMotion.setModVersion(container.getModInfo().getVersion().toString());
        modBus.addListener(this::registerPayloads);
        BuildMotion.register(new BuildMotion.Channel() {
            public boolean supports(ServerPlayer player) { return player.connection.hasChannel(BuildMotion.Batch.TYPE); }
            public void send(ServerPlayer player, BuildMotion.Batch batch) { PacketDistributor.sendToPlayer(player, batch); }
        });
        McpConfig.load(FMLPaths.CONFIGDIR.get());
        NeoForge.EVENT_BUS.register(this);
    }

    private void registerPayloads(RegisterPayloadHandlersEvent event) {
        var optional = event.registrar("2").optional();
        optional.playToClient(BuildMotion.Batch.TYPE, BuildMotion.Batch.CODEC,
                (batch, context) -> BuildMotion.receive(batch));
        optional.playToServer(BuildMotion.Intent.TYPE, BuildMotion.Intent.CODEC,
                (intent, context) -> { if (context.player() instanceof ServerPlayer player) intent.handle(player); });
    }

    static String version() {
        return ModList.get().getModContainerById("neoforge").orElseThrow()
                .getModInfo().getVersion().toString();
    }

    @SubscribeEvent
    public void onServerStarted(ServerStartedEvent event) {
        ServerBridge.start(event.getServer(), "neoforge", version());
    }

    @SubscribeEvent
    public void onServerTick(ServerTickEvent.Post event) {
        ServerBridge.tick(event.getServer());
    }

    @SubscribeEvent
    public void onServerStopping(ServerStoppingEvent event) {
        ServerBridge.stop(event.getServer());
    }
}

