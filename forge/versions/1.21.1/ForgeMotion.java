package com.minecraftmcp.forge;

import com.minecraftmcp.common.BuildMotion;
import net.minecraft.network.Connection;
import net.minecraft.server.level.ServerPlayer;
import net.minecraftforge.network.ChannelBuilder;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.SimpleChannel;

/** The 52.x channel has typed play buffers and direct contexts. */
final class ForgeMotion implements BuildMotion.Channel {
    private static final SimpleChannel CHANNEL = ChannelBuilder.named("minecraft_mcp:bridge_v2")
            .networkProtocolVersion(2).optional().simpleChannel();

    static void register() {
        CHANNEL.messageBuilder(BuildMotion.Batch.class, 0, NetworkDirection.PLAY_TO_CLIENT)
                .codec(BuildMotion.Batch.CODEC)
                .consumerMainThread((batch, context) -> BuildMotion.receive(batch)).add();
        CHANNEL.messageBuilder(BuildMotion.Intent.class, 1, NetworkDirection.PLAY_TO_SERVER)
                .codec(BuildMotion.Intent.CODEC)
                .consumerMainThread((intent, context) -> {
                    var player = context.getSender();
                    if (player != null) intent.handle(player);
                }).add();
        CHANNEL.build();
        BuildMotion.register(new ForgeMotion());
    }

    private static boolean present(Connection connection) {
        return connection != null && (connection.isMemoryConnection() || CHANNEL.isRemotePresent(connection));
    }

    public boolean supports(ServerPlayer player) {
        return present(ChannelSupport.connection(player));
    }

    public void send(ServerPlayer player, BuildMotion.Batch batch) {
        CHANNEL.send(batch, PacketDistributor.PLAYER.with(player));
    }

    static boolean sendIntent(Connection connection, BuildMotion.Intent intent) {
        if (!present(connection)) return false;
        CHANNEL.send(intent, connection);
        return true;
    }
}
