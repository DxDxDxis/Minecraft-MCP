param(
    [string]$JavaHome,
    [string]$GsonJar,
    [ValidateSet('fabric', 'neoforge', 'forge', 'both', 'all')][string]$Loader = 'all',
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version = '0.3.0',
    [string]$Minecraft
)

# Compile tests independently against each final JAR. No game or world access.
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath "$PSScriptRoot\..\..\..").FullName
$arguments = @('-B', (Join-Path $root 'tools/matrix/verify.py'), '--tests', '--version', $Version)
if ($Loader -eq 'both') { $arguments += @('--loader', 'fabric', 'neoforge') }
elseif ($Loader -ne 'all') { $arguments += @('--loader', $Loader) }
if ($Minecraft) { $arguments += @('--mc', $Minecraft) }
if ($GsonJar) { $arguments += @('--gson', (Get-Item -LiteralPath $GsonJar).FullName) }
$priorPath = $env:PATH
try {
    if ($JavaHome) { $env:PATH = (Join-Path $JavaHome 'bin') + [IO.Path]::PathSeparator + $priorPath }
    & python @arguments
    if ($LASTEXITCODE) { throw "Distribution tests failed (exit $LASTEXITCODE)" }
} finally { $env:PATH = $priorPath }
