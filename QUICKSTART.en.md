[简体中文](QUICKSTART.md) | **English** · [Project Home](README.en.md) · [Compatibility](COMPATIBILITY.en.md) · [MCP Guide](mcp/README.en.md)

# Minecraft MCP 0.3.0 Installation & Startup Guide

**For your first installation, keep your launcher's default JVM arguments.** This project does not require any `-Dminecraft_mcp.*` flags. Minecraft and the MCP server can be started in either order. In singleplayer, you must load into a world save before the world bridge becomes reachable; while on the title screen you can configure permissions beforehand.

**Recommended singleplayer order**: Install the matching mod → Install Node.js dependencies and configure Codex (or your MCP host) → Launch Minecraft and enter a world → Ask Codex to run a read-only connection check → Grant build permissions as needed. Afterwards, simply open Codex and Minecraft, load your save, and re-check the connection.

## 1. Choose Where to Install

| What you want to do | Where to install the Minecraft mod | Where to run Node.js MCP |
| --- | --- | --- |
| Inspect terrain, build structures, or control the player in a singleplayer save | Install once in that instance's `mods/` folder; the integrated server shares the same mod | The computer running Minecraft |
| Read/write the world on a dedicated server | Install in the dedicated server's `mods/` folder. Players do not need the mod if you only use world tools | Normally the machine hosting the dedicated server |
| Inspect local player state, capture screenshots, or control your character in multiplayer | Install on your local client. Installing on the client alone does not grant world-write access on a remote server | The player's computer |
| Generate offline designs only | No Minecraft or mod installation required | Any MCP host environment capable of running Node.js, using `minecraft_build` with `mode: "design"` |

The game bridge binds exclusively to `127.0.0.1`. If Codex and Minecraft run on separate machines, containers, or VMs, make sure the **Node.js process** can reach the target bridge. Simply replacing `127.0.0.1` with another machine's LAN IP will not connect. For cross-machine setups, run the MCP server alongside Minecraft and expose the MCP transport to the host over a protected channel. Never expose the game bridge directly to the public internet.

## 2. Install the Minecraft Mod

Supported Minecraft Java versions are **1.20.1–1.21.1 and 26.1–26.4**. Select a complete 64-bit Java runtime with `jdk.httpserver`, using Java 17, 21, or 25 as required by the game version. Pre-built mod JARs require neither a compiler nor Gradle. Pick the row matching your loader. See the [compatibility matrix](COMPATIBILITY.en.md) for every combination.

| Loader | Supported versions | Java | Files to place in the instance's `mods/` folder |
| --- | --- | --- | --- |
| Fabric | 1.20.1–1.21.1, 26.1–26.4 | 17, 21, or 25 as required by Minecraft | `minecraft-mcp-fabric-<version>-0.3.0.jar` plus the matching Fabric API |
| NeoForge | 1.20.1–1.21.1, 26.1–26.4 | 17, 21, or 25 as required by Minecraft | `minecraft-mcp-neoforge-<version>-0.3.0.jar` |
| Forge | 1.20.1 and 1.21.1 only | 17 or 21 | `minecraft-mcp-forge-<version>-0.3.0.jar` |

Distribution JARs are built separately for each Minecraft version and loader. Do not reuse one across versions or loaders. Install the matching version on the client and dedicated server when both sides are present. Without a paired client, MCP can report server-side validation only.

1. Close the target Minecraft client or dedicated server. If version isolation is enabled, open **that specific instance's game directory** from your launcher. Place the required file(s) from the table above into `mods/`, and remove older versions or the other loader's `minecraft_mcp` JAR.
2. If you only have source code, follow [Building and Verifying from Source](README.en.md#building-and-verifying-from-source) and run the matrix build and verification commands. Take the finished JARs from `release-dist/`.
3. Launch using your existing loader profile. In singleplayer, you can open **MCP Settings** from the title screen or pause menu; leave permissions at their defaults first, enter your world, and unpause. For a dedicated server, start it normally and wait for the world to finish loading. Do not try to run the mod JAR standalone.

## 3. Connect Codex

Install **Node.js 20 or newer and npm**. Keep `mcp/package.json`, `mcp/package-lock.json`, and the complete `mcp/src/` directory intact. Run the following commands from the project root (the first install requires network access to download locked dependencies or a populated npm cache):

```powershell
node --version
npm --version
npm --prefix ./mcp ci
node -p "require('node:path').resolve('mcp/src/index.mjs').replaceAll('\\', '/')"
```

The final line prints the absolute path to the MCP entrypoint. Open `%USERPROFILE%\.codex\config.toml` on Windows, or `~/.codex/config.toml` on macOS/Linux. Replace the example path below with the path printed above. If `[mcp_servers.minecraft]` already exists, update that section while preserving your other settings.

```toml
[mcp_servers.minecraft]
command = "node"
args = ["D:/Minecraft-MCP/mcp/src/index.mjs"]
```

Save the file and reload MCP servers or restart Codex. The default transport is **stdio** — Codex spawns Node.js automatically, so you do not need to run `npm start` in a separate terminal. If Codex cannot find `node`, run `(Get-Command node.exe).Source` in PowerShell and set `command` to that full path (forward slashes work inside TOML double quotes). For generic `mcpServers` JSON configs and optional HTTP transport, see [MCP Guide — Connection](mcp/README.en.md#connection).

## 4. Run a Read-Only Self-Check First

Send the following prompt to Codex (or your MCP host):

> Only check my Minecraft connection without modifying the world. Call `minecraft_instances` and list each endpoint's `online`, `side`, `world`, and mod version. If exactly one `server` is online, use its `instanceId` to call `minecraft_capabilities` and `minecraft_state`, and report the readings and build permissions. If multiple servers are online, list them first so I can choose.

| What You See | What It Means |
| --- | --- |
| 36 tools are listed, and all endpoints show `online: false` | The 0.3.0 Node.js MCP server is working. Check whether you have loaded into a world, and verify ports and tokens. A top-level `ok: true` alone does not indicate an online game |
| Both `server` and `client` are online in singleplayer | Normal. `server` manipulates the world; `client` operates on the local player. When properly paired, both share the same `worldSession` while having distinct `instanceId` values |
| Dedicated server shows only `server` online with 0 players | World reading works normally. Provide coordinates in loaded chunks or an anchor for building, since "near me" placement is unavailable without players |
| Only `client` is online | You can inspect the local player side. To build in the world, Node.js must be able to reach a server running the mod |

By default, `127.0.0.1:8765` is the server bridge and `127.0.0.1:8766` is the player (client) bridge. On the title screen, only the client adapter initializes; the player port begins listening once both player and world are ready. Leaving a singleplayer save shuts down both bridges for that world. After re-entering a world, call `minecraft_instances` again to refresh instance IDs. Regular calls cache discovery results for 15 seconds by default.

## 5. Grant Build Permissions When Needed

With a fresh config and no environment variable or JVM property presets, only `observe` and `player_observe` are enabled by default (`player_observe` allows reading current player state, inventory, and screenshots). All other permissions default to off, and the token defaults to empty. On shared machines, configure a bridge token and restrict read access to the config file.

In singleplayer, open **MCP Settings**, keep **Read world and player state** enabled, turn on **Edit blocks and the world** and **Run background tasks**, then click **Save** and return to the game. Standard blueprint construction requires `observe`, `world`, and `automation`; it does not require cheats, player OP, `command`, `player`, or `player_command`. Grant player control or command execution separately only when needed.

On a dedicated server, the administrator edits the corresponding four lines in `config/minecraft-mcp.properties` while leaving the rest of the file intact:

```properties
permissions.observe=true
permissions.world=true
permissions.automation=true
permissions.command=false
```

Dedicated servers re-check the config file every 10 game ticks. All four permission keys must be present and set to `true` or `false` for permission hot-reloading to apply. Restart the dedicated server after changing ports or the bridge token. A client connected to a remote server cannot authorize permissions on the server owner's behalf. Re-check `permissions` via `minecraft_capabilities` after saving.

## 6. Optional Settings and Troubleshooting

### Launcher Arguments and Configuration Precedence

On load, the mod reads and saves `config/minecraft-mcp.properties` inside the instance directory. Existing keys in the config file take priority; only missing keys fall back to the presets below. Changes saved through the in-game menu persist across restarts.

| Config File Key | Game Process Env Var | Optional JVM Property | Default When Unset |
| --- | --- | --- | --- |
| `permissions.*` | `MINECRAFT_MCP_PERMISSIONS` | `-Dminecraft_mcp.permissions=observe,world,automation` | Observe world and player |
| `network.serverPort` | `MINECRAFT_MCP_PORT` | None | `8765` |
| `network.clientPort` | `MINECRAFT_MCP_CLIENT_PORT` | None | `8766` |
| `security.token` | `MINECRAFT_MCP_TOKEN` | Supports `minecraft_mcp.token` property (avoid putting tokens on command lines) | Empty |

For permissions, precedence is: **existing key in config file → non-empty game process env var → JVM property → default**. For example, once `permissions.world=false` is saved in the file, adding a launcher flag will not override it. Passing `-Dminecraft_mcp.permissions=observe,command` enables server commands on a fresh first launch while still omitting `world` and `automation` needed for building — avoid copying such examples blindly. Modify permissions via **MCP Settings** or the config file instead. Do not place permission presets in system-wide environment variables, or they will affect other newly created instances. Setting game permission env vars only on Codex's Node.js process will not authorize the mod either.

If you changed bridge ports, add the env block below under `[mcp_servers.minecraft]` in Codex's config and update both addresses. `MINECRAFT_MCP_BRIDGE_URLS` replaces the entire default list and accepts HTTP base URLs only. When targeting a dedicated server alone, supply only the server URL. Restart the MCP process afterwards.

```toml
[mcp_servers.minecraft.env]
MINECRAFT_MCP_BRIDGE_URLS = "http://127.0.0.1:18765,http://127.0.0.1:18766"
```

When a bridge token is configured on the mod, pass the same `MINECRAFT_MCP_TOKEN` value to the Node.js process (never commit real tokens to a repository). Each Node.js process shares one bridge token across its configured endpoints. An optional HTTP transport is also available at `http://127.0.0.1:8787/mcp` when `MCP_TRANSPORT=http` is set; its `MCP_SERVER_TOKEN` is independent of the game bridge token.

### Common Symptoms

| Symptom | Check First |
| --- | --- |
| No **MCP Settings** button in game | Confirm you launched the intended Minecraft version and loader, installed Fabric API when using Fabric, used the right `mods/` folder, and removed old JARs. Check `logs/latest.log` for `minecraft_mcp 0.3.0` |
| Codex shows no Minecraft tools | Check Node.js version (`>=20`), entrypoint absolute path, and that `npm ci` succeeded. `ERR_MODULE_NOT_FOUND` usually means only `index.mjs` was copied or dependencies are missing. Do not set `MCP_TRANSPORT=http` when using default stdio |
| `bridge_unreachable` or `no_game_instance` | Load into a save or wait for the dedicated server to finish starting. Look for `bridge listening on 127.0.0.1` in logs/console. If `Address already in use` appears, assign non-conflicting ports per instance and update MCP URLs |
| `unauthorized` or HTTP 401 | Verify the target port and that both sides use the exact same bridge token. Restart whichever process had its token changed |
| `instance_required` or `instance_not_found` | Call `minecraft_instances` again and pass the intended `instanceId` explicitly. Even a singleplayer world exposes two online instances (`server` and `client`) |
| `permission_denied` | Check the target endpoint's actual permissions. Standard builds require `observe`, `world`, and `automation`. Local client settings do not affect remote servers |
| Connected, but tasks do not advance | Exit the singleplayer pause screen so game ticks resume. `chunk_not_loaded` means target chunks are unloaded. Query the existing `taskId` instead of resubmitting |
| Missing `com.sun.net.httpserver` or `jdk.httpserver` | Check which Java runtime the launcher selected. Use a full Java 17, 21 or 25 runtime matching your Minecraft version and preserve loader-generated module arguments. Manual `--add-modules jdk.httpserver` is usually unnecessary |

### Windows Error: `Unable to establish loopback connection`

Try this workaround **only** when startup fails and the stack trace contains both `UnixDomainSockets.connect` and `Invalid argument: connect`. It is unrelated to MCP permissions, port conflicts, or token validation.

Append the following line to the **affected instance's** JVM arguments (for dedicated servers, add it to the JVM args file or before `-jar` / the main class; do not put it in Minecraft game arguments or Codex's `args`):

```text
-Djdk.net.unixdomain.tmpdir=./.mcp-nio-fallback/socket
```

This intentionally points to a **non-existent directory** — do not create it. On the affected Windows JDK 21 environment, failing to create the internal Unix domain socket listener causes Java NIO to fall back to local TCP loopback. This setting affects the entire Java process; apply it only when reproducing the exact error, and remove it to return to default behavior. Do not set it globally via `JAVA_TOOL_OPTIONS`.

On a Windows test machine, standalone Java `Selector.open()` reproduced the same error. In the 1.21.1 dual-loader dedicated-server test, both Fabric and NeoForge 0.3.0 isolated dedicated servers failed during network initialization under defaults, started cleanly with this flag, passed `/health`, `/v1/capabilities`, and read-only world queries, and saved/exited cleanly. This observation applies only to that test environment — do not add the flag if normal startup works.
