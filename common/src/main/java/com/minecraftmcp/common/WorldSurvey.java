package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.tags.BlockTags;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.DoorBlock;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.shapes.VoxelShape;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Read-only, server-thread snapshots. Never ask Minecraft to generate a missing chunk. */
public final class WorldSurvey {
    private WorldSurvey() {}

    private record Region(int x, int y, int z, int x2, int y2, int z2) {
        static Region read(ServerLevel world, Map<String, Object> req) {
            if (!(req.get("from") instanceof Map<?, ?> a) || !(req.get("to") instanceof Map<?, ?> b)) {
                throw new IllegalArgumentException("from and to are required");
            }
            int x = integer(a.get("x")), y = integer(a.get("y")), z = integer(a.get("z"));
            int x2 = integer(b.get("x")), y2 = integer(b.get("y")), z2 = integer(b.get("z"));
            for (BlockPos p : List.of(new BlockPos(x, y, z), new BlockPos(x2, y2, z2))) {
                if (!world.isInWorldBounds(p) || !world.getWorldBorder().isWithinBounds(p)) {
                    throw new IllegalArgumentException("outside world border or build height");
                }
            }
            return new Region(Math.min(x, x2), Math.min(y, y2), Math.min(z, z2),
                    Math.max(x, x2), Math.max(y, y2), Math.max(z, z2));
        }

        Map<String, Object> result(ServerLevel world, long count) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("ok", true);
            result.put("from", List.of(x, y, z));
            result.put("to", List.of(x2, y2, z2));
            result.put("dimension", world.dimension().location().toString());
            result.put("gameTime", world.getGameTime());
            result.put("count", count);
            return result;
        }
    }

    private static int integer(Object value) {
        if (value instanceof Number n && n.doubleValue() == n.intValue()) return n.intValue();
        throw new IllegalArgumentException("expected a signed integer");
    }

    private static int limit(Map<String, Object> req) {
        int limit = McpConfig.current().maxScanBlocks();
        return Math.min(limit, integer(req.getOrDefault("maxBlocks", limit)));
    }

    private static Map<String, Object> tooLarge(int limit) {
        return Map.of("ok", false, "error", "limit_exceeded", "limit", limit);
    }

    private static String id(BlockState state) {
        return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString();
    }

    private static <T extends Comparable<T>> String value(BlockState state, Property<T> key) {
        return key.getName(state.getValue(key));
    }

    private static List<List<Double>> boxes(VoxelShape shape) {
        return shape.toAabbs().stream().map(box -> List.of(box.minX, box.minY, box.minZ,
                box.maxX, box.maxY, box.maxZ)).toList();
    }

    // Some modded collision shapes consult adjacent blocks. An absent neighbour invalidates
    // that sample instead of producing an invented shape or acquiring a chunk ticket.
    private static final class Missing extends RuntimeException {
        Missing() { super(null, null, false, false); }
    }

    private static final class View implements BlockGetter {
        private final ServerLevel world;
        final Set<List<Integer>> missing = new LinkedHashSet<>();
        View(ServerLevel world) { this.world = world; }

        LevelChunk chunk(int x, int z) {
            LevelChunk chunk = world.getChunkSource().getChunkNow(x >> 4, z >> 4);
            if (chunk != null) return chunk;
            missing.add(List.of(x >> 4, z >> 4));
            throw new Missing();
        }

        @Override public int getHeight() { return world.getHeight(); }
        @Override public int getMinBuildHeight() { return world.getMinBuildHeight(); }
        @Override public BlockState getBlockState(BlockPos pos) {
            return chunk(pos.getX(), pos.getZ()).getBlockState(pos);
        }
        @Override public FluidState getFluidState(BlockPos pos) {
            return chunk(pos.getX(), pos.getZ()).getFluidState(pos);
        }
        @Override public BlockEntity getBlockEntity(BlockPos pos) {
            return chunk(pos.getX(), pos.getZ()).getBlockEntity(pos);
        }
    }

    private static Map<String, Object> describe(View view, BlockPos pos, BlockState state) {
        Map<String, Object> item = new LinkedHashMap<>();
        Map<String, String> properties = new LinkedHashMap<>();
        for (Property<?> property : state.getProperties()) properties.put(property.getName(), value(state, property));
        item.put("block", id(state));
        item.put("state", properties);
        item.put("collision", boxes(state.getCollisionShape(view, pos)));
        item.put("sturdy", state.isFaceSturdy(view, pos, Direction.UP));
        item.put("replaceable", state.canBeReplaced());
        item.put("air", state.isAir());
        item.put("blockEntity", state.hasBlockEntity());
        var fluid = state.getFluidState();
        item.put("fluid", fluid.isEmpty() ? "" : BuiltInRegistries.FLUID.getKey(fluid.getType()).toString());
        if (state.getBlock() instanceof DoorBlock door && door.type().canOpenByHand()) {
            item.put("openCollision", boxes(state.setValue(DoorBlock.OPEN, true).getCollisionShape(view, pos)));
        }
        return item;
    }

    /** Z changes fastest, then Y, then X. A run is [paletteIndex, count], with -1 for unknown. */
    public static Map<String, Object> scan(ServerLevel world, Map<String, Object> req) {
        try {
            Region r = Region.read(world, req);
            int limit = limit(req);
            long count = (long) (r.x2 - r.x + 1) * (r.z2 - r.z + 1) * (r.y2 - r.y + 1);
            if (count > limit) return tooLarge(limit);
            View view = new View(world);
            Map<Map<String, Object>, Integer> indices = new LinkedHashMap<>();
            Map<BlockState, Integer> fixed = new HashMap<>();
            List<int[]> runs = new ArrayList<>();
            int known = 0;
            for (int x = r.x; x <= r.x2; x++) for (int y = r.y; y <= r.y2; y++) for (int z = r.z; z <= r.z2; z++) {
                int index = -1;
                try {
                    BlockPos p = new BlockPos(x, y, z);
                    BlockState state = view.getBlockState(p);
                    Integer cached = fixed.get(state);
                    if (cached != null) index = cached;
                    else {
                        var item = describe(view, p, state);
                        index = indices.computeIfAbsent(item, ignored -> indices.size());
                        if (!state.getBlock().hasDynamicShape()) fixed.put(state, index);
                    }
                    known++;
                } catch (Missing ignored) { /* unknown, even when the planned edit is air */ }
                if (!runs.isEmpty() && runs.get(runs.size()-1)[0] == index) runs.get(runs.size()-1)[1]++;
                else runs.add(new int[]{index, 1});
            }
            var result = r.result(world, count);
            result.put("encoding", "xyz-rle-v1");
            result.put("palette", new ArrayList<>(indices.keySet()));
            result.put("runs", runs);
            result.put("known", known);
            result.put("missingChunks", view.missing);
            return result;
        } catch (IllegalArgumentException e) {
            return Map.of("ok", false, "error", "invalid_position", "message", String.valueOf(e.getMessage()));
        }
    }

    private static boolean terrainMaterial(BlockState state) {
        return state.is(BlockTags.DIRT) || state.is(BlockTags.SAND) || state.is(BlockTags.BASE_STONE_OVERWORLD)
                || state.is(BlockTags.BASE_STONE_NETHER) || state.is(Blocks.GRAVEL) || state.is(Blocks.SNOW_BLOCK)
                || state.is(Blocks.END_STONE) || state.is(Blocks.BEDROCK) || state.is(Blocks.CLAY);
    }

    /** A heightmap probe followed by a bounded descent, never a full-height volume scan. */
    public static Map<String, Object> terrain(ServerLevel world, Map<String, Object> req) {
        try {
            Region r = Region.read(world, req);
            int step = integer(req.getOrDefault("step", 1));
            if (step < 1 || step > 16) throw new IllegalArgumentException("step must be 1..16");
            int limit = limit(req);
            long count = (long) ((r.x2 - r.x) / step + 1) * ((r.z2 - r.z) / step + 1);
            if (count > limit) return tooLarge(limit);
            View view = new View(world);
            List<Map<String, Object>> columns = new ArrayList<>();
            int reads = 0, known = 0;
            for (int x = r.x; x <= r.x2; x += step) for (int z = r.z; z <= r.z2; z += step) {
                Map<String, Object> column = new LinkedHashMap<>();
                column.put("x", x);
                column.put("z", z);
                columns.add(column);
                try {
                    LevelChunk chunk = view.chunk(x, z);
                    int top = chunk.getHeight(Heightmap.Types.WORLD_SURFACE, x & 15, z & 15);
                    column.put("topY", top);
                    if (top > r.y2) {
                        column.put("unknown", "above_range");
                        continue;
                    }
                    if (top < r.y) {
                        column.put("unknown", "no_surface_in_range");
                        continue;
                    }
                    int bottom = Math.max(r.y, top - 31);
                    for (int y = top; y >= bottom; y--) {
                        if (++reads > limit) {
                            if (count > 1) return tooLarge(limit);
                            column.put("unknown", "depth_budget");
                            break;
                        }
                        BlockPos p = new BlockPos(x, y, z);
                        BlockState state = chunk.getBlockState(p);
                        if (y == top) {
                            var fluid = state.getFluidState();
                            column.put("topBlock", id(state));
                            column.put("topReplaceable", state.canBeReplaced());
                            column.put("topBlockEntity", state.hasBlockEntity());
                            column.put("topFluid", fluid.isEmpty() ? "" : BuiltInRegistries.FLUID.getKey(fluid.getType()).toString());
                            column.put("shortGrass", state.is(Blocks.SHORT_GRASS));
                        }
                        if (state.isAir()) continue;
                        if (!state.getFluidState().isEmpty()) {
                            column.putIfAbsent("fluidY", y);
                            column.putIfAbsent("fluid", BuiltInRegistries.FLUID.getKey(state.getFluidState().getType()).toString());
                        }
                        if (state.is(BlockTags.LEAVES) || state.is(BlockTags.LOGS)) {
                            column.putIfAbsent("canopyY", y);
                        } else if (state.canBeReplaced() && !state.hasBlockEntity()) {
                            if (state.getFluidState().isEmpty()) column.putIfAbsent("vegetationY", y);
                        } else if (terrainMaterial(state) && state.isFaceSturdy(view, p, Direction.UP)) {
                            column.put("surfaceY", y);
                            column.put("surface", id(state));
                            column.put("supportReason", "natural_sturdy_top");
                            known++;
                            break;
                        } else {
                            // A roof or an unfamiliar modded block must never become an automatic site.
                            column.putIfAbsent("obstructionY", y);
                            column.putIfAbsent("obstruction", id(state));
                        }
                    }
                    if (!column.containsKey("surfaceY")) column.putIfAbsent("unknown", "support_not_found");
                } catch (Missing ignored) {
                    column.put("unknown", "chunk_not_loaded");
                } finally {
                    if (column.containsKey("unknown")) column.put("supportReason", column.get("unknown"));
                }
            }
            var result = r.result(world, count);
            result.put("columns", columns);
            result.put("known", known);
            result.put("reads", reads);
            result.put("missingChunks", view.missing);
            result.put("step", step);
            return result;
        } catch (IllegalArgumentException e) {
            return Map.of("ok", false, "error", "invalid_position", "message", String.valueOf(e.getMessage()));
        }
    }
}
