package com.minecraftmcp.forge;

import net.minecraft.network.Connection;
import net.minecraft.server.level.ServerPlayer;

/** Resolve the current listener without access transformers or private field names. */
final class ChannelSupport {
    private ChannelSupport() {}

    static Connection connection(ServerPlayer player) {
        var server = player.server.getConnection();
        if (server == null) return null;
        var connections = server.getConnections();
        synchronized (connections) {
            for (Connection connection : connections) {
                if (connection.getPacketListener() == player.connection) return connection;
            }
        }
        return null;
    }
}
