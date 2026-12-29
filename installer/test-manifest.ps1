$ErrorActionPreference = 'Stop'
$generator = Join-Path $PSScriptRoot 'manifest.ps1'
if (!(Test-Path -LiteralPath $generator)) { throw 'Host manifest generator missing' }

$id = (Get-Content -Raw "$PSScriptRoot/../extension-id.txt").Trim()
$extension = Get-Content -Encoding UTF8 -Raw "$PSScriptRoot/../public/manifest.json" | ConvertFrom-Json
$manifest = (& $generator $id $extension.key) | ConvertFrom-Json
if ($manifest.name -cne 'ru.ecp_doctor.host' -or $manifest.type -cne 'stdio' -or
    $manifest.path -cne 'ecp-doctor.exe' -or !$manifest.description -or
    $manifest.allowed_origins -isnot [array] -or $manifest.allowed_origins.Count -ne 1 -or
    $manifest.allowed_origins[0] -cne "chrome-extension://$id/") {
    throw 'Host manifest does not bind the packaged executable to exactly one extension'
}

foreach ($bad in @('*', $id.ToUpperInvariant(), $id.Substring(1), "$id/", ('a' * 32), "$id`n$id")) {
    $rejected = $false
    try { & $generator $bad $extension.key | Out-Null }
    catch { if ($_.Exception.Message -notlike 'Invalid extension ID*') { throw }; $rejected = $true }
    if (!$rejected) { throw "Invalid ID accepted: $bad" }
}
Write-Output 'Native Messaging manifest and rejected origins OK'
