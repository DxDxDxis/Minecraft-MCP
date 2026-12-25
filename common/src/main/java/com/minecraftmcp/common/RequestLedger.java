package com.minecraftmcp.common;

import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

/** A request id always denotes exactly one operation in this world session. */
final class RequestLedger {
    private record Receipt(String digest, CompletableFuture<Map<String,Object>> result, long acceptedNanos) {}
    private final Map<String,Receipt> log = new ConcurrentHashMap<>();
    // Preserve a compact fingerprint for every accepted id. Evicted results are never replayed.
    private final Queue<String> completed = new ArrayDeque<>();
    private synchronized void retain(String id,Receipt receipt,Map<String,Object> result){
        receipt.result.complete(result);completed.add(id);
        if(completed.size()>4096){
            String oldest=completed.remove();
            log.computeIfPresent(oldest,(k,old)->new Receipt(old.digest,CompletableFuture.completedFuture(error("receipt_expired")),old.acceptedNanos));
        }
    }
    private static final Gson JSON=new Gson();
    private static final int MAX_PARTS=128, MAX_BYTES=32*1024*1024;
    private static final class Upload {
        final byte[][] parts;
        final String digest;
        int count, bytes;
        long lastUsed=System.nanoTime();
        Upload(int total,String digest){this.parts=new byte[total][];this.digest=digest;}
    }
    private final Map<String,Upload> uploads=new HashMap<>();
    private static String digest(byte[] data) {
        try {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));}
        catch(Exception e){throw new IllegalStateException(e);}
    }
    private static Object canonical(Object value) {
        if(value instanceof Map<?,?> map){Map<String,Object> out=new TreeMap<>();map.forEach((k,v)->out.put(k.toString(),canonical(v)));return out;}
        if(value instanceof List<?> list)return list.stream().map(RequestLedger::canonical).toList();
        return value;
    }
    Map<String,Object> run(String path,Map<String,Object> body,Supplier<Map<String,Object>> work) {
        String id=Objects.toString(body.get("requestId"),"");
        if(id.isBlank() || id.length()>128)return error("invalid_request_id");
        // Transport upload ids may change when recovering a lost commit. The content digest must match.
        var identity=new LinkedHashMap<>(body);
        identity.keySet().removeAll(Set.of("waitMs","response","detail","verbosity"));
        if(path.equals("/v1/build/commit"))identity.remove("uploadId");
        String fingerprint=digest((path+JSON.toJson(canonical(identity))).getBytes(StandardCharsets.UTF_8));
        var receipt=new Receipt(fingerprint,new CompletableFuture<>(),System.nanoTime());
        var prev=log.putIfAbsent(id,receipt);
        if(prev!=null){
            if(!prev.digest.equals(fingerprint))return error("request_conflict");
            return prev.result.getNow(error("request_pending"));
        }
        try{var r=new LinkedHashMap<>(work.get()); r.put("requestId",id); retain(id,receipt,r); return r;}
        catch(RuntimeException ex){
            var r=ServerBridge.exception(ex);
            if("incomplete_upload".equals(r.get("error"))){
                r.putAll(uploadInfo(Objects.toString(body.get("uploadId"),"")));
                log.remove(id,receipt);
            }
            else retain(id,receipt,r);
            return r;
        }
    }
    Map<String,Object> lookup(Map<String,Object> body){
        String id=Objects.toString(body.get("requestId"),"");
        var receipt=log.get(id);
        if(receipt==null&&body.containsKey("uploadId")){
            var r=new LinkedHashMap<>(uploadInfo(Objects.toString(body.get("uploadId"),"")));
            r.put("ok",r.containsKey("missing"));if(!r.containsKey("missing"))r.put("error","upload_not_found");
            return r;
        }
        if(receipt==null)return error("request_not_found");
        if(!receipt.result.isDone())return Map.of("ok",false,"requestId",id,"error","request_pending","status","in_flight",
            "elapsedMs",(System.nanoTime()-receipt.acceptedNanos)/1e6,"retrySafe",false);
        var result=receipt.result.join();
        if("receipt_expired".equals(result.get("error")))return Map.of("ok",false,"error","receipt_expired","requestId",id,"retrySafe",false);
        return Map.of("ok",true,"result",result,"requestId",id,"scope","worldSession");
    }
    private synchronized Map<String,Object> uploadInfo(String id){
        var upload=uploads.get(id);
        if(upload==null||System.nanoTime()-upload.lastUsed>300_000_000_000L)return Map.of("uploadId",id,"available",false);
        List<Integer> missing=new ArrayList<>();
        for(int i=0;i<upload.parts.length;i++)if(upload.parts[i]==null)missing.add(i);
        return Map.of("uploadId",id,"available",true,"received",upload.count,"total",upload.parts.length,
                "missing",missing,"bytes",upload.bytes,"complete",missing.isEmpty());
    }
    private static Map<String,Object> error(String e){return Map.of("ok",false,"error",e);}
    synchronized Map<String,Object> part(Map<String,Object> req){
        uploads.values().removeIf(u->System.nanoTime()-u.lastUsed>300_000_000_000L);
        String id=Objects.toString(req.get("uploadId"),""), hash=Objects.toString(req.get("sha256"),"");
        int total=ServerBridge.integer(req.get("total")), index=ServerBridge.integer(req.get("index"));
        if(id.isBlank()||id.length()>128||!hash.matches("[0-9a-f]{64}")||total<1||total>MAX_PARTS||index<0||index>=total)return error("invalid_part");
        if(!uploads.containsKey(id)&&uploads.size()>=16)return error("upload_busy");
        byte[] data=Base64.getDecoder().decode(Objects.toString(req.get("data"),""));
        var upload=uploads.computeIfAbsent(id,k->new Upload(total,hash));
        if(data.length==0||upload.parts.length!=total||!upload.digest.equals(hash))return error("part_conflict");
        if(upload.parts[index]!=null){ if(!Arrays.equals(upload.parts[index],data))return error("part_conflict"); }
        else {
            if(upload.bytes+data.length>MAX_BYTES || uploads.values().stream().mapToInt(u->u.bytes).sum()+data.length>2*MAX_BYTES)return error("upload_too_large");
            upload.parts[index]=data;upload.bytes+=data.length;upload.count++;
        }
        upload.lastUsed=System.nanoTime();
        var r=new LinkedHashMap<>(uploadInfo(id));r.put("ok",true);return r;
    }
    synchronized Map<String,Object> assemble(Map<String,Object> req){
        String id=Objects.toString(req.get("uploadId"),"");var u=uploads.get(id);
        if(u==null||System.nanoTime()-u.lastUsed>300_000_000_000L||u.parts.length!=u.count)throw new IllegalArgumentException("incomplete_upload");
        byte[] bytes=new byte[u.bytes];int offset=0;
        for(var part:u.parts){System.arraycopy(part,0,bytes,offset,part.length);offset+=part.length;}
        if(!u.digest.equals(req.get("sha256"))||!digest(bytes).equals(u.digest))throw new IllegalArgumentException("digest_mismatch");
        Map<String,Object> data=JSON.fromJson(new String(bytes,StandardCharsets.UTF_8),new TypeToken<Map<String,Object>>(){}.getType());
        if(!Objects.equals(data.get("requestId"),req.get("requestId"))||!Objects.equals(data.get("dimension"),req.get("dimension")))throw new IllegalArgumentException("upload_identity_mismatch");
        for(String key:List.of("expectedInstanceId","expectedWorldSession","expectedDimension"))
            if(data.containsKey(key)&&!Objects.equals(data.get(key),req.get(key)))throw new IllegalArgumentException("upload_identity_mismatch");
        uploads.remove(id);return data;
    }
}
