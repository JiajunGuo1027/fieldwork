# Build a clean allow-list stage. Nothing here links or publishes a site.
$ErrorActionPreference = 'Stop'
$stage = Join-Path $env:LOCALAPPDATA ('Fieldwork\Assistant-Stages\browser-' + [Guid]::NewGuid().ToString('N'))
foreach ($part in 'public', 'lib', 'functions') {
    New-Item -ItemType Directory -Path (Join-Path $stage $part) -Force | Out-Null
}
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($file in 'style.css', 'mark.svg', '_headers') {
        Copy-Item -LiteralPath (Join-Path 'qa-portal/public' $file) -Destination (Join-Path $stage 'public')
    }
    foreach ($file in 'cloud.css', 'index.html', 'app.js') {
        Copy-Item -LiteralPath (Join-Path 'cloud-assistant/public' $file) -Destination (Join-Path $stage 'public')
    }
    Copy-Item -LiteralPath cloud-assistant/function.mjs -Destination (Join-Path $stage 'functions/assistant.mjs')
    Copy-Item -LiteralPath qa-portal/netlify.toml -Destination $stage
    pnpm.cmd dlx esbuild@0.27.4 cloud-assistant/portal.mjs --bundle --platform=node --target=node22 --format=esm '--banner:js=import { createRequire as buildRequire } from ''node:module'';const require=buildRequire(import.meta.url);' "--outfile=$stage/lib/portal.mjs"
    if ($LASTEXITCODE) { throw 'Gateway bundle failed' }
    node.exe tests/assistant-stage.mjs "$stage" | Out-Host
    if ($LASTEXITCODE) { throw 'Gateway verification failed' }
    Write-Output $stage
} finally {
    Pop-Location
}
