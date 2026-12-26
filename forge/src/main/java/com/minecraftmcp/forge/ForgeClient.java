package com.minecraftmcp.forge;

import com.minecraftmcp.common.BuildMotion;
import com.minecraftmcp.common.ClientBridge;
import com.minecraftmcp.common.McpConfigScreen;
import com.minecraftmcp.common.MotionRenderer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.client.event.RenderLevelStageEvent;
import net.minecraftforge.client.event.ScreenEvent;
import net.minecraftforge.event.GameShuttingDownEvent;
import net.minecraftforge.event.TickEvent;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.common.Mod;

@Mod.EventBusSubscriber(modid = ForgeMinecraftMcp.MOD_ID, value = Dist.CLIENT)
public final class ForgeClient {
    private static boolean started;
    private ForgeClient() {}

    @SubscribeEvent
    public static void onClientTick(TickEvent.ClientTickEvent event) {
        if (event.phase != TickEvent.Phase.END) return;
        if (!started) {
            started = true;
            BuildMotion.client(MotionRenderer::receive, intent -> {
                var listener = Minecraft.getInstance().getConnection();
                return listener != null && ForgeMotion.sendIntent(listener.getConnection(), intent);
            }, MotionRenderer::stats);
            ClientBridge.start(ForgeMinecraftMcp.LOADER, ForgeMinecraftMcp.versionOf("forge"));
        }
        MotionRenderer.tick();
        ClientBridge.tick();
    }

    @SubscribeEvent
    public static void onRender(RenderLevelStageEvent event) {
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_ENTITIES) return;
        MotionRenderer.render(event.getPoseStack(), event.getCamera(), event.getFrustum());
    }

    @SubscribeEvent
    public static void onDisconnect(ClientPlayerNetworkEvent.LoggingOut event) {
        ClientBridge.disconnect();
        MotionRenderer.disconnect();
    }

    @SubscribeEvent
    public static void onScreenInit(ScreenEvent.Init.Post event) {
        var screen = event.getScreen();
        if (!(screen instanceof TitleScreen || screen instanceof PauseScreen)) return;
        Component label = Component.translatable("gui.minecraft_mcp.open");
        if (screen.children().stream().anyMatch(widget ->
                widget instanceof Button button && label.equals(button.getMessage()))) return;
        event.addListener(Button.builder(label, button ->
                Minecraft.getInstance().setScreen(new McpConfigScreen(screen)))
                .bounds(Math.max(0, screen.width - 96), 8, Math.min(88, screen.width), 20).build());
    }

    @SubscribeEvent
    public static void onGameShuttingDown(GameShuttingDownEvent event) {
        if (started) ClientBridge.stop();
        MotionRenderer.disconnect();
        started = false;
    }
}
