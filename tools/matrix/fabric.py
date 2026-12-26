"""Fabric adapter generation. Only the bridge is packaged, never Fabric API or game classes."""
from __future__ import annotations

import io
import json
import os
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[2]
MAVEN = "https://maven.fabricmc.net/net/fabricmc/"
LOADER = "0.20.1"
# API baseline tested at compile time, minimum Fabric Loader declared by that API.
VERSIONS = {
    "1.20.1": ("0.92.13", "0.16.10"),
    "1.20.2": ("0.91.6", "0.14.22"),
    "1.20.3": ("0.91.1", "0.14.23"),
    "1.20.4": ("0.97.3", "0.15.1"),
    "1.20.5": ("0.97.8", "0.15.6"),
    "1.20.6": ("0.100.8", "0.15.6"),
    "1.21": ("0.102.0", "0.15.11"),
    "1.21.1": ("0.116.1", "0.15.11"),
    "26.1": ("0.145.1", "0.18.4"),
    "26.1.1": ("0.145.4", "0.18.4"),
    "26.1.2": ("0.155.5", "0.18.4"),
    "26.2": ("0.161.2", "0.18.4"),
    "26.3": ("0.170.0", "0.19.3"),
    "26.4": ("0.169.4", "0.20.0"),
}


def api(mc: str, cache: Path) -> Path:
    from pipeline import download
    version = f"{VERSIONS[mc][0]}+{mc}"
    name = f"fabric-api-{version}.jar"
    dest = cache / mc / "fabric-libs"
    artifact = download(f"{MAVEN}fabric-api/fabric-api/{version}/{name}", dest / name)
    merged = dest / f"modules-{version}.jar"
    if not merged.is_file():
        modules = {"fabric-api-base", "fabric-lifecycle-events-v1", "fabric-networking-api-v1", "fabric-screen-api-v1"}
        if not mc.startswith("26."):
            modules.add("fabric-rendering-v1")
        temporary = merged.with_suffix(".tmp")
        with zipfile.ZipFile(artifact) as parent, zipfile.ZipFile(temporary, "w") as out:
            for lib in json.loads(parent.read("fabric.mod.json"))["jars"]:
                with zipfile.ZipFile(io.BytesIO(parent.read(lib["file"]))) as child:
                    module = json.loads(child.read("fabric.mod.json"))["id"]
                    if module not in modules:
                        continue
                    modules.remove(module)
                    for path in child.namelist():
                        if path.startswith("net/fabricmc/fabric/") and path.endswith(".class"):
                            out.writestr(path, child.read(path))
        if modules:
            raise RuntimeError(f"Fabric API {version} missing {sorted(modules)}")
        temporary.replace(merged)
    return merged


def dependencies(mc: str, cache: Path) -> list[Path]:
    from pipeline import download
    loader = download(f"{MAVEN}fabric-loader/{LOADER}/fabric-loader-{LOADER}.jar",
                      cache / "libs" / f"fabric-loader-{LOADER}.jar")
    jar = api(mc, cache)
    if not mc.startswith("26."):
        from pipeline import remap
        named = jar.with_suffix(".named.jar")
        if not named.is_file():
            libs = (cache / mc / "cp.txt").read_text("utf-8").split(os.pathsep)
            remap(jar, named, mc, "intermediary", "named", [loader, *map(Path, libs[1:])])
        jar = named
    return [loader, jar]


def prepare(src: Path, resources: Path, mc: str, loader: str, cache: Path) -> list[Path]:
    from pipeline import RELEASE, java_version
    source = ROOT / "fabric" / "src"
    for side in ("main", "client"):
        shutil.copytree(source / side / "java", src, dirs_exist_ok=True)
    metadata = json.loads((source / "main/resources/fabric.mod.json").read_bytes())
    api_version, minimum = VERSIONS[mc]
    metadata["version"] = RELEASE
    metadata["depends"] = {"minecraft": mc, "java": f">={java_version(mc)}",
                           "fabricloader": f">={minimum}", "fabric-api": f">={api_version}+{mc}"}
    (resources / "fabric.mod.json").write_text(json.dumps(metadata, indent=2) + "\n", "utf-8")
    module = src / "com/minecraftmcp/fabric"
    server = module / "MinecraftMcpFabric.java"
    client = module / "MinecraftMcpFabricClient.java"
    main = server.read_text("utf-8")
    entry = client.read_text("utf-8")
    if java_version(mc) == 17:
        main = main.replace("import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;",
                            "import net.fabricmc.fabric.api.networking.v1.PacketByteBufs;")
        main = main[:main.index("        PayloadTypeRegistry.")] + """        ServerPlayNetworking.registerGlobalReceiver(BuildMotion.Intent.TYPE, (server, player, handler, buf, responder) -> {
            var intent = BuildMotion.Intent.read(buf);
            server.execute(() -> {
                if (player.connection == handler) intent.handle(player);
            });
        });
""" + main[main.index("        BuildMotion.register("):]
        main = main.replace("ServerPlayNetworking.send(player, batch);", """
                var buf = PacketByteBufs.create();
                BuildMotion.Batch.write(buf, batch);
                ServerPlayNetworking.send(player, BuildMotion.Batch.TYPE, buf);
           """)
        entry = entry.replace("ClientPlayNetworking.send(intent);", """var buf = net.fabricmc.fabric.api.networking.v1.PacketByteBufs.create();
            BuildMotion.Intent.write(buf, intent);
            ClientPlayNetworking.send(BuildMotion.Intent.TYPE, buf);""")
        entry = entry.replace("(batch, context) -> BuildMotion.receive(batch)", """(client, handler, buf, responder) -> {
            var batch = BuildMotion.Batch.read(buf);
            client.execute(() -> {
                if (client.getConnection() == handler) BuildMotion.receive(batch);
            });
        }""")
    elif mc.startswith("26."):
        main = main.replace(".playS2C()", ".clientboundPlay()").replace(".playC2S()", ".serverboundPlay()")
        entry = "\n".join(line for line in entry.splitlines() if "WorldRenderEvents" not in line) + "\n"
        entry = entry.replace("Screens.getButtons(", "Screens.getWidgets(")
        if not mc.startswith("26.1"):
            entry = entry.replace("client.setScreen(", "client.gui.setScreen(")
    server.write_text(main, "utf-8")
    client.write_text(entry, "utf-8")
    return dependencies(mc, cache)


def edit(path: Path, *changes: tuple[str, str]):
    text = path.read_text("utf-8")
    for before, after in changes:
        if before not in text:
            raise ValueError(f"Expected {before!r} in {path.name}")
        text = text.replace(before, after)
    path.write_text(text, "utf-8")


def modern_client(src: Path, resources: Path, mc: str, loader: str, cache: Path):
    """Adapt only staged client sources. Shared by the 26.x Fabric and NeoForge targets."""
    if not mc.startswith("26.") or mc not in VERSIONS:
        raise ValueError(f"Unexpected modern target: {mc}")
    shutil.copytree(ROOT / "common/versions/modern/client", src, dirs_exist_ok=True)
    common = src / "com/minecraftmcp/common"
    first = mc.startswith("26.1")
    _client(common, first)
    if mc in ("26.3", "26.4"):
        edit(common / "ClientBridge.java",
             ("p.swing(InteractionHand.MAIN_HAND);",
              """p.swing(InteractionHand.MAIN_HAND, p.getMainHandItem().getAttackAnimation(), false);
        p.connection.send(net.minecraft.network.protocol.game.ServerboundPunchPacket.INSTANCE);"""))
    _screen(common / "McpConfigScreen.java", mc, first)
    _motion(common, first)
    for file, mixins in {
        "common": ["FrameCaptureMixin"],
        "client": ["ExtractMotionMixin", "SubmitMotionMixin"],
    }.items():
        path = resources / f"minecraft_mcp.{file}.mixins.json"
        config = json.loads(path.read_bytes())
        config["client"].extend(mixins)
        path.write_text(json.dumps(config, indent=2) + "\n", "utf-8")


def _client(common: Path, first: bool):
    path = common / "ClientBridge.java"
    text = path.read_text("utf-8")
    text = text[:text.index("        if(pose.frames[0]<2)")] + """        if (pose.frames[0] < 2 || pendingView == pose) return;
        pendingView = pose;
        screenshot(pose.result, pose);
    }
    private CapturePose pendingView;
    private void screenshot(CompletableFuture<Map<String,Object>> result, CapturePose view) {
        if (!permitted("player_observe")) {
            result.complete(error("permission_denied","player_observe"));
            return;
        }
        Object world = minecraft.level;
        long gameTime = minecraft.level.getGameTime();
        ModernCapture.request().thenAccept(data -> minecraft.execute(() -> {
            if (result.isDone() || view != null && view != pose) return;
            if (current != this || minecraft.level != world || boundLevel != world || !permitted("player_observe")
                    || view != null && (!captureReason().isEmpty() || !BuildMotion.pairedSession().equals(captureSession)
                    || System.nanoTime() > view.deadline)) {
                result.complete(error("capture_cancelled","World or permission changed"));
            } else if (view == null) result.complete(data);
            else {
                var r = new LinkedHashMap<>(data);
                r.put("camera",Map.of("x",view.x,"y",view.y,"z",view.z,"yaw",view.yaw,"pitch",view.pitch,"fov",minecraft.options.fov().get()));
                r.put("gameTime",gameTime);
                result.complete(r);
            }
            if (view != null && view == pose) restoreView("finished");
        }));
    }
""" + text[text.index("    private void beginCapture("):]
    text = text[:text.index("    private Map<String,Object> screenshot()")] + text[text.index("    private Map<String,Object> handoff()"):]
    path.write_text(text, "utf-8")
    edit(path,
         ("import net.minecraft.client.Screenshot;\n", ""),
         ("import java.io.IOException;\n", ""),
         ("import java.util.Base64;\n", ""),
         ("pose=null;minecraft.options.hideGui=previousHud;", "pose=null;pendingView=null;minecraft.options.hideGui=previousHud;"),
         ('b.restoreView("disconnect");', 'b.restoreView("disconnect");ModernCapture.cancel();'),
         ('bridge.restoreView("reload");', 'bridge.restoreView("reload");ModernCapture.cancel();'),
         ('else future.complete(handle(request));', '''else if ("screenshot".equals(request.get("action"))) screenshot(future, null);
                    else future.complete(handle(request));'''),
         ('            case "screenshot" -> screenshot();\n', ""),
         (".dimension().location()", ".dimension().identifier()"),
         ("p.getInventory().selected=slot", "p.getInventory().setSelectedSlot(slot)"),
         ("p.getInventory().selected", "p.getInventory().getSelectedSlot()"))
    if first:
        edit(common / "mixin/FrameCaptureMixin.java",
             ("Minecraft.getInstance().gameRenderer.mainRenderTarget()", "Minecraft.getInstance().getMainRenderTarget()"))
    else:
        edit(path,
             ("minecraft.options.hideGui=previousHud;", "if(minecraft.gui.hud.isHidden()!=previousHud)minecraft.gui.hud.toggle();"),
             ("previousHud=minecraft.options.hideGui;minecraft.options.hideGui=true;",
              "previousHud=minecraft.gui.hud.isHidden();if(!previousHud)minecraft.gui.hud.toggle();"))
    edit(common / "mixin/CaptureCameraMixin.java",
         ('method="setup"', 'method="alignWithEntity"'),
         ("BlockGetter level,Entity entity,boolean detached,boolean reverse,float partial,CallbackInfo ci", "CallbackInfo ci"))


def _screen(path: Path, mc: str, first: bool):
    edit(path,
         ("import net.minecraft.client.Minecraft;", "import net.minecraft.client.Minecraft;\nimport net.minecraft.client.input.*;"),
         ("GuiGraphics", "GuiGraphicsExtractor"),
         ("drawCenteredString(", "centeredText("), ("drawString(", "text("), ("drawWordWrap(", "textWithWordWrap("),
         ("g.pose().pushPose()", "g.pose().pushMatrix()"), ("g.pose().popPose()", "g.pose().popMatrix()"),
         ("g.pose().translate(x,y,0); g.pose().scale(scale,scale,scale);",
          "g.pose().translate(x,y); g.pose().scale(scale,scale);"),
         ("g.renderItem(", "g.item("),
         ("0xFFFFFF,", "0xFFFFFFFF,"), ("0xFFFFFF)", "0xFFFFFFFF)"),
         ("0xFF6666)", "0xFFFF6666)"), ("0xD0D0D0,", "0xFFD0D0D0,"),
         ("public void render(GuiGraphicsExtractor graphics,", "public void extractRenderState(GuiGraphicsExtractor graphics,"),
         ("protected void renderWidget(", "protected void extractWidgetRenderState("),
         (".render(graphics, mouseX, mouseY, partialTick)", ".extractRenderState(graphics, mouseX, mouseY, partialTick)"),
         ("mouseClicked(double mouseX, double mouseY, int button) {",
          "mouseClicked(MouseButtonEvent event, boolean twice) {\n            double mouseX=event.x(), mouseY=event.y();"),
         ("mouseClicked(mouseX, mouseY, button)", "mouseClicked(event, twice)"),
         ("mouseReleased(double mouseX, double mouseY, int button)", "mouseReleased(MouseButtonEvent event)"),
         ("mouseReleased(mouseX, mouseY, button)", "mouseReleased(event)"),
         ("mouseDragged(double mouseX, double mouseY, int button, double dragX, double dragY) {",
          "mouseDragged(MouseButtonEvent event, double dragX, double dragY) {\n            double mouseY=event.y();"),
         ("mouseDragged(mouseX, mouseY, button, dragX, dragY)", "mouseDragged(event, dragX, dragY)"),
         ("keyPressed(int keyCode, int scanCode, int modifiers)", "keyPressed(KeyEvent event)"),
         ("keyPressed(keyCode, scanCode, modifiers)", "keyPressed(event)"),
         ("charTyped(char character, int modifiers)", "charTyped(CharacterEvent event)"),
         ("charTyped(character, modifiers)", "charTyped(event)"))
    if not first:
        edit(path, ("Minecraft.getInstance().setScreen(", "Minecraft.getInstance().gui.setScreen("))
    if mc == "26.4":
        edit(path,
             ("extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick)",
              "extractRenderState(GuiGraphicsExtractor graphics)"),
             ("extractWidgetRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick) {",
              """extractWidgetRenderState(GuiGraphicsExtractor graphics) {
            int mouseX=graphics.mouseX(), mouseY=graphics.mouseY();
            float partialTick=graphics.partialTicks();"""),
             ("extractRenderState(graphics, mouseX, mouseY, partialTick)", "extractRenderState(graphics)"))


def _motion(common: Path, first: bool):
    path = common / "MotionRenderer.java"
    text = path.read_text("utf-8")
    text = text[:text.index("    public static void render(")] + """    public static void extract(LevelRenderState state) {
        MotionFrame.clear(state);
        if (level == null || level != Minecraft.getInstance().level || state.cameraRenderState == null) return;
        var o=McpConfig.current().options();
        var camera=state.cameraRenderState;
        var frustum=camera.cullFrustum;
""" + text[text.index("        long frame=System.nanoTime();"):]
    text = text[:text.index("                pose.pushPose();")] + """                float oldScale=a.oldScale(now,o),newScale=a.newScale(now,o);
                draws.add(p, light, a.before, oldScale);
                draws.add(p, light, a.after, newScale);
                if(firstDraw==0 && ((!a.before.isAir() && oldScale>=.001f)||(!a.after.isAir()&&newScale>=.001f)))
                    firstDraw=System.currentTimeMillis();
            }
        }
        draws.publish(state);
""" + text[text.index("        visibleSections=visible;"):]
    text = text[:text.index("    private static void draw(")] + "}\n"
    path.write_text(text, "utf-8")
    edit(path,
         ("import com.mojang.blaze3d.vertex.PoseStack;", "import net.minecraft.client.renderer.state.level.LevelRenderState;"),
         ("import net.minecraft.client.renderer.LightTexture;", "import net.minecraft.util.LightCoordsUtil;"),
         ("import net.minecraft.client.renderer.MultiBufferSource;", ""),
         ("Minecraft.getInstance().levelRenderer.setSectionDirtyWithNeighbors(", "level.setSectionDirtyWithNeighbors("),
         ("sections.clear(); active=0;", "MotionFrame.reset(); sections.clear(); active=0;"),
         (".dimension().location()", ".dimension().identifier()"),
         (".getMainCamera().getPosition()", ".getMainCamera().position()" if first else ".mainCamera().position()"),
         ("MultiBufferSource.BufferSource buffers=mc.renderBuffers().bufferSource();", "var draws=new MotionFrame();"),
         ("Vec3 eye=camera.getPosition(); ", ""),
         ("LevelRenderer.getLightColor(", "LevelRenderer.getLightCoords(" if first else "LightCoordsUtil.getLightCoords("),
         ("LightTexture.", "LightCoordsUtil."))
    mixin = common / "motionmixin"
    edit(mixin / "RenderRegionMixin.java", ("RenderChunkRegion", "RenderSectionRegion"),
         ("protected Level level;", "private net.minecraft.client.multiplayer.ClientLevel level;"))
    edit(mixin / "CompiledMaskMixin.java",
         ("SectionRenderDispatcher.CompiledSection.class", "net.minecraft.client.renderer.chunk.CompiledSectionMesh.class"))
    edit(mixin / "SectionInstalledMixin.java",
         ("import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;",
          "import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;\nimport net.minecraft.client.renderer.chunk.SectionMesh;"),
         ("getOrigin()", "getRenderOrigin()"), ('method="setCompiled"', 'method="setSectionMesh"'),
         ("SectionRenderDispatcher.CompiledSection mesh, CallbackInfo ci", "SectionMesh mesh, CallbackInfoReturnable<SectionMesh> ci"))
