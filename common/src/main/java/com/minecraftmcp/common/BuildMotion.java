package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

import java.util.*;
import java.util.function.Consumer;
import java.util.function.Predicate;
import java.util.function.Supplier;

/** Shared optional play protocol. No client classes are resolved by a dedicated server. */
public final class BuildMotion {
    private BuildMotion() {}
    private static final int BATCH_SIZE = 512;
    private static final int MAX_STATES = BATCH_SIZE * 2;
    private static final int MAX_LABEL = 128;
    private static volatile String modVersion = "unknown";
    private static volatile String captureReason = "world_not_ready";
    public static void setModVersion(String version) {
        modVersion = version == null || version.isBlank() ? "unknown" : version;
    }
    public static String modVersion() { return modVersion; }
    static void captureReason(String reason) { captureReason = reason; }
    static Map<String,Object> camera() {
        String reason = captureReason;
        return Map.of("available",reason.isEmpty(),"reason",reason,"maxDistance",128,"remoteRequiresSpectator",true);
    }

    public interface Channel {
        boolean supports(ServerPlayer player);
        void send(ServerPlayer player, Batch batch);
    }
    public record Change(short local, int before, int after) {}
    public record Batch(String session, String dimension, long section, long sequence, String task,
                        String phase, List<Change> changes) implements CustomPacketPayload {
        public static final Type<Batch> TYPE = new Type<>(ResourceLocation.fromNamespaceAndPath("minecraft_mcp", "motion_v2"));
        public static final StreamCodec<RegistryFriendlyByteBuf, Batch> CODEC = StreamCodec.of(Batch::write, Batch::read);
        @Override public Type<Batch> type() { return TYPE; }

        // Max wire size < 16 KiB even with two distinct 5-byte state ids per block.
        public static void write(RegistryFriendlyByteBuf b, Batch packet) {
            b.writeUtf(packet.session, 64); b.writeUtf(packet.dimension, 256);
            b.writeLong(packet.section); b.writeVarLong(packet.sequence);
            b.writeUtf(packet.task, MAX_LABEL); b.writeUtf(packet.phase, MAX_LABEL);
            Map<Integer,Integer> table = new LinkedHashMap<>();
            for (var c : packet.changes) {
                table.computeIfAbsent(c.before, k -> table.size());
                table.computeIfAbsent(c.after, k -> table.size());
            }
            b.writeVarInt(table.size());
            table.keySet().forEach(b::writeVarInt);
            b.writeVarInt(packet.changes.size());
            for (var c : packet.changes) {
                b.writeShort(c.local); b.writeVarInt(table.get(c.before)); b.writeVarInt(table.get(c.after));
            }
        }

        public static Batch read(RegistryFriendlyByteBuf b) {
            String session = b.readUtf(64), dimension = b.readUtf(256);
            long section = b.readLong(), seq = b.readVarLong();
            String task = b.readUtf(MAX_LABEL), phase = b.readUtf(MAX_LABEL);
            int count = bounded(b.readVarInt(), MAX_STATES);
            int[] states = new int[count];
            for (int i=0; i<count; i++) states[i] = b.readVarInt();
            int size = bounded(b.readVarInt(), BATCH_SIZE);
            List<Change> changes = new ArrayList<>(size);
            for (int i=0; i<size; i++) {
                short local = (short)(b.readUnsignedShort() & 0xfff);
                changes.add(new Change(local, states[bounded(b.readVarInt(), count-1)], states[bounded(b.readVarInt(), count-1)]));
            }
            return new Batch(session, dimension, section, seq, task, phase, List.copyOf(changes));
        }
        private static int bounded(int value, int max) {
            if (value < 0 || value > max) throw new IllegalArgumentException("Invalid motion batch");
            return value;
        }
    }

    /** An intent carries no authority. The game must still see a matching, normal player interaction. */
    public record Intent(UUID id, BlockPos hit, String face, String action) implements CustomPacketPayload {
        public static final Type<Intent> TYPE = new Type<>(ResourceLocation.fromNamespaceAndPath("minecraft_mcp", "intent_v2"));
        public static final StreamCodec<RegistryFriendlyByteBuf,Intent> CODEC = StreamCodec.of(Intent::write, Intent::read);
        public static void write(RegistryFriendlyByteBuf b, Intent v) {
            b.writeUUID(v.id); b.writeBlockPos(v.hit); b.writeUtf(v.face, 12); b.writeUtf(v.action, 12);
        }
        public static Intent read(RegistryFriendlyByteBuf b) {
            return new Intent(b.readUUID(), b.readBlockPos(), b.readUtf(12), b.readUtf(12));
        }
        @Override public Type<Intent> type() { return TYPE; }
        public void handle(ServerPlayer player) {
            if ((action.equals("place") || action.equals("break")) && net.minecraft.core.Direction.byName(face) != null)
                ServerBridge.markAction(player, id.toString(), hit, face, action);
        }
    }

    private record Key(ServerLevel world, long section, String task, String phase) {}
    private static final Map<Key,List<Change>> pending = new LinkedHashMap<>();
    private static final Map<ServerPlayer,String> paired = new IdentityHashMap<>();
    private static long sequence;
    private static Channel channel;
    private static volatile Consumer<Batch> receiver = b -> {};
    private static volatile Predicate<Intent> sender = i -> false;
    private static volatile Supplier<Map<String,Object>> statistics = Map::of;
    private static volatile String pairedSession = "";
    public static void register(Channel value) { channel = value; }
    public static void client(Consumer<Batch> input, Predicate<Intent> output, Supplier<Map<String,Object>> stats) {
        receiver = input; sender = output; statistics = stats;
    }
    public static void receive(Batch batch) { receiver.accept(batch); }
    public static String pairedSession() { return pairedSession; }
    static void pairedSession(String value) { pairedSession = value; }
    public static Map<String,Object> stats() { return statistics.get(); }
    public static boolean markAction(String id, BlockPos hit, String face, String type) {
        try { return !pairedSession.isEmpty() && sender.test(new Intent(UUID.fromString(id), hit.immutable(), face, type)); }
        catch (RuntimeException ignored) { return false; }
    }
    public static void stop() { pending.clear(); paired.clear(); sequence = 0; }
    private static String label(String s) { return s == null ? "" : s.substring(0, Math.min(MAX_LABEL, s.length())); }
    public static void change(ServerLevel world, BlockPos pos, BlockState before, BlockState after, String task, String phase) {
        if (channel == null || before == after || world.players().isEmpty()) return;
        Key key = new Key(world, SectionPos.asLong(pos), label(task), label(phase));
        pending.computeIfAbsent(key, k -> new ArrayList<>()).add(new Change(SectionPos.sectionRelativePos(pos), Block.getId(before), Block.getId(after)));
    }
    public static boolean hasChanges() { return !pending.isEmpty(); }
    static int pairedPlayers(ServerLevel level) {
        int count = 0;
        for (ServerPlayer player : level.players()) if (paired.containsKey(player)) count++;
        return count;
    }
    public static void flush(MinecraftServer server, String session) {
        if (channel == null || session == null || session.isEmpty()) { pending.clear(); return; }
        try {
            List<ServerPlayer> players = server.getPlayerList().getPlayers();
            paired.keySet().removeIf(player -> !players.contains(player));
            for (ServerPlayer player : players) {
                String dimension = player.level().dimension().location().toString();
                if (dimension.equals(paired.get(player)) || !channel.supports(player)) continue;
                channel.send(player, new Batch(session, dimension, 0, ++sequence, "", "hello", List.of()));
                paired.put(player, dimension);
            }
            for (var entry : pending.entrySet()) {
                Key k = entry.getKey();
                if (k.world.getServer() != server) continue;
                SectionPos s = SectionPos.of(k.section);
                List<ServerPlayer> watchers = k.world.getChunkSource().chunkMap.getPlayers(new ChunkPos(s.x(), s.z()), false);
                if (watchers.isEmpty()) continue;
                List<Change> changes = entry.getValue();
                for (int start=0; start<changes.size(); start+=BATCH_SIZE) {
                    Batch packet = new Batch(session, k.world.dimension().location().toString(), k.section, ++sequence, k.task, k.phase,
                            List.copyOf(changes.subList(start, Math.min(start + BATCH_SIZE, changes.size()))));
                    for (ServerPlayer p : watchers) if (paired.containsKey(p) && channel.supports(p)) channel.send(p, packet);
                }
            }
        } catch (RuntimeException e) {
            System.err.println("[minecraft-mcp] optional motion unavailable: " + e.getMessage());
        } finally { pending.clear(); }
    }
}
