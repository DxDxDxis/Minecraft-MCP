param(
    [ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version = '0.3.0',
    [switch]$Checksums
)

# Offline matrix check. Run with -Checksums to include the published MCP bundles and report.
$ErrorActionPreference = 'Stop'
$arguments = @('-B', (Join-Path $PSScriptRoot 'matrix/verify.py'), '--version', $Version)
if ($Checksums) { $arguments += '--checksums' }
& python @arguments
if ($LASTEXITCODE) { throw "Release validation failed (exit $LASTEXITCODE)" }
