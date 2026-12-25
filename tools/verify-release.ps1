param(
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version = '0.3.0'
)

# Read-only package checks. Never starts a game, touches a save or calls a bridge.
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath "$PSScriptRoot\..").FullName
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Read-ArchiveText([IO.Compression.ZipArchive]$Zip, [string]$Name) {
    $entry = $Zip.GetEntry($Name)
    if ($null -eq $entry) { throw "Missing resource $Name" }
    $reader = [IO.StreamReader]::new($entry.Open(), [Text.Encoding]::UTF8)
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Assert-PackedClass([IO.Compression.ZipArchive]$Zip, [string]$Name) {
    $entry = $Zip.GetEntry($Name.Replace('.', '/') + '.class')
    if ($null -eq $entry) { throw "Missing class $Name" }
    $stream = $entry.Open()
    try {
        $header = [byte[]]::new(8)
        $stream.ReadExactly($header, 0, 8)
        if ([BitConverter]::ToString($header) -ne 'CA-FE-BA-BE-00-00-00-41') {
            throw "$Name must target Java 21"
        }
    } finally { $stream.Dispose() }
}

$node = Get-Content -LiteralPath "$root\mcp\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$lock = Get-Content -LiteralPath "$root\mcp\package-lock.json" -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
if ($node.version -ne $Version -or $lock.version -ne $Version -or $lock.packages[''].version -ne $Version) {
    throw 'MCP version and dependency lock must match the mod release'
}

foreach ($loader in 'fabric', 'neoforge') {
    $jar = Get-Item -LiteralPath "$root\$loader\build\libs\minecraft-mcp-$loader-1.21.1-$Version.jar"
    $zip = [IO.Compression.ZipFile]::OpenRead($jar.FullName)
    try {
        $mixins = @('minecraft_mcp.common.mixins.json', 'minecraft_mcp.client.mixins.json')
        if ($loader -eq 'fabric') {
            $metadata = Read-ArchiveText $zip 'fabric.mod.json' | ConvertFrom-Json
            if ($metadata.id -ne 'minecraft_mcp' -or $metadata.version -ne $Version -or
                $metadata.depends.minecraft -ne '1.21.1' -or $metadata.environment -ne '*') {
                throw 'Invalid Fabric metadata'
            }
            foreach ($side in 'main', 'client') {
                if ($metadata.entrypoints.$side.Count -ne 1) { throw "Unexpected $side entrypoint count" }
                Assert-PackedClass $zip $metadata.entrypoints.$side[0]
            }
            foreach ($name in $mixins) {
                if ($metadata.mixins -notcontains $name) { throw "Fabric mixin not registered: $name" }
            }
        } else {
            $metadata = Read-ArchiveText $zip 'META-INF/neoforge.mods.toml'
            if (-not $metadata.Contains("version=`"$Version`"") -or
                -not $metadata.Contains('modId="minecraft_mcp"') -or
                -not $metadata.Contains('versionRange="[1.21.1]"')) { throw 'Invalid NeoForge metadata' }
            Assert-PackedClass $zip 'com.minecraftmcp.neoforge.NeoForgeMinecraftMcp'
            Assert-PackedClass $zip 'com.minecraftmcp.neoforge.NeoForgeClient'
            $mixins += 'minecraft_mcp.neoforge.mixins.json'
            foreach ($name in $mixins) {
                if (-not $metadata.Contains("config=`"$name`"")) { throw "NeoForge mixin not registered: $name" }
            }
        }

        foreach ($name in $mixins) {
            $config = Read-ArchiveText $zip $name | ConvertFrom-Json
            if ($name -eq 'minecraft_mcp.client.mixins.json' -and $config.mixins -notcontains 'BeforeBroadcastMixin') {
                throw 'The broadcast hook must load on the dedicated server'
            }
            if ($name -eq 'minecraft_mcp.neoforge.mixins.json' -and $config.client -notcontains 'NeoSectionCompilerMixin') {
                throw 'Missing NeoForge section compiler hook'
            }
            foreach ($class in @($config.mixins) + @($config.client)) {
                if ($class) { Assert-PackedClass $zip "$($config.package).$class" }
            }
        }
        foreach ($name in 'ServerBridge','GameBridge','BuildQueue','BuildMotion','ClientBridge',
            'WorldSurvey','McpConfig','McpConfigScreen','MotionRenderer','MotionMesh','RequestLedger') {
            Assert-PackedClass $zip "com.minecraftmcp.common.$name"
        }
        if ([version]$Version -ge [version]'0.3.0') {
            foreach ($name in 'BuildBudget','BuildGuard') {
                Assert-PackedClass $zip "com.minecraftmcp.common.$name"
            }
        }
        $en = Read-ArchiveText $zip 'assets/minecraft_mcp/lang/en_us.json' | ConvertFrom-Json -AsHashtable
        $zh = Read-ArchiveText $zip 'assets/minecraft_mcp/lang/zh_cn.json' | ConvertFrom-Json -AsHashtable
        if ((Compare-Object @($en.Keys) @($zh.Keys)) -or -not $zh['gui.minecraft_mcp.open']) {
            throw 'English and Simplified Chinese language resources are inconsistent'
        }
        if ([version]$Version -ge [version]'0.3.0') {
            foreach ($key in 'motion_adaptive','diagnostics','diagnostics_text') {
                if (-not $en["gui.minecraft_mcp.$key"] -or -not $zh["gui.minecraft_mcp.$key"]) {
                    throw "Missing translation for $key"
                }
            }
        }
        [pscustomobject]@{
            Loader = $loader
            Minecraft = '1.21.1'
            Version = $Version
            MixinConfigs = $mixins.Count
            TranslationKeys = $zh.Count
            Bytes = $jar.Length
            SHA256 = (Get-FileHash -LiteralPath $jar.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            Path = $jar.FullName
        }
    } finally { $zip.Dispose() }
}
