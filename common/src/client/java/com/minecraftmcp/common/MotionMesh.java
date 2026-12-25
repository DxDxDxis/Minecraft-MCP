package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.world.level.Level;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/** Renderer-only state, never consulted by the actual level or collision methods. */
public final class MotionMesh {
    private MotionMesh() {}
    private static volatile Level world;
    private static volatile boolean hooksSeen, workerSeen, regionSeen, stampSeen;
    private static final Map<Long,Long> versions = new ConcurrentHashMap<>();
    private static final Map<Long,BitSet> requested = new ConcurrentHashMap<>();
    private static final Map<Long,BitSet> installed = new ConcurrentHashMap<>();
    private static final ThreadLocal<Stamp> building = new ThreadLocal<>();
    private static final ThreadLocal<Stamp> finished = new ThreadLocal<>();
    public interface Stamped {
        Stamp minecraftMcp$takeStamp();
    }
    public static final class Stamp {
        final long epoch;
        final Map<Long,BitSet> masks = new HashMap<>();
        Stamp(long epoch) { this.epoch = epoch; }
    }
    private static volatile long epoch;
    public static void begin() {
        workerSeen = true;
        finished.remove();
        if (!requested.isEmpty()) building.set(new Stamp(epoch));
        else building.remove();
    }
    public static void finish() {
        Stamp stamp = building.get();
        if (stamp != null) finished.set(stamp);
        building.remove();
    }
    public static Stamp take() {
        stampSeen = true;
        Stamp stamp = finished.get();
        finished.remove();
        return stamp;
    }
    public static boolean hidden(Level level, BlockPos pos) {
        if (!regionSeen) regionSeen = true;
        if (world != level || requested.isEmpty()) return false;
        Stamp stamp = building.get();
        if (stamp == null || stamp.epoch != epoch) return false;
        long key = SectionPos.asLong(pos);
        BitSet mask = requested.get(key);
        if (mask == null) return false;
        // Capture exactly which cells this geometry worker actually omitted. A newer request
        // may arrive while an older section build is still waiting for GPU upload.
        int index = SectionPos.sectionRelativePos(pos);
        if (!mask.get(index)) return false;
        stamp.masks.computeIfAbsent(key, k -> new BitSet()).set(index);
        return true;
    }
    public static void uploaded(BlockPos origin, Object compiled) {
        if (!(compiled instanceof Stamped stamped)) return;
        hooksSeen = true;
        long key = SectionPos.asLong(origin);
        Stamp stamp = stamped.minecraftMcp$takeStamp();
        if (!requested.containsKey(key) && !installed.containsKey(key) && !versions.containsKey(key)) return;
        versions.computeIfPresent(key, (k, v) -> v+1);
        BitSet actual = stamp == null || stamp.epoch != epoch ? null : stamp.masks.get(key);
        if (actual == null) installed.remove(key);
        else installed.put(key, actual);
    }
    static String hooks() { return "upload=" + hooksSeen + ",compile=" + workerSeen + ",region=" + regionSeen + ",stamp=" + stampSeen; }
    static boolean ready() { return hooksSeen && workerSeen && regionSeen && stampSeen; }
    static long version(long key) { return versions.computeIfAbsent(key, k -> 0L); }
    static boolean masked(long key, BlockPos pos) {
        BitSet bits = installed.get(key);
        return bits != null && bits.get(SectionPos.sectionRelativePos(pos));
    }
    static void request(long key, BitSet mask) {
        if (mask.isEmpty()) requested.remove(key);
        else requested.put(key, (BitSet)mask.clone());
    }
    static void forget(long key) { requested.remove(key); installed.remove(key); versions.remove(key); }
    static void reset(Level next) {
        epoch++;
        world = next;
        building.remove();finished.remove();
        requested.clear(); installed.clear(); versions.clear();
    }
}


