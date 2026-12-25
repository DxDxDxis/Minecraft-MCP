import {isProject,projectControl} from './free-build.mjs';
import { createServer as createHttpServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod/v4";

import { call, chooseInstance, discoverInstances, DEFAULT_BRIDGE_URLS, requestBridge } from './bridge.mjs';
import { registerBuildTools, playerAction } from './build.mjs';
export { chooseInstance, discoverInstances, DEFAULT_BRIDGE_URLS, requestBridge };
export const SERVER_INFO = Object.freeze({ name: 'minecraft-mcp', version: '0.3.0' });
function instanceParameter() {
  return z.string().optional().describe('Instance id returned by minecraft_instances. Required when multiple game instances are online.');
}
function jsonToolResult(value) {
  const content = [{ type: "text", text: JSON.stringify(value, null, 2) }];
  if (value.ok === false) return { content, structuredContent: value, isError: true };
  if (typeof value.data === "string" && value.mimeType === "image/png") {
    return {
      content: [
        { type: "image", data: value.data, mimeType: value.mimeType },
        { type: "text", text: JSON.stringify({ ...value, data: "[PNG image attached as image content]" }, null, 2) },
      ],
    };
  }
  return { content, structuredContent: value };
}

async function callBridgeTool(path, args, method = "POST") {
  if(isProject(args.taskId))return jsonToolResult(await projectControl(path==='/v1/tasks/get'?'get_task':'cancel_task',args));
  const selected = await chooseInstance(args.instanceId);
  if (!selected.online) return jsonToolResult(selected);
  return jsonToolResult(await call(selected,path,args,method));
}

function registerTools(server) {
  const instanceId = instanceParameter();
  server.registerTool("minecraft_instances", {
    description: "List reachable Minecraft server and client mod bridges, their loader, version, world and available permissions.",
    inputSchema: {},
  }, async () => jsonToolResult({ ok: true, instances: await discoverInstances() }));

  server.registerTool("minecraft_health", {
    description: "Check a Minecraft bridge. Include instanceId when more than one instance is connected.",
    inputSchema: { instanceId },
  }, async ({ instanceId: id }) => callBridgeTool("/health", { instanceId: id }, "GET"));

  server.registerTool("minecraft_capabilities", {
    description: "Read the selected instance's supported actions and permission state before making changes.",
    inputSchema: { instanceId },
  }, async ({ instanceId: id }) => callBridgeTool("/v1/capabilities", { instanceId: id }, "GET"));

  server.registerTool("minecraft_state", {
    description: "Read game time, dimensions and online players. Include x, y and z to inspect the block and biome at a coordinate.",
    inputSchema: { instanceId, dimension: z.string().optional(), x: z.number().int().optional(), y: z.number().int().optional(), z: z.number().int().optional() },
  }, async (args) => callBridgeTool("/v1/state", args));

  server.registerTool("minecraft_set_block", {
    description: "Set one block through the selected game's server. Requires world-write permission.",
    inputSchema: { instanceId, requestId: z.string().min(1).max(128).optional(), dimension: z.string().optional(), x: z.number().int(), y: z.number().int(), z: z.number().int(), block: z.string().min(1), state: z.record(z.string(), z.string()).optional() },
  }, async (args) => callBridgeTool("/v1/world/set_block", args));

  const point = z.object({ x: z.number().int(), y: z.number().int(), z: z.number().int() });
  registerBuildTools(server, instanceId, point);
  server.registerTool("minecraft_fill_region", {
    description: "Fill a bounded cuboid with a block. The game mod enforces a per-operation block limit and reports changed and skipped counts.",
    inputSchema: { instanceId, requestId: z.string().min(1).max(128).optional(), dimension: z.string().optional(), from: point, to: point, block: z.string().min(1), state: z.record(z.string(), z.string()).optional(), replace: z.string().optional(), maxBlocks: z.number().int().min(1).max(100000).optional() },
  }, async (args) => callBridgeTool("/v1/world/fill", args));

  server.registerTool("minecraft_scan_blocks", {
    description: "Read block identifiers in a bounded cuboid. Large regions are rejected to avoid excessive game and model load.",
    inputSchema: { instanceId, dimension: z.string().optional(), from: point, to: point, maxBlocks: z.number().int().min(1).max(10000).optional() },
  }, async (args) => callBridgeTool("/v1/world/scan", args));

  server.registerTool("minecraft_execute_command", {
    description: "Run one server command with the server command source. Requires explicit command permission.",
    inputSchema: { instanceId, requestId: z.string().min(1).max(128).optional(), command: z.string().min(1) },
  }, async (args) => callBridgeTool("/v1/command", args));

  server.registerTool("minecraft_submit_task", {
    description: "Submit a supported bounded fill or server-command task. Requires automation permission.",
    inputSchema: { instanceId, requestId: z.string().min(1).max(128).optional(), type: z.enum(["fill", "fill_region", "command", "execute_command"]), dimension: z.string().optional(), from: point.optional(), to: point.optional(), block: z.string().optional(), state: z.record(z.string(), z.string()).optional(), command: z.string().optional(), maxBlocks: z.number().int().min(1).max(100000).optional() },
  }, async (args) => callBridgeTool("/v1/tasks", args));

  server.registerTool("minecraft_get_task", {
    description: "Read status and result for a task id.",
    inputSchema: { instanceId, taskId: z.string().min(1) },
  }, async (args) => callBridgeTool("/v1/tasks/get", args));

  server.registerTool("minecraft_cancel_task", {
    description: "Cancel a pending task by id.",
    inputSchema: { instanceId, requestId: z.string().min(1).max(128).optional(), taskId: z.string().min(1) },
  }, async (args) => callBridgeTool("/v1/tasks/cancel", args));

  server.registerTool("minecraft_events", {
    description: "Read recent game-bridge events after an optional cursor.",
    inputSchema: { instanceId, cursor: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(200).optional() },
  }, async (args) => callBridgeTool("/v1/events", args));

  server.registerTool("minecraft_player_action", {
    description: "Observe or control the connected local player. Actions use normal client interactions and remain constrained by the remote server.",
    inputSchema: {
      instanceId, requestId: z.string().min(1).max(128).optional(),
      action: z.enum(["state", "inventory", "screenshot", "look", "look_at", "move", "jump", "sprint", "select_slot", "break_block", "place_block", "interact", "attack", "use_item", "chat", "command", "handoff"]),
      x: z.number().optional(), y: z.number().optional(), z: z.number().optional(), yaw: z.number().optional(), pitch: z.number().optional(),
      keys: z.array(z.enum(["forward", "back", "left", "right", "jump", "sneak", "sprint"])).optional(), ticks: z.number().int().min(1).max(200).optional(),
      slot: z.number().int().min(0).max(8).optional(), message: z.string().optional(), command: z.string().optional(), distance: z.number().min(1).max(6).optional(),
    },
  }, async ({ instanceId: id, ...args }) => {
    const selected = await chooseInstance(id);
    if (!selected.online) return jsonToolResult(selected);
    if (selected.side !== "client") return jsonToolResult({ ok: false, error: "client_instance_required", message: "Select a client bridge instance returned by minecraft_instances." });
    return jsonToolResult(await playerAction(selected,args));
  });
}

export function createMcpServer() {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  registerTools(server);
  return server;
}

export async function startStdio() {
  const server = createMcpServer();
  await server.connect(new StdioServerTransport());
  console.error("minecraft-mcp started with stdio transport");
  return server;
}

export async function startHttp({ host = process.env.MCP_SERVER_HOST || "127.0.0.1", port = Number(process.env.MCP_SERVER_PORT || 8787) } = {}) {
  const expectedToken = process.env.MCP_SERVER_TOKEN || "";
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && !expectedToken) {
    throw new Error("MCP_SERVER_TOKEN is required when MCP_SERVER_HOST is not loopback");
  }
  const httpServer = createHttpServer(async (req, res) => {
    if (req.url !== "/mcp") { res.writeHead(404).end("Not found"); return; }
    if (host === "0.0.0.0" && !expectedToken) { res.writeHead(403).end("MCP_SERVER_TOKEN is required on non-loopback binds"); return; }
    if (expectedToken && req.headers.authorization !== `Bearer ${expectedToken}`) { res.writeHead(401).end("Unauthorized"); return; }
    if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") { res.writeHead(405).end(); return; }
    let body;
    if (req.method === "POST") {
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 1_000_000) { res.writeHead(413).end("Request too large"); return; } chunks.push(chunk); }
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { res.writeHead(400).end("Invalid JSON"); return; }
    }
    const mcp = createMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await mcp.connect(transport);
      res.once("close", () => { void transport.close(); void mcp.close(); });
      await transport.handleRequest(req, res, body);
    } catch (error) {
      console.error("MCP HTTP request failed", error);
      if (!res.headersSent) res.writeHead(500).end("MCP server error");
      await transport.close(); await mcp.close();
    }
  });
  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, resolve);
  });
  console.error(`minecraft-mcp listening on http://${host}:${port}/mcp`);
  return httpServer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if ((process.env.MCP_TRANSPORT || "stdio").toLowerCase() === "http") await startHttp();
  else await startStdio();
}

