[简体中文](README.md) | **English** · [Root README](../README.en.md) · [Quickstart](../QUICKSTART.en.md)

# Minecraft MCP 0.3.0 Usage Guide

This directory contains the unified MCP server shared by the Fabric, NeoForge, and Forge mods, built with **Node.js 20+** and the official TypeScript SDK (`@modelcontextprotocol/sdk`). The MCP service is shared across loaders while the game-side adapters handle version differences. For Minecraft mod installation, upgrades, and rollback, see the [Root README](../README.en.md).

## Connection

Run `npm ci` inside this directory. Update `args` in your MCP host configuration to the absolute path of `src/index.mjs`, then restart the MCP process and refresh the tool list. By default, the server uses **stdio** and is spawned directly by the host. For Codex TOML setup, first-time installation, and read-only self-checks, see the [Quickstart Guide](../QUICKSTART.en.md). The JSON example below works for hosts supporting `mcpServers`:

```json
{
  "mcpServers": {
    "minecraft": {
      "command": "node",
      "args": ["D:/Minecraft-MCP/mcp/src/index.mjs"]
    }
  }
}
```

By default, discovery probes `http://127.0.0.1:8765` (server bridge) and `http://127.0.0.1:8766` (client bridge). Set `MINECRAFT_MCP_BRIDGE_URLS` to a comma-separated list of local bridge URLs to override discovery. If a game bridge token is configured, pass the matching `MINECRAFT_MCP_TOKEN` to the MCP process. Never place tokens inside designs, logs, or validation records.

An optional Streamable HTTP transport can be enabled with `MCP_TRANSPORT=http`, listening at `http://127.0.0.1:8787/mcp` by default (`MCP_SERVER_HOST` and `MCP_SERVER_PORT` configure the bind address). Non-loopback bindings require `MCP_SERVER_TOKEN`, authenticated via `Authorization: Bearer ...`. This token protects the MCP HTTP endpoint and is independent of the game bridge token. Both the HTTP endpoint and game bridges enforce a 1,000,000-byte per-request body limit (including UTF-8, JSON framing, and Base64 overhead). Large inputs can be uploaded in chunks via `minecraft_upload_blueprint`, which creates a design revision without starting construction.

## Try Offline Design First

The parameters below invoke `minecraft_build` to generate a 9-block spruce beam. No running game instance or write permission is required. Free-build designs can combine geometry operations, legacy components, and per-block edits. The host AI interprets text, reference images, or both; `brief` records requirements and rationale only. Submitting an intent without geometry returns `design_required`.

```json
{
  "mode": "design",
  "brief": "Keep a 3-block overhang on the left",
  "program": {
    "version": 1,
    "ops": [
      {"op": "line", "from": [-3, 0, 0], "to": [5, 0, 0], "use": "spruce_log", "state": {"axis": "x"}}
    ]
  }
}
```

For full geometry specifications, see [Geometry Operations Guide (ZH)](PROGRAM.md). Each call selects one primary input: `program`, `components` with `size`, a full `blueprint`, or a `blueprintRef` containing `blueprintId` and `revision`. Keep the design and seed to reproduce weighted material distributions. Legacy residential templates remain available via [Residence & Component Blueprints (ZH)](BLUEPRINTS.md).

## On-Site Construction and Verification

1. Standard near-player builds can go straight to `minecraft_build`, with the host choosing `mode` based on user intent: `design` compiles offline, `preview` (default) inspects the live site read-only, `build` submits construction, and `patch` updates a region relative to a base revision. Use the [Spatial Tools (ZH)](SPATIAL.md) first when you need to inspect riverbanks, existing structures, or terrain elevation before designing.
2. When multiple servers are online, call `minecraft_instances` and specify `instanceId` explicitly. Specify `player` when multiple players are online, or provide an `anchor` / `origin` on zero-player dedicated servers. Verify placement evidence and loaded chunks for fixed locations or foundations. The world may still change after preview — pre-write checks inside the game are authoritative.
3. Generate a new stable `requestId` for every distinct write request and reuse the exact same ID on retries. If a response is lost, check the existing task or `minecraft_request_status` first; if the receipt is unknown or expired, re-scan the area before acting. Never reuse an old `requestId` after modifying the design.
4. `waitMs` bounds only the current tool call's wait duration. Once an in-flight `taskId` is returned, poll `minecraft_get_task` and pause, resume, or cancel if needed. Canceling preserves already-placed blocks. `minecraft_undo_build` selectively reverts blocks backed by available session history; player modifications or unsafe restorations are reported as conflicts.
5. `minecraft_build` defaults to `response: "summary"`. Use `details` or call `minecraft_build_report` with `reportId` for sections (`summary`, `design`, `site`, `changes`, `conflicts`, `paths`, `regions`, `timing`, `motion`) and paginate via `nextCursor`. Report IDs cannot be used for mutating controls such as pause or undo.
6. Inspect task status, actual block changes, already-matching cells, conflicts, unknown cells, and verification coverage separately. A finished task may still have conflicts. Visual checks require a paired client; manual interaction, redstone/mechanism tests, and reference-image comparisons must also be verified separately.

## Versions and Loaders

Game-side distribution covers Minecraft 1.20.1–1.21.1 and 26.1–26.4. Fabric and NeoForge are built for all of these versions. Forge is built only for 1.20.1 and 1.21.1. Java 17, 21, and 25 correspond to 1.20.1–1.20.4, 1.20.5–1.21.1, and 26.1–26.4. See the root [compatibility matrix](../COMPATIBILITY.en.md) for the build, static verification, and live-test scope of each combination.

## Permissions and Compatibility

Game-side configuration is stored in `config/minecraft-mcp.properties`. On first startup, missing keys initialize from `MINECRAFT_MCP_PERMISSIONS`, `MINECRAFT_MCP_PORT`, `MINECRAFT_MCP_CLIENT_PORT`, and `MINECRAFT_MCP_TOKEN`; existing file keys take precedence thereafter. Only observation is enabled by default. The in-game **MCP Settings** screen (title or pause menu) manages the local client and integrated server; remote dedicated servers are managed exclusively by their administrators.

| Purpose | Required Permissions or Preconditions |
| --- | --- |
| Terrain, world state, preview, and read-back | Server `observe` |
| Blueprint building, partitioned builds, and undo | Server `observe`, `world`, `automation`, plus loaded chunks, world border, and protection checks |
| Server commands | Additional server `command` |
| Client observation, player actions, and player commands | Client `player_observe`, `player`, and `player_command` respectively (subject to remote server rules) |
| Detached camera views | Matching client/server `worldSession` and dimension, loaded camera chunks, plus Spectator mode on remote servers |

Dedicated servers check the config file every 10 game ticks: complete server permission entries and valid budget/scan limits hot-reload automatically, and permissions can still be revoked even if a budget value is invalid. Verify port or token changes after restarting the dedicated server. Saving settings from the client UI restarts a bridge only if its corresponding port or token changed.

`build.adaptive`, `build.tickBudgetMs`, and `limits.fillBlocksPerTick` govern server scheduling, while `motion.adaptive` throttles client animation counts based on frame intervals. Scroll to client motion diagnostics in **MCP Settings** to view active count, cumulative skipped count, frame interval, and display limit — throttling affects visual rendering only. Config saves preserve unknown extension keys. Check `operations`, `permissions`, `limits`, and optional `buildFeatures`, `surveyFeatures`, and `motionFeatures` via `minecraft_capabilities`. If an older mod lacks a safety guarantee, use a legacy path with equivalent verification or upgrade the mod — never bypass protections with raw commands or fill tools.

## Tool Index

| Group | Tools (36 Total) |
| --- | --- |
| Free Build & Reporting | `minecraft_build`, `minecraft_build_report` |
| Service & Discovery | `minecraft_instances`, `minecraft_health`, `minecraft_capabilities`, `minecraft_state`, `minecraft_skills` |
| World & Commands | `minecraft_scan_blocks`, `minecraft_set_block`, `minecraft_fill_region`, `minecraft_execute_command`, `minecraft_batch_edit` |
| Spatial | `minecraft_scan_snapshot`, `minecraft_scan_terrain`, `minecraft_read_snapshot`, `minecraft_find_build_site`, `minecraft_detect_foundation`, `minecraft_analyze_structure` |
| Legacy Blueprints & Residences | `minecraft_create_blueprint`, `minecraft_upload_blueprint`, `minecraft_preview_blueprint`, `minecraft_build_blueprint`, `minecraft_build_house` |
| Tasks & Events | `minecraft_submit_task`, `minecraft_get_task`, `minecraft_pause_task`, `minecraft_resume_task`, `minecraft_cancel_task`, `minecraft_events`, `minecraft_request_status` |
| Verification & Recovery | `minecraft_verify_build`, `minecraft_diff_blueprint`, `minecraft_repair_blueprint`, `minecraft_undo_build` |
| Client | `minecraft_player_action`, `minecraft_capture_views` |

## Verification and History Scope

`npm test` runs the local offline test suite. `npm run benchmark` runs simulated comparisons. `npm run integration` writes to a live world and must only be executed after verifying the isolated test server identity, port, dimension, and test area in the script. Server execution timings, client visuals, and total host wait times should be measured separately — see [Performance Records (ZH)](PERFORMANCE.md).

Design revisions, reports, snapshots, tasks, and undo records each have bounded capacities and lifetimes. Restarting the MCP server clears in-memory process state while already-submitted game tasks may continue running. Re-confirm `worldSession` and inspect actual game state after a restart rather than assuming remaining partitions were submitted or continuing across different saves. Store the full design, seed, and placed coordinates externally if you need long-term replayability.

For optional read-only post-restart reconciliation, set `MINECRAFT_MCP_PROJECT_DIR` to a writable private local directory before starting the MCP server, then query manifests with the original `requestId` or `project:` task ID. Manifests exclude full blueprints, credentials, and permanent undo history, and cannot resume unsubmitted work. See [Restart Reconciliation & Capacity Limits (ZH)](PROGRAM.md).
