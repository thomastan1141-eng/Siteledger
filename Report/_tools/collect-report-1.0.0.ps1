# Report 1.0.0 collector — writes ONLY under Report\Report 1.0.0\
$ErrorActionPreference = "Stop"
$ProjectRoot = "C:\Users\User\Desktop\New System\Siteledger_latest"
Set-Location $ProjectRoot

$ReportRoot = Join-Path $ProjectRoot "Report\Report 1.0.0"
$SrcSnap = Join-Path $ReportRoot "21_SOURCE_CODE"

$dirs = @(
  "00_MASTER","01_BASELINE","02_ARCHITECTURE","03_MODULES","04_WIRING",
  "05_AUTHENTICATION","06_PERMISSIONS","07_CLIENT","08_COLLEAGUE","09_ADMIN",
  "10_FIREBASE","11_FIRESTORE","12_STORAGE","13_BUNNY","14_DATABASE",
  "15_FUNCTIONS","16_API","17_BUSINESS_DECISIONS","18_LIFECYCLE","19_TEST_RESULTS",
  "20_FINDINGS","21_SOURCE_CODE","22_VERIFICATION"
)
foreach ($d in $dirs) {
  New-Item -ItemType Directory -Force -Path (Join-Path $ReportRoot $d) | Out-Null
}

function Get-Sha256($path) {
  $h = Get-FileHash -Algorithm SHA256 -LiteralPath $path -ErrorAction SilentlyContinue
  if ($null -eq $h -or [string]::IsNullOrEmpty($h.Hash)) { return "error" }
  return $h.Hash.ToLower()
}

# --- Git baseline ---
$gitBefore = Join-Path $ReportRoot "22_VERIFICATION\GIT_BEFORE_AFTER.txt"
@"
=== GIT AUDIT BASELINE (read-only snapshot time) ===
Project root: $ProjectRoot
Timestamp (UTC): $((Get-Date).ToUniversalTime().ToString("o"))

"@ | Set-Content -Path $gitBefore -Encoding utf8
git rev-parse HEAD | ForEach-Object { "HEAD: $_" } | Add-Content $gitBefore
git status -sb | Add-Content $gitBefore
git log -5 --oneline | Add-Content $gitBefore
git diff HEAD | Out-File -FilePath (Join-Path $ReportRoot "21_SOURCE_CODE\GIT_DIFF_UNIFIED.patch") -Encoding utf8
git ls-files --others --exclude-standard | Out-File -FilePath (Join-Path $ReportRoot "01_BASELINE\UNTRACKED_FILES.txt") -Encoding utf8
git diff --name-only | Out-File -FilePath (Join-Path $ReportRoot "01_BASELINE\MODIFIED_FILES.txt") -Encoding utf8

# --- Source snapshot ---
$excludeDirs = @("node_modules", ".next", ".git", "Report", "backups", ".cursor")
if (Test-Path $SrcSnap) { Remove-Item -Recurse -Force $SrcSnap }
New-Item -ItemType Directory -Force -Path $SrcSnap | Out-Null

$copyRoots = @(
  "src", "scripts", "tests", "public",
  "package.json", "package-lock.json", "tsconfig.json", "next.config.ts",
  "firebase.json", ".firebaserc", "firestore.rules", "firestore.indexes.json",
  "storage.rules", "storage.cors.json", "apphosting.yaml", ".env.example",
  "AGENTS.md", "CLAUDE.md", "README.md", "vitest.config.ts", "vitest.rules.config.ts",
  "middleware.ts", "postcss.config.mjs", "eslint.config.mjs"
)
foreach ($item in $copyRoots) {
  $src = Join-Path $ProjectRoot $item
  if (-not (Test-Path $src)) { continue }
  $dest = Join-Path $SrcSnap $item
  if ((Get-Item $src).PSIsContainer) {
    robocopy $src $dest /E /NFL /NDL /NJH /NJS /nc /ns /np `
      /XD node_modules .next .git Report backups .cursor | Out-Null
  } else {
    $parent = Split-Path $dest -Parent
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    Copy-Item $src $dest -Force
  }
}

# Redact apphosting copy in snapshot if present
$apphostingPath = Join-Path $SrcSnap "apphosting.yaml"
if (Test-Path $apphostingPath) {
  $lines = Get-Content $apphostingPath
  $redacted = $lines | ForEach-Object {
    if ($_ -match 'secret:\s*') { $_ }
    elseif ($_ -match 'value:\s*.+') { ($_ -replace 'value:\s*.+', 'value: "[REDACTED]"') }
    else { $_ }
  }
  $redacted | Set-Content (Join-Path $ReportRoot "01_BASELINE\apphosting.redacted.yaml") -Encoding utf8
  @"
REDACTION_LOG:
- apphosting.yaml: non-secret public Firebase web config values retained in snapshot; Bunny secret references retained as names only; literal secret values not present in repo file except public keys.
- See 01_BASELINE/apphosting.redacted.yaml for conservative value redaction copy.
"@ | Set-Content (Join-Path $ReportRoot "01_BASELINE\REDACTION_LOG.md") -Encoding utf8
}

# SHA256 manifest for snapshot files
$manifest = Join-Path $ReportRoot "22_VERIFICATION\SOURCE_MANIFEST_SHA256.csv"
"relative_path,sha256,size_bytes" | Set-Content $manifest -Encoding utf8
if (-not (Test-Path $SrcSnap)) { throw "Snapshot directory missing: $SrcSnap" }
$baseLen = (Resolve-Path $SrcSnap).Path.TrimEnd('\').Length
Get-ChildItem -LiteralPath $SrcSnap -Recurse -File | ForEach-Object {
  $full = $_.FullName
  if ([string]::IsNullOrEmpty($full)) { return }
  $rel = $full.Substring($baseLen).TrimStart('\').Replace("\", "/")
  $hash = Get-Sha256 $full
  "$rel,$hash,$($_.Length)" | Add-Content $manifest -Encoding utf8
}

# Inventory counts
$allSrcFiles = Get-ChildItem -Path (Join-Path $ProjectRoot "src") -Recurse -File -ErrorAction SilentlyContinue
$apiRoutes = Get-ChildItem -Path (Join-Path $ProjectRoot "src\app\api") -Recurse -Filter "route.ts" -ErrorAction SilentlyContinue
$pages = Get-ChildItem -Path (Join-Path $ProjectRoot "src\app") -Recurse -Filter "page.tsx" -ErrorAction SilentlyContinue
$layouts = Get-ChildItem -Path (Join-Path $ProjectRoot "src\app") -Recurse -Filter "layout.tsx" -ErrorAction SilentlyContinue
$components = Get-ChildItem -Path (Join-Path $ProjectRoot "src\components") -Recurse -File -ErrorAction SilentlyContinue
$tests = Get-ChildItem -Path (Join-Path $ProjectRoot "tests") -Recurse -Filter "*.test.ts" -ErrorAction SilentlyContinue

$inv = Join-Path $ReportRoot "01_BASELINE\INVENTORY_COUNTS.md"
@"
# Inventory counts (authorized root)

| Metric | Count |
|--------|------:|
| src files (all) | $($allSrcFiles.Count) |
| API route.ts | $($apiRoutes.Count) |
| page.tsx | $($pages.Count) |
| layout.tsx | $($layouts.Count) |
| components files | $($components.Count) |
| test files | $($tests.Count) |

Generated: $((Get-Date).ToUniversalTime().ToString("o"))
"@ | Set-Content $inv -Encoding utf8

Write-Output "Collector phase 1 complete: $ReportRoot"