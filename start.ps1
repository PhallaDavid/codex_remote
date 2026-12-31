param([string]$Origin)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if ($Origin) { $env:REMOTE_ORIGIN = $Origin.TrimEnd('/') }
if (!(Test-Path -LiteralPath '.next-pair/BUILD_ID')) {
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Build failed' }
}
npm.cmd start
