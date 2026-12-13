# Build only. Never deploy or link the repository checkout.
$ErrorActionPreference = 'Stop'
$stage = Join-Path $env:LOCALAPPDATA ('Fieldwork\QA-Sites\assistant-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
foreach ($part in 'public', 'lib', 'functions') {
    New-Item -ItemType Directory -Path (Join-Path $stage $part) | Out-Null
}
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($file in 'style.css', 'index.html', 'mark.svg', 'app.js', '_headers') {
        Copy-Item -LiteralPath (Join-Path 'qa-portal/public' $file) -Destination (Join-Path $stage 'public')
    }
    Copy-Item -LiteralPath qa-portal/function.mjs -Destination (Join-Path $stage 'functions/assistant.mjs')
    Copy-Item -LiteralPath qa-portal/netlify.toml -Destination $stage
    pnpm.cmd dlx esbuild@0.27.4 qa-portal/portal.mjs --bundle --platform=node --target=node22 --format=esm '--banner:js=import { createRequire as buildRequire } from ''node:module'';const require=buildRequire(import.meta.url);' "--outfile=$stage/lib/portal.mjs"
    if ($LASTEXITCODE) { throw 'QA bundle failed' }
    Write-Output $stage
} finally {
    Pop-Location
}
