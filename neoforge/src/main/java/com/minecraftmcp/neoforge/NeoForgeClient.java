package com.minecraftmcp.neoforge;

import com.minecraftmcp.common.ClientBridge;
import com.minecraftmcp.common.BuildMotion;
import com.minecraftmcp.common.MotionRenderer;
import net.neoforged.neoforge.network.PacketDistributor;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;
import com.minecraftmcp.common.McpConfig;
import com.minecraftmcp.common.McpConfigScreen;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.common.EventBusSubscriber;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.event.GameShuttingDownEvent;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;

/** FML only registers this class on a physical client. */
@EventBusSubscriber(modid = NeoForgeMinecraftMcp.MOD_ID, value = Dist.CLIENT)
public final class NeoForgeClient {
    private static boolean started;

    private NeoForgeClient() {}

    @SubscribeEvent
    public static void onClientTick(ClientTickEvent.Post event) {
        // Start once on the game thread, even when the user stays on the title screen.
        if (!started) {
            started = true;
            BuildMotion.client(MotionRenderer::receive, intent -> {
                var connection = Minecraft.getInstance().getConnection();
                if (connection == null || !connection.hasChannel(BuildMotion.Intent.TYPE)) return false;
                PacketDistributor.sendToServer(intent);
                return true;
            }, MotionRenderer::stats);
            ClientBridge.start("neoforge", NeoForgeMinecraftMcp.version());
        }
        MotionRenderer.tick();
        ClientBridge.tick();
    }

    @SubscribeEvent
    public static void onRender(RenderLevelStageEvent event) {
        if (event.getStage() == RenderLevelStageEvent.Stage.AFTER_ENTITIES)
            MotionRenderer.render(event.getPoseStack(), event.getCamera(), event.getFrustum());
    }

    @SubscribeEvent
    public static void onDisconnect(ClientPlayerNetworkEvent.LoggingOut event) {
        ClientBridge.disconnect();
        MotionRenderer.disconnect();
    }

    @SubscribeEvent
    public static void onScreenInit(ScreenEvent.Init.Post event) {
        if (event.getScreen() instanceof TitleScreen || event.getScreen() instanceof PauseScreen) {
            Component label = Component.translatable("gui.minecraft_mcp.open");
            if (event.getScreen().children().stream().anyMatch(widget ->
                    widget instanceof Button button && label.equals(button.getMessage()))) return;
            int width = event.getScreen().width;
            Button button = Button.builder(label,
                            pressed -> Minecraft.getInstance().setScreen(new McpConfigScreen(event.getScreen())))
                    .bounds(Math.max(0, width - 96), 8, Math.min(88, width), 20).build();
            event.addListener(button);
        }
    }

    @SubscribeEvent
    public static void onGameShuttingDown(GameShuttingDownEvent event) {
        if (started) ClientBridge.stop();
        MotionRenderer.disconnect();
        started = false;
    }
}

