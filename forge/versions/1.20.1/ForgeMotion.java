package com.minecraftmcp.forge;

import com.minecraftmcp.common.BuildMotion;
import net.minecraft.network.Connection;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.simple.SimpleChannel;

/** Optional SimpleChannel protocol used by Forge 47 and early NeoForge. */
final class ForgeMotion implements BuildMotion.Channel {
    private static final SimpleChannel CHANNEL = NetworkRegistry.newSimpleChannel(
            new ResourceLocation("minecraft_mcp", "bridge_v2"), () -> "2",
            NetworkRegistry.acceptMissingOr("2"), NetworkRegistry.acceptMissingOr("2"));

    static void register() {
        CHANNEL.messageBuilder(BuildMotion.Batch.class, 0, NetworkDirection.PLAY_TO_CLIENT)
                .encoder((packet, buf) -> BuildMotion.Batch.write(buf, packet))
                .decoder(BuildMotion.Batch::read)
                .consumerMainThread((batch, context) -> BuildMotion.receive(batch)).add();
        CHANNEL.messageBuilder(BuildMotion.Intent.class, 1, NetworkDirection.PLAY_TO_SERVER)
                .encoder((packet, buf) -> BuildMotion.Intent.write(buf, packet))
                .decoder(BuildMotion.Intent::read)
                .consumerMainThread((intent, context) -> {
                    var player = context.get().getSender();
                    if (player != null) intent.handle(player);
                }).add();
        BuildMotion.register(new ForgeMotion());
    }

    private static boolean present(Connection connection) {
        return connection != null && (connection.isMemoryConnection() || CHANNEL.isRemotePresent(connection));
    }

    public boolean supports(ServerPlayer player) {
        return present(ChannelSupport.connection(player));
    }

    public void send(ServerPlayer player, BuildMotion.Batch batch) {
        CHANNEL.send(PacketDistributor.PLAYER.with(() -> player), batch);
    }

    static boolean sendIntent(Connection connection, BuildMotion.Intent intent) {
        if (!present(connection)) return false;
        CHANNEL.sendToServer(intent);
        return true;
    }
}
