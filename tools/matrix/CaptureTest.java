package com.minecraftmcp.common;

import java.io.ByteArrayInputStream;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Base64;
import java.util.Map;
import javax.imageio.ImageIO;

/** Headless regression checks for the 26.x encoder and pending capture slot. */
public final class CaptureTest {
    private static void check(boolean passed, String reason) {
        if (!passed) throw new AssertionError(reason);
    }

    private static void checkPng() throws Throwable {
        // Resolve only encode(). Enumerating all methods would also resolve the game's RenderTarget.
        var lookup = MethodHandles.privateLookupIn(ModernCapture.class, MethodHandles.lookup());
        var encode = lookup.findStatic(ModernCapture.class, "encode",
                MethodType.methodType(Map.class, int.class, int.class, int[].class));
        int[] pixels = {0xffff0000, 0xff00ff00, 0xff0000ff, 0xff123456, 0xffffffff, 0xff000000};
        Map<?, ?> result = (Map<?, ?>) encode.invokeExact(3, 2, pixels.clone());
        check(Boolean.TRUE.equals(result.get("ok")), "PNG encoding failed");
        check("image/png".equals(result.get("mimeType")), "wrong MIME type");
        check(Integer.valueOf(3).equals(result.get("width")) && Integer.valueOf(2).equals(result.get("height")),
                "wrong response dimensions");
        byte[] png = Base64.getDecoder().decode((String) result.get("data"));
        byte[] signature = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10};
        check(Arrays.equals(Arrays.copyOf(png, signature.length), signature), "wrong PNG signature");
        var image = ImageIO.read(new ByteArrayInputStream(png));
        check(image != null && image.getWidth() == 3 && image.getHeight() == 2, "wrong PNG dimensions");
        check(Arrays.equals(pixels, image.getRGB(0, 0, 3, 2, null, 0, 3)), "pixel color or order changed");
    }

    private static void checkSlot() {
        var first = ModernCapture.request();
        check(!first.isDone(), "first request did not wait for a frame");
        var second = ModernCapture.request();
        check(second.isDone() && Boolean.FALSE.equals(second.join().get("ok"))
                && "capture_busy".equals(second.join().get("error")), "busy request was not rejected");
        check(!first.isDone(), "busy request displaced the pending frame");
        ModernCapture.cancel();
        check(first.isDone() && Boolean.FALSE.equals(first.join().get("ok"))
                && "capture_cancelled".equals(first.join().get("error")), "pending capture was not cancelled");
        ModernCapture.cancel();
        var retry = ModernCapture.request();
        check(!retry.isDone() && retry != first, "slot did not reopen after cancellation");
        ModernCapture.cancel();
        check(retry.isDone() && "capture_cancelled".equals(retry.join().get("error")), "retry did not cancel");
    }

    public static void main(String[] args) throws Throwable {
        var source = ModernCapture.class.getProtectionDomain().getCodeSource().getLocation();
        check(Files.isSameFile(Path.of(source.toURI()), Path.of(args[0])), "unexpected ModernCapture source");
        ImageIO.setUseCache(false);
        checkPng();
        checkSlot();
        System.out.println("PASS PNG pixels, dimensions, MIME, busy, cancellation and retry");
    }
}
