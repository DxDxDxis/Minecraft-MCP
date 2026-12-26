package com.minecraftmcp.common;

import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;

/** Shared persistent settings for the client bridge and the local/integrated server bridge. */
public final class McpConfig {
    private static final String FILE_NAME = "minecraft-mcp.properties";
    private static volatile Settings current = defaults();
    private static Path configFile;
    private static java.nio.file.attribute.FileTime permissionStamp;
    // Dedicated-server operators can revoke grants while a long build is running. An incomplete
    // file cannot grant a new permission. Ports and authentication are changed only on restart.
    static synchronized void checkDedicatedPermissions() {
        if (configFile == null || !Files.isRegularFile(configFile)) return;
        try {
            var stamp = Files.getLastModifiedTime(configFile);
            if (stamp.equals(permissionStamp)) return;
            Properties props = new Properties();
            try (Reader in = Files.newBufferedReader(configFile)) { props.load(in); }
            Settings update = current;
            for (String name : List.of("world", "observe", "command", "automation")) {
                String value = props.getProperty("permissions." + name);
                if (value == null || !(value.equalsIgnoreCase("true") || value.equalsIgnoreCase("false"))) return;
                update = update.withPermission(name, Boolean.parseBoolean(value));
            }
            // A malformed budget must never prevent a valid permission revocation.
            current = update;
            var old = update.options();
            Options tuning = new Options(
                    checkedFlag(props, "build.adaptive", old.adaptive()),
                    checkedLimit(props, "build.tickBudgetMs", old.tickBudgetMs(), 1, 45),
                    checkedLimit(props, "scan.step", old.scanStep(), 1, 16),
                    checkedFlag(props, "scan.details", old.scanDetails()),
                    checkedFlag(props, "scan.incremental", old.incremental()),
                    old.place(), old.remove(), old.replace(), old.duration(), old.damping(), old.interval(),
                    old.upwards(), old.distanceCulling(), old.motionAdaptive());
            current = update.withValues(update.serverPort(), update.clientPort(),
                    checkedLimit(props, "limits.maxFillBlocks", update.maxFillBlocks(), 1, 100000),
                    checkedLimit(props, "limits.fillBlocksPerTick", update.fillBlocksPerTick(), 64, 8192),
                    checkedLimit(props, "limits.maxScanBlocks", update.maxScanBlocks(), 1, 10000),
                    checkedLimit(props, "limits.synchronousFillBlocks", update.synchronousFillBlocks(), 1, 10000),
                    update.token()).withOptions(tuning);
            permissionStamp = stamp;
        } catch (IOException | IllegalArgumentException ignored) {
            // An editor may still be replacing the file. Retry on the next check.
        }
    }

    private McpConfig() {}

    private static boolean checkedFlag(Properties p, String key, boolean fallback) {
        String value = p.getProperty(key);
        if (value == null) return fallback;
        if (!value.equalsIgnoreCase("true") && !value.equalsIgnoreCase("false")) throw new IllegalArgumentException(key);
        return Boolean.parseBoolean(value);
    }

    private static int checkedLimit(Properties p, String key, int fallback, int min, int max) {
        int value = Integer.parseInt(p.getProperty(key, String.valueOf(fallback)));
        if (value < min || value > max) throw new IllegalArgumentException(key);
        return value;
    }

    public static synchronized void load(Path configDirectory) {
        Path nextFile = configDirectory.resolve(FILE_NAME).toAbsolutePath().normalize();
        if (nextFile.equals(configFile)) return;
        configFile = nextFile;

        Settings imported = fromEnvironment();
        if (Files.isRegularFile(configFile)) {
            Properties properties = new Properties();
            try (Reader reader = Files.newBufferedReader(configFile)) {
                properties.load(reader);
                current = new Settings(
                        bool(properties, "permissions.observe", imported.observe()),
                        bool(properties, "permissions.player_observe", imported.playerObserve()),
                        bool(properties, "permissions.world", imported.world()),
                        bool(properties, "permissions.automation", imported.automation()),
                        bool(properties, "permissions.command", imported.command()),
                        bool(properties, "permissions.player", imported.player()),
                        bool(properties, "permissions.player_command", imported.playerCommand()),
                        integer(properties, "network.serverPort", imported.serverPort(), 1, 65535),
                        integer(properties, "network.clientPort", imported.clientPort(), 1, 65535),
                        integer(properties, "limits.maxFillBlocks", imported.maxFillBlocks(), 1, 100000),
                        integer(properties, "limits.fillBlocksPerTick", imported.fillBlocksPerTick(), 64, 8192),
                        integer(properties, "limits.maxScanBlocks", imported.maxScanBlocks(), 1, 10000),
                        integer(properties, "limits.synchronousFillBlocks", imported.synchronousFillBlocks(), 1, 10000),
                        properties.getProperty("security.token", imported.token()), Options.load(properties));
            } catch (IOException | IllegalArgumentException exception) {
                System.err.println("[minecraft-mcp] could not read settings. Original file preserved.");
                current = imported;
                return;
            }
        } else {
            current = imported;
        }
        try {
            saveFile(current);
        } catch (IOException exception) {
            System.err.println("[minecraft-mcp] could not create " + configFile + ": " + exception.getMessage());
        }
        System.err.println("[minecraft-mcp] settings loaded from " + configFile + " (permissions=" + permissionList(current) + ")");
    }

    public static Settings current() {
        return current;
    }

    public static boolean permitted(String permission) {
        return current.permitted(permission);
    }

    public static String permissionList() {
        return permissionList(current);
    }

    public static synchronized void save(Settings settings) throws IOException {
        Settings normalized = settings.normalized();
        saveFile(normalized);
        current = normalized;
    }

    private static void saveFile(Settings settings) throws IOException {
        if (configFile == null) return;
        Files.createDirectories(configFile.getParent());
        Properties properties = new Properties();
        if (Files.isRegularFile(configFile)) {
            try (Reader in = Files.newBufferedReader(configFile)) {
                properties.load(in);
            } catch (IllegalArgumentException malformed) {
                throw new IOException("Invalid properties. Original file preserved.");
            }
        }
        properties.setProperty("permissions.observe", String.valueOf(settings.observe()));
        properties.setProperty("permissions.player_observe", String.valueOf(settings.playerObserve()));
        properties.setProperty("permissions.world", String.valueOf(settings.world()));
        properties.setProperty("permissions.automation", String.valueOf(settings.automation()));
        properties.setProperty("permissions.command", String.valueOf(settings.command()));
        properties.setProperty("permissions.player", String.valueOf(settings.player()));
        properties.setProperty("permissions.player_command", String.valueOf(settings.playerCommand()));
        properties.setProperty("network.serverPort", String.valueOf(settings.serverPort()));
        properties.setProperty("network.clientPort", String.valueOf(settings.clientPort()));
        properties.setProperty("limits.maxFillBlocks", String.valueOf(settings.maxFillBlocks()));
        properties.setProperty("limits.fillBlocksPerTick", String.valueOf(settings.fillBlocksPerTick()));
        properties.setProperty("limits.maxScanBlocks", String.valueOf(settings.maxScanBlocks()));
        properties.setProperty("limits.synchronousFillBlocks", String.valueOf(settings.synchronousFillBlocks()));
        properties.setProperty("security.token", settings.token());
        settings.options().store(properties);

        Path temporary = configFile.resolveSibling(configFile.getFileName() + ".tmp");
        try (Writer writer = Files.newBufferedWriter(temporary)) {
            properties.store(writer, "Minecraft MCP settings");
        }
        try {
            Files.move(temporary, configFile, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException exception) {
            Files.move(temporary, configFile, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static Settings defaults() {
        return new Settings(true, true, false, false, false, false, false, 8765, 8766, 100000, 2048, 10000, 4096, "", Options.DEFAULT);
    }

    private static Settings fromEnvironment() {
        String rawPermissions = System.getenv("MINECRAFT_MCP_PERMISSIONS");
        if (rawPermissions == null || rawPermissions.isBlank()) {
            rawPermissions = System.getProperty("minecraft_mcp.permissions", "observe");
        }
        Set<String> enabled = new HashSet<>();
        Arrays.stream(rawPermissions.split("[,; ]+"))
                .map(String::trim)
                .map(value -> value.toLowerCase(Locale.ROOT))
                .filter(value -> !value.isEmpty())
                .forEach(enabled::add);
        boolean all = enabled.contains("all");
        return new Settings(
                all || enabled.contains("observe"),
                all || enabled.contains("player_observe") || enabled.contains("observe"),
                all || enabled.contains("world"),
                all || enabled.contains("automation"),
                all || enabled.contains("command"),
                all || enabled.contains("player"),
                all || enabled.contains("player_command"),
                envInt("MINECRAFT_MCP_PORT", 8765, 1, 65535),
                envInt("MINECRAFT_MCP_CLIENT_PORT", 8766, 1, 65535),
                100000,
                2048,
                10000,
                4096,
                environmentValue("MINECRAFT_MCP_TOKEN", "minecraft_mcp.token", ""), Options.DEFAULT);
    }

    private static String environmentValue(String name, String property, String fallback) {
        String value = System.getenv(name);
        if (value == null) value = System.getProperty(property, fallback);
        return value;
    }

    private static int envInt(String name, int fallback, int minimum, int maximum) {
        try {
            return Math.max(minimum, Math.min(maximum, Integer.parseInt(System.getenv().getOrDefault(name, String.valueOf(fallback)))));
        } catch (NumberFormatException exception) {
            return fallback;
        }
    }

    private static boolean bool(Properties properties, String key, boolean fallback) {
        String value = properties.getProperty(key);
        return value == null ? fallback : Boolean.parseBoolean(value);
    }

    private static int integer(Properties properties, String key, int fallback, int minimum, int maximum) {
        try {
            return Math.max(minimum, Math.min(maximum, Integer.parseInt(properties.getProperty(key, String.valueOf(fallback)))));
        } catch (NumberFormatException exception) {
            return fallback;
        }
    }

    private static String permissionList(Settings settings) {
        List<String> values = new ArrayList<>();
        if (settings.observe()) values.add("observe");
        if (settings.playerObserve()) values.add("player_observe");
        if (settings.world()) values.add("world");
        if (settings.automation()) values.add("automation");
        if (settings.command()) values.add("command");
        if (settings.player()) values.add("player");
        if (settings.playerCommand()) values.add("player_command");
        return String.join(",", values);
    }

    public record Options(boolean adaptive, int tickBudgetMs, int scanStep, boolean scanDetails, boolean incremental,
                          boolean place, boolean remove, boolean replace, int duration, int damping, int interval,
                          boolean upwards, boolean distanceCulling, boolean motionAdaptive) {
        public static final Options DEFAULT = new Options(true, 8, 1, false, false, true, true, true, 700, 75, 50, true, true, true);

        public Options {
            tickBudgetMs = Math.max(1, Math.min(45, tickBudgetMs));
            scanStep = Math.max(1, Math.min(16, scanStep));
            duration = Math.max(300, Math.min(1200, duration));
            damping = Math.max(50, Math.min(99, damping));
            interval = Math.max(0, Math.min(150, interval));
        }

        static Options load(Properties p) {
            Options d = DEFAULT;
            return new Options(bool(p, "build.adaptive", d.adaptive), integer(p, "build.tickBudgetMs", d.tickBudgetMs, 1, 45),
                    integer(p, "scan.step", d.scanStep, 1, 16), bool(p, "scan.details", d.scanDetails),
                    bool(p, "scan.incremental", d.incremental), bool(p, "motion.place", d.place),
                    bool(p, "motion.remove", d.remove), bool(p, "motion.replace", d.replace),
                    integer(p, "motion.durationMs", d.duration, 300, 1200), integer(p, "motion.dampingPercent", d.damping, 50, 99),
                    integer(p, "motion.intervalMs", d.interval, 0, 150), bool(p, "motion.upwards", d.upwards),
                    bool(p, "motion.distanceCulling", d.distanceCulling), bool(p, "motion.adaptive", d.motionAdaptive));
        }

        void store(Properties p) {
            p.setProperty("build.adaptive", String.valueOf(adaptive));
            p.setProperty("build.tickBudgetMs", String.valueOf(tickBudgetMs));
            p.setProperty("scan.step", String.valueOf(scanStep));
            p.setProperty("scan.details", String.valueOf(scanDetails));
            p.setProperty("scan.incremental", String.valueOf(incremental));
            p.setProperty("motion.place", String.valueOf(place));
            p.setProperty("motion.remove", String.valueOf(remove));
            p.setProperty("motion.replace", String.valueOf(replace));
            p.setProperty("motion.durationMs", String.valueOf(duration));
            p.setProperty("motion.dampingPercent", String.valueOf(damping));
            p.setProperty("motion.intervalMs", String.valueOf(interval));
            p.setProperty("motion.upwards", String.valueOf(upwards));
            p.setProperty("motion.distanceCulling", String.valueOf(distanceCulling));
            p.setProperty("motion.adaptive", String.valueOf(motionAdaptive));
        }
    }

    public record Settings(boolean observe, boolean playerObserve, boolean world, boolean automation, boolean command,
                           boolean player, boolean playerCommand, int serverPort, int clientPort,
                           int maxFillBlocks, int fillBlocksPerTick, int maxScanBlocks,
                           int synchronousFillBlocks, String token, Options options) {
        public Settings {
            serverPort = Math.max(1, Math.min(65535, serverPort));
            clientPort = Math.max(1, Math.min(65535, clientPort));
            maxFillBlocks = Math.max(1, Math.min(100000, maxFillBlocks));
            fillBlocksPerTick = Math.max(64, Math.min(8192, fillBlocksPerTick));
            maxScanBlocks = Math.max(1, Math.min(10000, maxScanBlocks));
            synchronousFillBlocks = Math.max(1, Math.min(10000, synchronousFillBlocks));
            token = token == null ? "" : token;
        }

        public boolean adaptive() { return options.adaptive(); }
        public int tickBudgetMs() { return options.tickBudgetMs(); }
        public int scanStep() { return options.scanStep(); }
        public boolean scanDetails() { return options.scanDetails(); }
        public boolean incremental() { return options.incremental(); }

        public Settings withOptions(Options value) {
            return new Settings(observe, playerObserve, world, automation, command, player, playerCommand,
                    serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, value);
        }

        private Settings normalized() {
            return new Settings(observe, playerObserve, world, automation, command, player, playerCommand,
                    serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
        }

        public boolean permitted(String permission) {
            return switch (permission) {
                case "observe" -> observe;
                case "player_observe" -> playerObserve;
                case "world" -> world;
                case "automation" -> automation;
                case "command" -> command;
                case "player" -> player;
                case "player_command" -> playerCommand;
                default -> false;
            };
        }

        public Settings withPermission(String permission, boolean enabled) {
            return switch (permission) {
                case "observe" -> new Settings(enabled, playerObserve, world, automation, command, player, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "player_observe" -> new Settings(observe, enabled, world, automation, command, player, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "world" -> new Settings(observe, playerObserve, enabled, automation, command, player, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "automation" -> new Settings(observe, playerObserve, world, enabled, command, player, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "command" -> new Settings(observe, playerObserve, world, automation, enabled, player, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "player" -> new Settings(observe, playerObserve, world, automation, command, enabled, playerCommand, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                case "player_command" -> new Settings(observe, playerObserve, world, automation, command, player, enabled, serverPort, clientPort, maxFillBlocks, fillBlocksPerTick, maxScanBlocks, synchronousFillBlocks, token, options);
                default -> this;
            };
        }

        public Settings withValues(int newServerPort, int newClientPort, int newMaxFillBlocks,
                                   int newFillBlocksPerTick, int newMaxScanBlocks,
                                   int newSynchronousFillBlocks, String newToken) {
            return new Settings(observe, playerObserve, world, automation, command, player, playerCommand,
                    newServerPort, newClientPort, newMaxFillBlocks, newFillBlocksPerTick,
                    newMaxScanBlocks, newSynchronousFillBlocks, newToken, options);
        }
    }
}

