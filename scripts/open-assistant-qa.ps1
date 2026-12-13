param([switch]$Check)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
# Explorer does not inherit the Codex terminal's PATH. Keep changes process-local.
$command = Get-Command pnpm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($command -and (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue)) {
    $pnpm = $command.Source
} else {
    $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' |
        Where-Object { $_.Name -like 'OpenAI.CodexPrimaryRuntime.v*' -and $_.Status -eq 'Ok' } |
        Sort-Object Name -Descending
    foreach ($package in $runtime) {
        $bin = Join-Path $package.InstallLocation 'dependencies\node\bin'
        $candidate = Join-Path $package.InstallLocation 'dependencies\bin\fallback\pnpm.cmd'
        if ((Test-Path -LiteralPath $candidate -PathType Leaf) -and
            (Test-Path -LiteralPath (Join-Path $bin 'node.exe') -PathType Leaf)) {
            $env:Path = $bin + ';' + (Split-Path -Parent $candidate) + ';' + $env:Path
            $pnpm = $candidate
            break
        }
    }
}
if (!$pnpm) { throw 'The QA viewer needs Node and pnpm. Use the Fieldwork development shell.' }
if ($Check) { & $pnpm assistant:open --check }
else { & $pnpm assistant:open }
exit $LASTEXITCODE
