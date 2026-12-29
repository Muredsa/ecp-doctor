$ErrorActionPreference = 'Stop'
$generator = Join-Path $PSScriptRoot 'manifest.ps1'
if (!(Test-Path -LiteralPath $generator)) { throw 'Host manifest generator missing' }

$id = (Get-Content -Raw "$PSScriptRoot/../extension-id.txt").Trim()
$storeId = 'ekidijlodbhbgbihaahkgnchnmodhifa'
$extension = Get-Content -Encoding UTF8 -Raw "$PSScriptRoot/../public/manifest.json" | ConvertFrom-Json
$manifest = (& $generator $id $extension.key) | ConvertFrom-Json
if ($manifest.name -cne 'ru.ecp_doctor.host' -or $manifest.type -cne 'stdio' -or
    $manifest.path -cne 'ecp-doctor.exe' -or !$manifest.description -or
    $manifest.allowed_origins -isnot [array] -or $manifest.allowed_origins.Count -ne 2 -or
    $manifest.allowed_origins[0] -cne "chrome-extension://$id/" -or
    $manifest.allowed_origins[1] -cne "chrome-extension://$storeId/") {
    throw 'Expected exactly the local and Chrome Web Store extension origins'
}

foreach ($bad in @('*', $id.ToUpperInvariant(), $id.Substring(1), "$id/", ('a' * 32), "$id`n$id", ($id + [char]0x200b))) {
    $rejected = $false
    try { & $generator $bad $extension.key | Out-Null }
    catch { if ($_.Exception.Message -notlike 'Invalid extension ID*') { throw }; $rejected = $true }
    if (!$rejected) { throw "Invalid ID accepted: $bad" }
}
foreach ($bad in @('*', $id, $storeId.ToUpperInvariant(), "$storeId/", ('a' * 32), "$storeId`n$storeId")) {
    $rejected = $false
    try { & $generator $id $extension.key $bad | Out-Null }
    catch { if ($_.Exception.Message -notlike 'Invalid store extension ID*') { throw }; $rejected = $true }
    if (!$rejected) { throw "Invalid store ID accepted: $bad" }
}
Write-Output 'Native Messaging manifest and rejected origins OK'
