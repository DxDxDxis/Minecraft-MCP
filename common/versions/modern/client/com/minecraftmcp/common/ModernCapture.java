package com.minecraftmcp.common;

import com.mojang.blaze3d.pipeline.RenderTarget;
import net.minecraft.client.Screenshot;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import javax.imageio.ImageIO;

/** Read pixels at the end of the render pass. Never wait for the GPU on the client thread. */
public final class ModernCapture {
    private ModernCapture() {}

    private static final AtomicReference<CompletableFuture<Map<String, Object>>> pending = new AtomicReference<>();

    static CompletableFuture<Map<String, Object>> request() {
        var next = new CompletableFuture<Map<String, Object>>();
        if (!pending.compareAndSet(null, next)) {
            next.complete(failure("capture_busy", "A frame is already pending"));
        }
        return next;
    }

    static void cancel() {
        var old = pending.getAndSet(null);
        if (old != null) old.complete(failure("capture_cancelled", "World or camera changed"));
    }

    public static void render(RenderTarget target) {
        var result = pending.getAndSet(null);
        if (result == null || result.isDone()) return;
        try {
            Screenshot.takeScreenshot(target, image -> {
                try (image) {
                    int width = image.getWidth(), height = image.getHeight();
                    int[] pixels = image.getPixels(); // copied ARGB data, detached from native memory
                    CompletableFuture.supplyAsync(() -> encode(width, height, pixels))
                            .whenComplete((data, error) -> {
                                if (error == null) result.complete(data);
                                else result.complete(failure("screenshot_failed", error.toString()));
                            });
                } catch (RuntimeException error) {
                    result.complete(failure("screenshot_failed", error.toString()));
                }
            });
        } catch (RuntimeException error) {
            result.complete(failure("screenshot_failed", error.toString()));
        }
    }

    private static Map<String, Object> encode(int width, int height, int[] pixels) {
        var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        image.setRGB(0, 0, width, height, pixels, 0, width);
        try (var bytes = new ByteArrayOutputStream()) {
            if (!ImageIO.write(image, "png", bytes)) throw new IOException("PNG encoder unavailable");
            return Map.of("ok", true, "mimeType", "image/png",
                    "data", Base64.getEncoder().encodeToString(bytes.toByteArray()), "width", width, "height", height);
        } catch (IOException error) {
            return failure("screenshot_failed", error.toString());
        }
    }

    private static Map<String, Object> failure(String code, String message) {
        return Map.of("ok", false, "error", code, "message", message);
    }
}
