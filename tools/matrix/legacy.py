"""Compile the shared sources against Mojang mappings for Minecraft 1.20.1–1.21.1.

Only modify the staged copy. Fail on source drift instead of silently omitting a hook.
"""
from pathlib import Path


def _edit(file: Path, *changes: tuple[str, str]) -> None:
    text = file.read_text("utf-8")
    for before, after in changes:
        if before not in text:
            raise ValueError(f"{file.name} is missing the expected source fragment {before!r}")
        text = text.replace(before, after)
    file.write_text(text, "utf-8")


def _packets(file: Path, original: bool) -> None:
    # 1.20.1 has only raw channel buffers. 1.20.2–4 introduce the payload interface,
    # but no StreamCodec yet. All adapters use the same bounded wire format.
    changes = [
        ("RegistryFriendlyByteBuf", "FriendlyByteBuf"),
        ("import net.minecraft.network.codec.StreamCodec;\n", ""),
    ]
    if original:
        changes += [
            ("import net.minecraft.network.protocol.common.custom.CustomPacketPayload;\n", ""),
            (" implements CustomPacketPayload", ""),
        ]
    else:
        # The legacy interface's id() returns the channel, not the action UUID.
        changes += [("record Intent(UUID id,", "record Intent(UUID actionId,"),
                    ("b.writeUUID(v.id)", "b.writeUUID(v.actionId)"),
                    ("markAction(player, id.toString()", "markAction(player, actionId.toString()")]
    for name, channel in (("Batch", "motion_v2"), ("Intent", "intent_v2")):
        changes += [
            (f'Type<{name}> TYPE = new Type<>(new ResourceLocation("minecraft_mcp", "{channel}"));',
             f'ResourceLocation TYPE = new ResourceLocation("minecraft_mcp", "{channel}");'),
            (f"        public static final StreamCodec<FriendlyByteBuf,{(' ' if name == 'Batch' else '')}{name}> "
             f"CODEC = StreamCodec.of({name}::write, {name}::read);\n", ""),
            (f"        @Override public Type<{name}> type() {{ return TYPE; }}\n",
             "" if original else
             "        @Override public ResourceLocation id() { return TYPE; }\n"
             "        @Override public void write(FriendlyByteBuf buf) { write(buf, this); }\n"),
        ]
    _edit(file, *changes)


def _renderer(common: Path, original: bool) -> None:
    # Before 1.21 compile() lives on the non-public rebuild task. On success the
    # game creates the compiled mesh on that worker, publishes it atomically, and
    # then notifies LevelRenderer. Use that notification once, never a getter
    # that may run repeatedly or an obfuscation-dependent synthetic lambda.
    mixins = common / "motionmixin"
    unit = "Chunk" if original else "Section"
    dispatcher = unit + "RenderDispatcher"
    section = dispatcher + ".Render" + unit
    rebuild = "net.minecraft.client.renderer.chunk." + section.replace(".", "$") + "$RebuildTask"
    _edit(mixins / "CompilerMixin.java",
          ("import net.minecraft.client.renderer.chunk.SectionCompiler;\n", ""),
          ("@Mixin(SectionCompiler.class)", f'@Mixin(targets="{rebuild}")'),
          ("CallbackInfoReturnable<SectionCompiler.Results>", "CallbackInfoReturnable<?>"))
    if original:
        _edit(mixins / "CompiledMaskMixin.java",
              ("SectionRenderDispatcher", dispatcher), ("CompiledSection", "CompiledChunk"))
    getter = "getCompiledChunk" if original else "getCompiled"
    _edit(mixins / "SectionInstalledMixin.java",
          ("import net.minecraft.client.renderer.chunk.SectionRenderDispatcher;",
           f"import net.minecraft.client.renderer.chunk.{dispatcher};"),
          ("import net.minecraft.core.BlockPos;", "import net.minecraft.client.renderer.LevelRenderer;"),
          ("import org.spongepowered.asm.mixin.Shadow;\n", ""),
          ("@Mixin(SectionRenderDispatcher.RenderSection.class)", "@Mixin(LevelRenderer.class)"),
          ("    @Shadow public abstract BlockPos getOrigin();\n", ""),
          ('method="setCompiled"', f'method="addRecentlyCompiled{unit}"'),
          ("SectionRenderDispatcher.CompiledSection mesh", f"{section} section"),
          ("MotionMesh.uploaded(getOrigin(), mesh);",
           f"MotionMesh.uploaded(section.getOrigin(), section.{getter}());"))


def adapt(src: Path, mc: str, loader: str) -> None:
    if mc in ("1.21", "1.21.1"):
        return
    if mc not in {f"1.20.{n}" for n in range(1, 7)}:
        raise ValueError(f"Unsupported legacy Minecraft version {mc}")
    patch = int(mc.split(".")[-1])
    common = src / "com/minecraftmcp/common"
    motion = common / "BuildMotion.java"
    queue = common / "BuildQueue.java"
    server = common / "ServerBridge.java"
    _edit(motion, ("ResourceLocation.fromNamespaceAndPath(", "new ResourceLocation("))
    _edit(server, ("ResourceLocation.parse(", "new ResourceLocation("))
    _renderer(common, patch == 1)

    if patch <= 4:
        _packets(motion, patch == 1)
        _edit(common / "McpHttpServer.java", ("Executors.newVirtualThreadPerTaskExecutor()",
              """new ThreadPoolExecutor(
            4, 16, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(64), task -> {
                Thread worker = new Thread(task, "minecraft-mcp-http");
                worker.setDaemon(true);
                return worker;
            }, new ThreadPoolExecutor.CallerRunsPolicy())"""))
        _edit(queue, ("be.saveWithFullMetadata(w.registryAccess())", "be.saveWithFullMetadata()"),
              ("BlockPos.min(", "lower("), ("BlockPos.max(", "upper("),
              ("    static BlockPos[] box(", """    private static BlockPos lower(BlockPos a,BlockPos b) {
        return new BlockPos(Math.min(a.getX(),b.getX()),Math.min(a.getY(),b.getY()),Math.min(a.getZ(),b.getZ()));
    }
    private static BlockPos upper(BlockPos a,BlockPos b) {
        return new BlockPos(Math.max(a.getX(),b.getX()),Math.max(a.getY(),b.getY()),Math.max(a.getZ(),b.getZ()));
    }
    static BlockPos[] box("""))
    if patch <= 2:
        _edit(queue, ("s.getTickTimesNanos()", "s.tickTimes"),
              ("s.getAverageTickTimeNanos()/1e6", "s.getAverageTickTime()"))
        _edit(server, ("withCallback((success,value)->", "withCallback((context,success,value)->"))
        _edit(common / "WorldSurvey.java", ("Blocks.SHORT_GRASS", "Blocks.GRASS"))
    if patch == 1:
        _edit(common / "McpConfigScreen.java",
              ("double scrollX, double scrollY", "double scrollY"),
              ("mouseX, mouseY, scrollX, scrollY", "mouseX, mouseY, scrollY"),
              ("        super.render(graphics, mouseX, mouseY, partialTick);",
               "        renderBackground(graphics);\n        super.render(graphics, mouseX, mouseY, partialTick);"))
