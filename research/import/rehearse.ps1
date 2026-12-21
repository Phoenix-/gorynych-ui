param(
  [Parameter(Mandatory=$true)][string]$Upstream,
  [Parameter(Mandatory=$true)][string]$Stage,
  [string]$Revision = '18c7e6628cf3dc4d3457dc1ca14fa76fc9f44651',
  [string]$Pnpm = 'pnpm'
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $Stage) { throw 'Stage must not already exist.' }
$Upstream = (Resolve-Path -LiteralPath $Upstream).Path
New-Item -ItemType Directory -Path $Stage | Out-Null
$Stage = (Resolve-Path -LiteralPath $Stage).Path
$archive = Join-Path $Stage 'source.tar'
& git -c "safe.directory=$Upstream" -C $Upstream archive --format=tar --output=$archive $Revision -- package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json packages/ui packages/shared packages/plugin-ui LICENSE THIRD_PARTY_NOTICES.md
if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }
& tar -xf $archive -C $Stage
if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
Remove-Item -LiteralPath $archive
New-Item -ItemType Directory -Path (Join-Path $Stage 'preview') | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'main.tsx'),(Join-Path $PSScriptRoot 'index.html'),(Join-Path $PSScriptRoot 'preview.css') -Destination (Join-Path $Stage 'preview')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'vite.config.ts') -Destination $Stage
Push-Location $Stage
try {
  & $Pnpm install --frozen-lockfile --filter '@acpira/ui...'
  if ($LASTEXITCODE -ne 0) { throw 'install failed' }
  & $Pnpm exec vite build
  if ($LASTEXITCODE -ne 0) { throw 'build failed' }
  & git -c "safe.directory=$Upstream" -C $Upstream rev-parse "$Revision^{commit}"
  if ($LASTEXITCODE -ne 0) { throw 'revision resolution failed' }
} finally { Pop-Location }
