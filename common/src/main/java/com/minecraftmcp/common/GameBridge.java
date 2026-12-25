package com.minecraftmcp.common;

import java.util.Map;

/** Common, authenticated bridge dispatch. Session checks happen before queuing any work. */
public interface GameBridge {
    Map<String,Object> health();
    Map<String,Object> capabilities();
    Map<String,Object> request(String path, Map<String,Object> body);
}
