"""Compile-time loader selection for NeoForge and Forge, without bundling platform code."""
from __future__ import annotations

from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[2]
NEO_MAVEN = "https://maven.neoforged.net/releases/"
FORGE_MAVEN = "https://maven.minecraftforge.net/"
CENTRAL = "https://repo.maven.apache.org/maven2/"

# Loader, FML, event bus, distmarker, Maven artifact. These are the dependencies
# used by the respective universal JARs, not an assumed shared 1.21 class path.
VERSIONS = {
    "1.20.2": ("20.2.93", "1.0.16", "7.2.0", "2.0.0", "3.8.5"),
    "1.20.3": ("20.3.8-beta", "1.0.16", "7.2.0", "2.0.2", "3.8.5"),
    "1.20.4": ("20.4.253", "2.0.17", "7.2.0", "2.0.2", "3.8.5"),
    "1.20.5": ("20.5.21-beta", "3.0.18", "7.2.0", "2.0.3", "3.8.5"),
    "1.20.6": ("20.6.144", "3.0.45", "8.0.1", "2.0.3", "3.8.5"),
    "1.21": ("21.0.167", "4.0.23", "8.0.1", "2.0.3", "3.8.5"),
    "1.21.1": ("21.1.268", "4.0.45", "8.0.5", "2.0.0", "3.8.5"),
    "26.1": ("26.1.0.19-beta", "11.0.5", "8.0.5", "2.0.7", "3.9.9"),
    "26.1.1": ("26.1.1.15-beta", "11.0.5", "8.0.5", "2.0.7", "3.9.9"),
    "26.1.2": ("26.1.2.130", "11.0.15", "8.0.5", "2.0.7", "3.9.9"),
    "26.2": ("26.2.0.95", "11.0.16", "8.0.5", "2.0.7", "3.9.16"),
    "26.3": ("26.3.0.119", "12.0.17", "8.0.5", "2.0.7", "3.10.0"),
    "26.4": ("26.4.0.34-beta", "13.0.0", "8.0.5", "2.0.7", "3.10.0"),
}
FORGE = {"1.20.1": "47.4.32", "1.21.1": "52.1.22"}
NEO_47 = "47.1.106"
OLD_CHANNEL = ("1.20.2", "1.20.3")
OLD_TICKS = (*OLD_CHANNEL, "1.20.4")
NEO_COMPILER = ("1.21", "1.21.1")


def dependencies(mc: str, loader: str, cache: Path) -> list[Path]:
    from pipeline import download

    def dep(group, name, version, classifier=""):
        repo = (NEO_MAVEN if group.startswith("net.neoforged") else
                FORGE_MAVEN if group.startswith("net.minecraftforge") else CENTRAL)
        path = f"{group.replace('.', '/')}/{name}/{version}/{name}-{version}{classifier}.jar"
        return download(repo + path, cache / "neomaven" / path)

    neo, fml, forge = "net.neoforged", "net.neoforged.fancymodloader", "net.minecraftforge"
    if loader == "forge" or mc == "1.20.1":
        first = mc == "1.20.1"
        legacy_neo = loader == "neoforge"
        version = f"{mc}-{NEO_47 if legacy_neo else FORGE[mc]}"
        jars = [dep(neo if legacy_neo else forge, "forge", version, "-universal"),
                dep(forge, "eventbus", "6.0.5" if legacy_neo else "6.2.33"),
                dep(forge, "forgespi", "7.0.1" if first else "7.1.5"),
                dep(forge, "mergetool", "1.1.5", "-api") if first else dep(forge, "mergetool-api", "1.0")]
        if legacy_neo:
            jars += [dep(fml, name, "47.2.2") for name in ("loader", "core", "events", "language-java")]
        else:
            jars += [dep(forge, name, version) for name in ("fmlloader", "fmlcore", "javafmllanguage")]
        maven = "3.8.5" if first else "3.8.8"
    else:
        version, fml_version, bus, merge, maven = VERSIONS[mc]
        jars = [dep(neo, "neoforge", version, "-universal"), dep(fml, "loader", fml_version),
                dep(neo, "bus", bus), dep(neo, "mergetool", merge, "-api")]
        if mc in OLD_CHANNEL:
            jars += [dep(neo, "neoforgespi", "8.0.0"), dep(fml, "language-java", fml_version),
                     dep(fml, "core", fml_version)]
        elif mc == "1.20.4":
            jars.append(dep(fml, "spi", fml_version))
    jars.append(dep("org.apache.maven", "maven-artifact", maven))
    return jars


def _metadata(resources: Path, mc: str, loader: str) -> None:
    from pipeline import RELEASE
    meta = resources / "META-INF"
    meta.mkdir(parents=True, exist_ok=True)
    forge_api = loader == "forge" or mc == "1.20.1"
    template = ROOT / "neoforge/src/main/resources/META-INF/neoforge.mods.toml"
    text = template.read_text("utf-8").split("[[mixins]]", 1)[0].rstrip() + "\n"
    text = text.replace("${mod_version}", RELEASE).replace("${minecraft_version}", mc)
    if forge_api:
        # NeoForge's initial 47.x fork still registers a mod named 'forge'.
        major = 47 if mc == "1.20.1" else 52
        lower = str(major) if major == 47 else FORGE[mc]
        bounds = f"[{lower},{major + 1})"
        text = text.replace('modId="neoforge"', 'modId="forge"')
        text = text.replace('displayName="Minecraft MCP"', 'displayName="Minecraft MCP"\ndisplayTest="IGNORE_ALL_VERSION"')
    else:
        version, fml, *_ = VERSIONS[mc]
        major = int(fml.split(".")[0])
        parts = version.split(".")[:-1]
        upper = [*parts[:-1], str(int(parts[-1]) + 1)]
        bounds = f"[{'.'.join(parts)},{'.'.join(upper)})"
    text = text.replace("[4,)", f"[{major},)").replace("[21.1,21.2)", bounds)
    if forge_api or mc in OLD_CHANNEL:
        text = text.replace('type="required"', "mandatory=true")
    if forge_api:
        configs = "minecraft_mcp.common.mixins.json,minecraft_mcp.client.mixins.json"
        attr = "MixinConfigs: " + configs
        # JAR manifest lines must wrap at 72 bytes, including the continuation space.
        manifest = f"Manifest-Version: 1.0\r\n{attr[:70]}\r\n {attr[70:]}\r\n\r\n"
        (meta / "MANIFEST.MF").write_bytes(manifest.encode("ascii"))
    else:
        configs = ["common", "client"]
        if mc in NEO_COMPILER:
            configs.append("neoforge")
        for name in configs:
            text += f'\n[[mixins]]\nconfig="minecraft_mcp.{name}.mixins.json"\n'
    filename = "mods.toml" if forge_api or mc in OLD_TICKS else "neoforge.mods.toml"
    (meta / filename).write_text(text, "utf-8")


def _channel(name: str, dest: Path, *, neo: bool = False) -> None:
    path = ROOT / "forge" / name
    text = path.read_text("utf-8")
    if neo:
        text = (text.replace("com.minecraftmcp.forge", "com.minecraftmcp.neoforge")
                .replace("net.minecraftforge.network.", "net.neoforged.neoforge.network.")
                .replace("NetworkDirection", "PlayNetworkDirection")
                .replace("context.get().getSender()", "context.getSender()"))
    (dest / path.name).write_text(text, "utf-8")


def _forge(module: Path, mc: str, loader: str) -> None:
    common = "src/main/java/com/minecraftmcp/forge/"
    _channel(common + "ChannelSupport.java", module)
    _channel(f"versions/{mc}/ForgeMotion.java", module)
    for name in ("ForgeMinecraftMcp", "ForgeClient"):
        source = ROOT / "forge" / common / (name + ".java")
        text = source.read_text("utf-8")
        if mc == "1.21.1":
            # 52.x passes the model-view matrix, while the entity buffer expects
            # the same camera-relative, initially empty pose stack as vanilla.
            text = text.replace("event.getPoseStack()", "new com.mojang.blaze3d.vertex.PoseStack()")
            text = text.replace("TickEvent.ServerTickEvent event", "TickEvent.ServerTickEvent.Post event")
            text = text.replace("TickEvent.ClientTickEvent event", "TickEvent.ClientTickEvent.Post event")
            text = text.replace("if (event.phase == TickEvent.Phase.END) ", "")
            text = text.replace("        if (event.phase != TickEvent.Phase.END) return;\n", "")
        (module / source.name).write_text(text, "utf-8")
    if loader == "neoforge":
        for path in list(module.glob("*.java")):
            text = (path.read_text("utf-8").replace("com.minecraftmcp.forge", "com.minecraftmcp.neoforge")
                    .replace("ForgeMinecraftMcp", "NeoForgeMinecraftMcp").replace("ForgeClient", "NeoForgeClient")
                    .replace('LOADER = "forge"', 'LOADER = "neoforge"'))
            dest = module / ("Neo" + path.name if path.stem in ("ForgeClient", "ForgeMinecraftMcp") else path.name)
            dest.write_text(text, "utf-8")
            if path != dest:
                path.unlink()


def _forge_1211_gson_staging(src: Path) -> None:
    """Avoid Forge 52 EventBus transforming Gson's anonymous TypeToken class.

    Forge 52's event-bus class transformer sees the anonymous inner class
    generated by ``new TypeToken<Map<String,Object>>() {}`` and attempts to
    resolve its generic parent through the secure class loader.  Gson's
    parameterized factory carries the same type information without creating
    that synthetic class.  This is a staging-only compatibility edit for the
    Forge 1.21.1 target.
    """
    for name in ("McpHttpServer.java", "RequestLedger.java"):
        path = src / "com/minecraftmcp/common" / name
        text = path.read_text("utf-8")
        before = "new TypeToken<Map<String,Object>>(){}.getType()"
        after = "TypeToken.getParameterized(Map.class,String.class,Object.class).getType()"
        if before not in text:
            raise ValueError(f"{path} is missing the Forge 52 Gson TypeToken fragment")
        path.write_text(text.replace(before, after), "utf-8")


def _neoforge(module: Path, resources: Path, mc: str) -> None:
    source = ROOT / "neoforge/src/main"
    java = source / "java/com/minecraftmcp/neoforge"
    if mc in NEO_COMPILER:
        shutil.copytree(java / "clientmixin", module / "clientmixin", dirs_exist_ok=True)
        shutil.copy2(source / "resources/minecraft_mcp.neoforge.mixins.json", resources)
    server = "NeoForgeMinecraftMcp.java"
    client = "NeoForgeClient.java"
    main = (java / server).read_text("utf-8")
    entry = (java / client).read_text("utf-8")
    if mc in OLD_TICKS:
        main = main.replace("event.tick.ServerTickEvent;", "event.TickEvent;")
        main = main.replace("ServerTickEvent.Post event) {", "TickEvent.ServerTickEvent event) {\n"
                            "        if (event.phase != TickEvent.Phase.END) return;")
        entry = entry.replace("client.event.ClientTickEvent;", "event.TickEvent;")
        entry = entry.replace("ClientTickEvent.Post event) {", "TickEvent.ClientTickEvent event) {\n"
                              "        if (event.phase != TickEvent.Phase.END) return;")
        entry = entry.replace("fml.common.EventBusSubscriber;", "fml.common.Mod.EventBusSubscriber;")
    if mc in OLD_CHANNEL:
        _channel("versions/1.20.1/ForgeMotion.java", module, neo=True)
        _channel("src/main/java/com/minecraftmcp/forge/ChannelSupport.java", module, neo=True)
        main = main[:main.index("        modBus.addListener(")] + "        ForgeMotion.register();\n" + main[main.index("        McpConfig.load("):]
        main = main[:main.index("    private void registerPayloads(")] + main[main.index("    static String version()"):]
        main = main.replace("import net.neoforged.neoforge.network.event.RegisterPayloadHandlersEvent;\n", "")
        entry = (entry[:entry.index("                if (connection == null")] +
                 "                return connection != null && ForgeMotion.sendIntent(connection.getConnection(), intent);\n" +
                 entry[entry.index("            }, MotionRenderer::stats);"):])
    elif mc == "1.20.4":
        main = main.replace("RegisterPayloadHandlersEvent", "RegisterPayloadHandlerEvent")
        main = main.replace("player.connection.hasChannel(", "net.neoforged.neoforge.network.registration.NetworkRegistry.getInstance().isConnected(player.connection, ")
        main = main.replace("PacketDistributor.sendToPlayer(player, batch)", "PacketDistributor.PLAYER.with(player).send(batch)")
        main = main[:main.index('        var optional = event.registrar(')] + """        var optional = event.registrar(MOD_ID).versioned("2").optional();
        optional.play(BuildMotion.Batch.TYPE, BuildMotion.Batch::read, side -> side.client(
                (batch, context) -> context.workHandler().execute(() -> BuildMotion.receive(batch))));
        optional.play(BuildMotion.Intent.TYPE, BuildMotion.Intent::read, side -> side.server(
                (intent, context) -> context.workHandler().execute(() -> {
                    if (context.player().orElse(null) instanceof ServerPlayer player) intent.handle(player);
                })));
    }

""" + main[main.index("    static String version()"):]
        entry = entry.replace("connection.hasChannel(", "net.neoforged.neoforge.network.registration.NetworkRegistry.getInstance().isConnected(connection, ")
        entry = entry.replace("PacketDistributor.sendToServer(intent)", "PacketDistributor.SERVER.noArg().send(intent)")
    else:
        # NeoForge adds these interfaces to vanilla listeners at launch.
        extension = "net.neoforged.neoforge.common.extensions."
        main = main.replace("player.connection.hasChannel(", f"(({extension}IServerCommonPacketListenerExtension) (Object) player.connection).hasChannel(")
        entry = entry.replace("connection.hasChannel(", f"(({extension}IClientCommonPacketListenerExtension) (Object) connection).hasChannel(")
    if mc.startswith("26."):
        entry = entry.replace("import net.neoforged.neoforge.network.PacketDistributor;",
                              "import net.neoforged.neoforge.client.network.ClientPacketDistributor;")
        entry = entry.replace("PacketDistributor.sendToServer(", "ClientPacketDistributor.sendToServer(")
        entry = entry.replace("import net.neoforged.neoforge.client.event.RenderLevelStageEvent;\n", "")
        # Modern rendering submits through common extraction/submission mixins.
        entry = (entry[:entry.index("    @SubscribeEvent\n    public static void onRender(")] +
                 entry[entry.index("    @SubscribeEvent\n    public static void onDisconnect("):])
        if mc in ("26.2", "26.3", "26.4"):
            entry = entry.replace("Minecraft.getInstance().setScreen(", "Minecraft.getInstance().gui.setScreen(")
    (module / server).write_text(main, "utf-8")
    (module / client).write_text(entry, "utf-8")


def prepare(src: Path, resources: Path, mc: str, loader: str, cache: Path) -> list[Path]:
    if not ((loader == "forge" and mc in FORGE) or
            (loader == "neoforge" and (mc == "1.20.1" or mc in VERSIONS))):
        raise ValueError(f"Unsupported target {loader} {mc}")
    module = src / "com/minecraftmcp" / loader
    module.mkdir(parents=True, exist_ok=True)
    if loader == "forge" or mc == "1.20.1":
        _forge(module, mc, loader)
        if loader == "forge" and mc == "1.21.1":
            _forge_1211_gson_staging(src)
    else:
        _neoforge(module, resources, mc)
    _metadata(resources, mc, loader)
    return dependencies(mc, loader, cache)
