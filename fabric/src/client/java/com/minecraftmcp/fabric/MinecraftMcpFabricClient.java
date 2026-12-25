package com.minecraftmcp.fabric;

import com.minecraftmcp.common.ClientBridge;
import com.minecraftmcp.common.BuildMotion;
import com.minecraftmcp.common.MotionRenderer;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.rendering.v1.WorldRenderEvents;
import com.minecraftmcp.common.McpConfig;
import com.minecraftmcp.common.McpConfigScreen;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientLifecycleEvents;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class MinecraftMcpFabricClient implements ClientModInitializer {
    private static final Logger LOGGER = LoggerFactory.getLogger("minecraft_mcp/client");

    @Override
    public void onInitializeClient() {
        McpConfig.load(FabricLoader.getInstance().getConfigDir());
        BuildMotion.client(MotionRenderer::receive, intent -> {
            if (!ClientPlayNetworking.canSend(BuildMotion.Intent.TYPE)) return false;
            ClientPlayNetworking.send(intent);
            return true;
        }, MotionRenderer::stats);
        ClientPlayNetworking.registerGlobalReceiver(BuildMotion.Batch.TYPE, (batch, context) -> BuildMotion.receive(batch));
        ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
            ClientBridge.disconnect();
            MotionRenderer.disconnect();
        });
        WorldRenderEvents.AFTER_ENTITIES.register(context -> MotionRenderer.render(context.matrixStack(), context.camera(), context.frustum()));
        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            MotionRenderer.tick();
            ClientBridge.tick();
        });
        ScreenEvents.AFTER_INIT.register((client, screen, scaledWidth, scaledHeight) -> {
            if (screen instanceof TitleScreen || screen instanceof PauseScreen) {
                Component label = Component.translatable("gui.minecraft_mcp.open");
                if (Screens.getButtons(screen).stream().anyMatch(button -> label.equals(button.getMessage()))) return;
                Button button = Button.builder(label,
                                pressed -> client.setScreen(new McpConfigScreen(screen)))
                        .bounds(Math.max(0, scaledWidth - 96), 8, Math.min(88, scaledWidth), 20).build();
                Screens.getButtons(screen).add(button);
            }
        });
        ClientLifecycleEvents.CLIENT_STARTED.register(client -> {
            String loaderVersion = FabricLoader.getInstance().getModContainer("fabricloader")
                    .map(container -> container.getMetadata().getVersion().getFriendlyString())
                    .orElse("unknown");
            ClientBridge.start("fabric", loaderVersion);
            LOGGER.info("Minecraft MCP Fabric client adapter started (Fabric Loader {})", loaderVersion);
        });
        ClientLifecycleEvents.CLIENT_STOPPING.register(client -> {
            ClientBridge.stop();
            MotionRenderer.disconnect();
            LOGGER.info("Minecraft MCP Fabric client adapter stopped");
        });
    }
}

