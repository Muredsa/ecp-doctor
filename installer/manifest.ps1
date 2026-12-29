param([string]$Id, [string]$PublicKey)
$ErrorActionPreference = 'Stop'

# Chromium maps each nibble of the first 128 bits of SHA-256 to a..p.
$sha = [Security.Cryptography.SHA256]::Create()
try { $digest = $sha.ComputeHash([Convert]::FromBase64String($PublicKey)) }
finally { $sha.Dispose() }
$expected = -join $(foreach ($byte in $digest[0..15]) {
    [char](97 + ($byte -shr 4))
    [char](97 + ($byte -band 15))
})
if ($Id -cne $expected) { throw 'Invalid extension ID for public/manifest.json key' }

[ordered]@{
    name = 'ru.ecp_doctor.host'
    description = 'ECP Doctor'
    type = 'stdio'
    path = 'ecp-doctor.exe'
    allowed_origins = @("chrome-extension://$Id/")
} | ConvertTo-Json
