$ReportDir = "C:\Users\User\Desktop\New System\Siteledger_latest\Report\Report 1.0.0"
$baseLen = (Resolve-Path -LiteralPath $ReportDir).Path.TrimEnd('\').Length
Get-ChildItem -LiteralPath $ReportDir -Recurse -File | ForEach-Object {
  try {
    $f = $_.FullName
    $s = $f.Substring($baseLen)
    $h = Get-FileHash -Algorithm SHA256 -Path $f
    if (-not $h -or -not $h.Hash) { throw "no hash" }
  } catch {
    Write-Output "FAIL: $f :: $($_.Exception.Message)"
  }
}