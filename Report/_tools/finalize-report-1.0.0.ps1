# Finalize Report 1.0.0 — manifest, API inventory, ZIP (writes only under Report/)
$ErrorActionPreference = "Stop"
$ProjectRoot = "C:\Users\User\Desktop\New System\Siteledger_latest"
$ReportDir = Join-Path $ProjectRoot "Report\Report 1.0.0"
$ZipPath = Join-Path $ProjectRoot "Report\Report 1.0.0.zip"

function Get-Sha256($path) {
  $h = Get-FileHash -Algorithm SHA256 -LiteralPath $path
  if ($null -eq $h -or [string]::IsNullOrEmpty($h.Hash)) { return "error" }
  return $h.Hash.ToLower()
}

# API inventory
$apiRoot = Join-Path $ProjectRoot "src\app\api"
$routes = Get-ChildItem -Path $apiRoot -Recurse -Filter "route.ts" | Sort-Object FullName
$apiCsv = Join-Path $ReportDir "16_API\API_INVENTORY.csv"
"id,method_path,file,verification" | Set-Content $apiCsv -Encoding utf8
$i = 1
foreach ($r in $routes) {
  $rel = $r.FullName.Substring($ProjectRoot.Length).TrimStart('\').Replace("\", "/")
  $routePath = $rel -replace "^src/app/api", "/api" -replace "/route\.ts$", ""
  "API-{0:D3},{1},{2},SOURCE_CODE_IMPLEMENTATION" -f $i, $routePath, $rel | Add-Content $apiCsv -Encoding utf8
  $i++
}

# Report file manifest (exclude ZIP at Report root)
$reportManifest = Join-Path $ReportDir "22_VERIFICATION\REPORT_MANIFEST_SHA256.csv"
"relative_path,sha256,size_bytes" | Set-Content $reportManifest -Encoding utf8
$baseLen = (Resolve-Path -LiteralPath $ReportDir).Path.TrimEnd('\').Length
Get-ChildItem -LiteralPath $ReportDir -Recurse -File | ForEach-Object {
  $full = $_.FullName
  if ([string]::IsNullOrEmpty($full)) { return }
  $suffix = $full.Substring($baseLen).TrimStart('\')
  $rel = ("Report/Report 1.0.0/" + $suffix).Replace("\", "/")
  $hash = Get-Sha256 $full
  "$rel,$hash,$($_.Length)" | Add-Content $reportManifest -Encoding utf8
}

# Git after
$gitFile = Join-Path $ReportDir "22_VERIFICATION\GIT_BEFORE_AFTER.txt"
@"

=== GIT AUDIT AFTER (report packaging) ===
Timestamp (UTC): $((Get-Date).ToUniversalTime().ToString("o"))
"@ | Add-Content $gitFile -Encoding utf8
Set-Location $ProjectRoot
git status -sb | Add-Content $gitFile
git diff HEAD --stat | Add-Content $gitFile

# ZIP (contents = Report 1.0.0 folder only)
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
Compress-Archive -Path $ReportDir -DestinationPath $ZipPath -CompressionLevel Optimal
$zipHash = Get-Sha256 $ZipPath
$zipSize = (Get-Item $ZipPath).Length
"zip_path,sha256,size_bytes`n$ZipPath,$zipHash,$zipSize" | Set-Content (Join-Path $ReportDir "22_VERIFICATION\ZIP_FINGERPRINT.csv") -Encoding utf8
Write-Output "ZIP: $ZipPath ($zipSize bytes) sha256=$zipHash"