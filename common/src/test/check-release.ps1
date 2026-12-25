param(
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$GsonJar,
    [ValidateSet('fabric', 'neoforge', 'both')]
    [string]$Loader = 'both',
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version = '0.3.0'
)

# Compile the checks only. All code under test comes from the selected distribution JAR.
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath "$PSScriptRoot\..\..\..").FullName
if ($JavaHome) {
    $java = (Get-Item -LiteralPath "$JavaHome\bin\java.exe").FullName
    $javac = (Get-Item -LiteralPath "$JavaHome\bin\javac.exe").FullName
} else {
    $java = (Get-Command java.exe).Source
    $javac = (Get-Command javac.exe).Source
}
if (!$GsonJar) {
    foreach ($cacheRoot in @($env:GRADLE_USER_HOME, "$HOME\.gradle", "$root\.tools\neogradle", "$root\.gradle-home-fabric")) {
        if (!$cacheRoot) { continue }
        $cache = "$cacheRoot\caches\modules-2\files-2.1\com.google.code.gson\gson"
        if (!(Test-Path -LiteralPath $cache)) { continue }
        $GsonJar = Get-ChildItem -LiteralPath $cache -Recurse -Filter 'gson-*.jar' -File |
            Where-Object Name -Match '^gson-\d+(\.\d+)+\.jar$' |
            Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
        if ($GsonJar) { break }
    }
}
if (!$GsonJar) { throw 'Supply -GsonJar with the path to the Minecraft Gson dependency.' }
$GsonJar = (Get-Item -LiteralPath $GsonJar).FullName
$loaders = if ($Loader -eq 'both') { 'fabric', 'neoforge' } else { $Loader }
$sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot\java" -Filter '*.java' -File | ForEach-Object FullName)
foreach ($name in $loaders) {
    $archive = (Get-Item -LiteralPath "$root\$name\build\libs\minecraft-mcp-$name-1.21.1-$Version.jar").FullName
    $out = (New-Item -ItemType Directory -Path "$root\.tmp\checks-$name-$([guid]::NewGuid())" -Force).FullName
    $cp = "$out;$archive;$GsonJar"
    Write-Output "Checking $archive"
    & $javac -proc:none -encoding UTF-8 --release 21 -cp $cp -d $out @sources
    if ($LASTEXITCODE) { throw "Test compilation failed for $name" }
    foreach ($suite in 'MotionChecks', 'com.minecraftmcp.common.BudgetChecks', 'com.minecraftmcp.common.LedgerChecks') {
        & $java -cp $cp $suite $out
        if ($LASTEXITCODE) { throw "$suite failed for $name" }
    }
}

