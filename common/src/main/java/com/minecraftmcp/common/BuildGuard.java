package com.minecraftmcp.common;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.decoration.HangingEntity;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.BlockStateProperties;
import net.minecraft.world.phys.AABB;

/** Conservative checks for bodies and supports. Called only on the owning level's server thread. */
final class BuildGuard {
    private BuildGuard() {}
    static String occupied(ServerLevel level, BlockPos p) {
        AABB cell = new AABB(p);
        for (var player : level.players()) {
            if (!player.isSpectator() && player.getBoundingBox().intersects(cell)) return "player_occupied";
        }
        if (!level.getEntitiesOfClass(LivingEntity.class, cell, e -> !e.isSpectator() && e.isAlive()).isEmpty()) return "entity_occupied";
        if (!level.getEntitiesOfClass(HangingEntity.class, cell).isEmpty()) return "attached_entity";
        return null;
    }
    private static boolean restsOn(BlockState neighbor, Direction outward) {
        Block b = neighbor.getBlock();
        if (b instanceof FaceAttachedHorizontalDirectionalBlock) {
            return switch (neighbor.getValue(BlockStateProperties.ATTACH_FACE)) {
                case FLOOR -> outward == Direction.UP;
                case CEILING -> outward == Direction.DOWN;
                case WALL -> neighbor.getValue(BlockStateProperties.HORIZONTAL_FACING) == outward;
            };
        }
        if (b instanceof WallTorchBlock || b instanceof WallSignBlock || b instanceof LadderBlock || b instanceof WallBannerBlock
                || b instanceof TripWireHookBlock || b instanceof WallSkullBlock || b instanceof VineBlock) {
            return b instanceof VineBlock ? outward.getAxis().isHorizontal() && neighbor.getValue(VineBlock.getPropertyForFace(outward.getOpposite()))
                    : neighbor.getValue(BlockStateProperties.HORIZONTAL_FACING) == outward;
        }
        if (b instanceof LanternBlock) return outward == (neighbor.getValue(LanternBlock.HANGING) ? Direction.DOWN : Direction.UP);
        if (b instanceof CeilingHangingSignBlock || b instanceof HangingRootsBlock) return outward == Direction.DOWN;
        if (b instanceof WallHangingSignBlock) return outward.getAxis().isHorizontal() && neighbor.getValue(BlockStateProperties.HORIZONTAL_FACING).getAxis() != outward.getAxis();
        return outward == Direction.UP && (b instanceof FallingBlock || b instanceof TorchBlock || b instanceof BaseRailBlock
                || b instanceof StandingSignBlock || b instanceof BannerBlock || b instanceof BasePressurePlateBlock || b instanceof RedStoneWireBlock
                || b instanceof DiodeBlock || b instanceof DoorBlock || b instanceof BedBlock || b instanceof CarpetBlock
                || b instanceof FlowerPotBlock || b instanceof BushBlock || b instanceof AbstractCandleBlock || b instanceof ScaffoldingBlock);
    }
    static String dependent(ServerLevel w, BlockPos p, BlockState actual, BlockState target) {
        if (actual.isAir() || target.isSolidRender(w,p)) return null;
        for (Direction dir : Direction.values()) {
            BlockPos other = p.relative(dir);
            if (!w.hasChunkAt(other)) return "neighbor_chunk_not_loaded";
            BlockState neighbor = w.getBlockState(other);
            if (actual.getBlock() instanceof DoorBlock && dir == Direction.UP && neighbor.getBlock() == actual.getBlock()
                    && actual.getValue(DoorBlock.HALF) != neighbor.getValue(DoorBlock.HALF)) continue;
            if (!neighbor.isAir() && restsOn(neighbor, dir)) return "dependent_block";
        }
        for (var entity : w.getEntitiesOfClass(HangingEntity.class, new AABB(p).inflate(1.01))) {
            if (entity.getBoundingBox().inflate(.08).intersects(new AABB(p))) return "attached_entity";
        }
        return null;
    }
}
