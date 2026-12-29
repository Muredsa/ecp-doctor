param([string]$Id, [string]$PublicKey, [string]$StoreId)
$ErrorActionPreference = 'Stop'

# Chromium maps each nibble of the first 128 bits of SHA-256 to a..p.
$sha = [Security.Cryptography.SHA256]::Create()
try { $digest = $sha.ComputeHash([Convert]::FromBase64String($PublicKey)) }
finally { $sha.Dispose() }
$expected = -join $(foreach ($byte in $digest[0..15]) {
    [char](97 + ($byte -shr 4))
    [char](97 + ($byte -band 15))
})
if (!$expected.Equals($Id)) { throw 'Invalid extension ID for public/manifest.json key' }
$expectedStoreId = (Get-Content -Raw "$PSScriptRoot/../store-extension-id.txt").Trim()
if (!$PSBoundParameters.ContainsKey('StoreId')) { $StoreId = $expectedStoreId }
if ($StoreId -cnotmatch '\A[a-p]{32}\z' -or $StoreId -ceq $Id -or !$expectedStoreId.Equals($StoreId)) {
    throw 'Invalid store extension ID'
}

[ordered]@{
    name = 'ru.ecp_doctor.host'
    description = 'ECP Doctor'
    type = 'stdio'
    path = 'ecp-doctor.exe'
    allowed_origins = @("chrome-extension://$Id/", "chrome-extension://$StoreId/")
} | ConvertTo-Json
