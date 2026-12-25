package com.minecraftmcp.common;

import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.util.*;

/** Run with Java 21 and an isolated scratch directory. No Minecraft runtime is needed. */
public final class BudgetChecks {
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
    public static void main(String[] args) throws Exception {
        BuildBudget budget = new BuildBudget();
        check(budget.update(2048, 8_000_000, true, 20, 23, 0)==2048, "healthy warmup");
        check(budget.update(2048, 8_000_000, true, 48, 52, 0)==1024, "high average");
        check(budget.update(2048, 8_000_000, true, 39, 62, 0)==512 && budget.reason().equals("p95_mspt"), "p95 pressure");
        check(budget.update(2048, 8_000_000, true, 20, 24, 10_000_000)==256, "queue overrun");
        check(budget.update(2048, 8_000_000, true, 20, 24, 0)==256, "immediate rebound");
        for (int i=0;i<28;i++) budget.update(2048,8_000_000,true,20,24,0);
        check(budget.limit(2048)==2048 && budget.limit(64)==64, "recovery and hot reduction");
        for(int i=0;i<20;i++) budget.sample("writing",20_000,2);
        check(budget.capacity("writing",250_000,100,true)==25, "measured deadline");
        check(budget.capacity("writing",250_000,100,false)==100, "fixed mode");
        check(budget.capacity("preflight",250_000,100,true)==100, "independent cold stage");
        check(budget.capacity("writing",0,100,false)==0, "hard time limit");
        check(budget.update(256, 1_000_000, false, 99, 99, 9_000_000)==256, "fixed adaptive toggle");
        Path dir=Files.createTempDirectory(Path.of(args[0]),"hot-reload-");
        Path file=dir.resolve("minecraft-mcp.properties");
        Files.writeString(file,"network.serverPort=19111\nsecurity.token=sample\npermissions.world=true\nmotion.adaptive=false\ncustom.key=preserve\n");
        McpConfig.load(dir);
        check(!McpConfig.current().options().motionAdaptive(),"visual setting lost");
        var props=new Properties();try(var in=Files.newBufferedReader(file)){props.load(in);}
        props.setProperty("limits.maxFillBlocks","300");props.setProperty("limits.maxScanBlocks","55");
        props.setProperty("limits.fillBlocksPerTick","64");props.setProperty("build.tickBudgetMs","4");
        props.setProperty("network.serverPort","19112");props.setProperty("security.token","changed");
        try(var out=Files.newBufferedWriter(file)){props.store(out,null);}
        McpConfig.checkDedicatedPermissions();var cfg=McpConfig.current();
        check(cfg.serverPort()==19111 && cfg.token().equals("sample") && cfg.maxFillBlocks()==300 && cfg.maxScanBlocks()==55
                && cfg.fillBlocksPerTick()==64 && cfg.tickBudgetMs()==4,"hot update scope");
        props.setProperty("permissions.world","false");props.setProperty("build.tickBudgetMs","500");
        try(var out=Files.newBufferedWriter(file)){props.store(out,null);}
        Files.setLastModifiedTime(file, FileTime.fromMillis(System.currentTimeMillis()+1000));
        McpConfig.checkDedicatedPermissions();cfg=McpConfig.current();
        check(!cfg.world() && cfg.tickBudgetMs()==4,"invalid budget must not defeat revocation");
        System.out.println("PASS adaptive controller, timing, recovery, hot limits and revocation");
    }
}
