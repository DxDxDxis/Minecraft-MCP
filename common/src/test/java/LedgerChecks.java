package com.minecraftmcp.common;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** Run against compiled common classes with Minecraft's Gson on the classpath. */
public final class LedgerChecks {
    private static void check(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    public static void main(String[] args) throws Exception {
        var ledger=new RequestLedger();var writes=new AtomicInteger();
        String path="/v1/build";
        var request=new LinkedHashMap<String,Object>();request.put("requestId","one");request.put("waitMs",0);request.put("response","full");
        request.put("edits",List.of(Map.of("at",List.of(-2,1,0),"paletteIndex",0)));
        Supplier<Map<String,Object>> work=()->{
            check("request_pending".equals(ledger.lookup(request).get("error")),"missing in-flight status");
            return Map.of("ok",true,"taskId","test-"+writes.incrementAndGet());
        };
        var first=ledger.run(path,request,work);
        var reordered=new LinkedHashMap<String,Object>();reordered.put("edits",List.of(Map.of("paletteIndex",0,"at",List.of(-2,1,0))));
        reordered.put("response","summary");reordered.put("waitMs",500);reordered.put("requestId","one");
        check(first.equals(ledger.run(path,reordered,work))&&writes.get()==1,"request replay");
        reordered.put("edits",List.of(Map.of("paletteIndex",0,"at",List.of(0,1,-2))));
        check("request_conflict".equals(ledger.run(path,reordered,work).get("error")),"array identity");
        for(int i=0;i<4096;i++)ledger.run(path,Map.of("requestId","fill-"+i),()->Map.of("ok",true));
        check("receipt_expired".equals(ledger.lookup(request).get("error")),"expired receipt");
        check("receipt_expired".equals(ledger.run(path,request,work).get("error"))&&writes.get()==1,"expired replay");
        byte[] bytes="{\"requestId\":\"test\",\"dimension\":\"minecraft:overworld\",\"phase\":\"建造\"}".getBytes(StandardCharsets.UTF_8);
        String digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        var body=new HashMap<String,Object>();body.put("uploadId","test-upload");body.put("sha256",digest);
        body.put("total",2);body.put("index",1);body.put("data",Base64.getEncoder().encodeToString(Arrays.copyOfRange(bytes,bytes.length-4,bytes.length)));
        check(List.of(0).equals(ledger.part(body).get("missing")),"out-of-order upload");
        check(List.of(0).equals(ledger.lookup(Map.of("uploadId","test-upload")).get("missing")),"missing part diagnosis");
        check(Integer.valueOf(1).equals(ledger.part(body).get("received")),"duplicate part");
        body.put("data","eA==");
        check("part_conflict".equals(ledger.part(body).get("error")),"conflicting part");
        var commit=Map.<String,Object>of("uploadId","test-upload","sha256",digest,"requestId","test","dimension","minecraft:overworld");
        var incomplete=ledger.run("/v1/build/commit",commit,()->ledger.assemble(commit));
        check("incomplete_upload".equals(incomplete.get("error"))&&List.of(0).equals(incomplete.get("missing")),"incomplete commit");
        body.put("index",0);body.put("data",Base64.getEncoder().encodeToString(Arrays.copyOf(bytes,bytes.length-4)));
        check(Boolean.TRUE.equals(ledger.part(body).get("complete")),"upload completion");
        var assembled=ledger.run("/v1/build/commit",commit,()->ledger.assemble(commit));
        check("建造".equals(assembled.get("phase")),"split UTF-8");
        check(assembled.equals(ledger.run("/v1/build/commit",commit,()->{throw new AssertionError("replayed committed upload");})),"commit deduplication");
        System.out.println("PASS canonical ordering, waiting, in-flight, content conflict and 4096-receipt eviction");
        System.out.println("PASS UTF-8 uploads, missing, duplicate, conflict, assembly and commit replay");
    }
}
