param([string[]]$Projects)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if ([version](node -p "process.versions.node") -lt [version]'22.23.0') { throw 'Install Node 22.23+ or 24 LTS' }
if (-not $env:CODEX_EXE -and -not (Get-Command codex.cmd -ErrorAction SilentlyContinue)) {
    npm.cmd install -g @openai/codex
    if ($LASTEXITCODE) { throw 'Codex installation failed' }
}
$cli = if ($env:CODEX_EXE) { $env:CODEX_EXE } else { 'codex.cmd' }
& $cli login status
if ($LASTEXITCODE) { & $cli login }
if ($LASTEXITCODE) { throw 'Sign in to Codex first' }
npm.cmd ci
if ($LASTEXITCODE) { throw 'Dependency installation failed' }
npm.cmd run build
if ($LASTEXITCODE) { throw 'Build failed' }
if (!$Projects) { $Projects = (Read-Host 'Trusted project directories separated by semicolons').Split(';') }
$Projects = @($Projects | ForEach-Object {
    if (!$_.Trim()) { throw 'Specify a project' }
    (Resolve-Path -LiteralPath $_.Trim()).ProviderPath
})
$secret = Read-Host 'New Codex Remote password (14 or more characters)' -AsSecureString
$oldEncoding = $OutputEncoding
try {
    $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    ([PSCredential]::new('remote',$secret)).GetNetworkCredential().Password | node store.mjs configure @Projects
    if ($LASTEXITCODE) { throw 'Configuration failed' }
} finally {
    $OutputEncoding = $oldEncoding
    $secret.Dispose()
}
Write-Host 'Ready. Run .\start.ps1'
