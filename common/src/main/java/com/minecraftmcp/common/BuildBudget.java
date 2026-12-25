package com.minecraftmcp.common;

import java.util.*;

/** Server-thread controller. Estimates only schedule work, never decide what may be skipped. */
final class BuildBudget {
    private static final class Cost {
        double mean;
        int samples;
        void add(long nanos, int units) {
            double value = (double)nanos / Math.max(1, units);
            mean = samples++ == 0 ? value : mean + .125 * (value - mean);
        }
    }
    private final Map<String, Cost> costs = new HashMap<>();
    private int limit = Integer.MAX_VALUE, healthy;
    private double previousAverage, trend;
    private String reason = "warming_up";
    int limit(int max) { return Math.min(max, limit); }
    String reason() { return reason; }
    double trend() { return trend; }
    int update(int max, long budget, boolean adaptive, double meanMs, double p95Ms, long spent) {
        trend = previousAverage == 0 ? 0 : .75 * trend + .25 * (meanMs - previousAverage);
        previousAverage = meanMs;
        limit = Math.min(limit, max);
        if (!adaptive) { healthy = 0; reason = "fixed"; return limit = max; }
        String pressure = spent > budget * 1.2 ? "queue_over_budget" : meanMs > 45 ? "average_mspt" :
                p95Ms > 52 && meanMs > 35 ? "p95_mspt" : trend > 1 && meanMs > 35 ? "rising_mspt" : "";
        if (!pressure.isEmpty()) {
            healthy = 0; reason = pressure;
            limit = Math.min(max, Math.max(16, limit / 2));
        } else if (++healthy >= 3) {
            reason = limit < max ? "recovering" : "configured_limit";
            limit = Math.min(max, limit + Math.max(16, max / 16));
        } else reason = "stabilizing";
        return limit;
    }
    void sample(String stage, long nanos, int units) {
        if (units > 0) costs.computeIfAbsent(stage, k -> new Cost()).add(nanos, units);
    }
    int capacity(String stage, long leftNanos, int slots, boolean adaptive) {
        if (leftNanos <= 0) return 0;
        Cost cost = costs.get(stage);
        if (!adaptive || cost == null || cost.samples < 8) return slots;
        return Math.min(slots, (int)(leftNanos / Math.max(1.0, cost.mean)));
    }
    Map<String, Double> costsMicros() {
        Map<String, Double> out = new TreeMap<>();
        costs.forEach((stage, cost) -> out.put(stage, cost.mean / 1000));
        return out;
    }
}
