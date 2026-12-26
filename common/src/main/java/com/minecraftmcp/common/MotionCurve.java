package com.minecraftmcp.common;

/** Pure monotonic-clock curves shared by the world renderer and the settings preview. */
public final class MotionCurve {
    private MotionCurve() {}
    public static float place(double elapsed, int duration, int damping) {
        double u = Math.max(0, Math.min(1, elapsed / duration));
        double z = damping / 100.0, beta = Math.sqrt(1 - z*z), v = 9.1 * u;
        double s = 1 - 0.96 * Math.exp(-z * v) * (Math.cos(beta*v) + z/beta * Math.sin(beta*v));
        double k = Math.max(0, Math.min(1, (u - 0.8) * 5));
        return (float)(s + (1-s) * k*k*(3-2*k));
    }
    public static float remove(double elapsed, double duration) {
        double t = Math.max(0, Math.min(1, elapsed / duration));
        return (float)(1 - t*t*(3-2*t));
    }
}
