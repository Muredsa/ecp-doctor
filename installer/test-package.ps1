param([string]$Msi, [string]$Wix)
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $Msi -PathType Leaf)) { throw 'Missing MSI' }

# Decompile the actual MSI and unpack its cabinet. No installation or registry access.
$out = Join-Path $Wix 'verify'
& "$Wix/dark.exe" -nologo -sui -x $out $Msi -o "$Wix/package.wxs"
if ($LASTEXITCODE) { throw 'WiX decompilation failed' }
$product = ([xml](Get-Content -Raw -Encoding UTF8 "$Wix/package.wxs")).Wix.Product
if ($product.Package.InstallPrivileges -ne 'limited' -or $product.Package.Platform -ne 'x64' -or
    $product.Language -ne '1049' -or
    ($product.Property | Where-Object Id -eq 'ALLUSERS')) {
    throw 'Expected a Russian per-user MSI without elevation'
}
$dir = $product.Directory.Directory | Where-Object Id -eq 'LocalAppDataFolder'
if ($dir.Directory.Name -ne 'EcpDoctor' -or $dir.Directory.Component.RemoveFolder.On -ne 'uninstall') {
    throw 'Missing LocalAppData installation or cleanup'
}
$components = $dir.Directory.Component
if ($components | Where-Object { $_.Permanent -eq 'yes' }) { throw 'Permanent component found' }
$keys = @($product.GetElementsByTagName('RegistryValue'))
if ($keys.Count -ne 3) { throw 'Unexpected registry value count' }
foreach ($browser in 'Google\Chrome','Chromium','Microsoft\Edge') {
    $key = "Software\$browser\NativeMessagingHosts\ru.ecp_doctor.host"
    $entry = $keys | Where-Object { $_.Key -eq $key }
    if (!$entry -or $entry.Root -ne 'HKCU' -or $entry.HasAttribute('Name') -or $entry.Value -cne '[#HostManifest]') {
        throw "Wrong per-user default value: $key"
    }
}
$files = @($product.GetElementsByTagName('File'))
if ($files.Count -ne 2 -or ($files | Where-Object Id -eq 'HostManifest').Name -ne 'ru.ecp_doctor.host.json' -or
    ($files | Where-Object Id -eq 'HostExe').Name -ne 'ecp-doctor.exe') {
    throw 'Unexpected package payload'
}
$binary = Join-Path $PSScriptRoot '../native/target/release/ecp-doctor.exe'
if ((Get-FileHash "$out/File/HostExe").Hash -ne (Get-FileHash $binary).Hash) {
    throw 'Packaged host differs from the Rust release binary'
}
$id = (Get-Content -Raw "$PSScriptRoot/../extension-id.txt").Trim()
$storeId = (Get-Content -Raw "$PSScriptRoot/../store-extension-id.txt").Trim()
$hostJson = Get-Content -Raw -Encoding UTF8 "$out/File/HostManifest" | ConvertFrom-Json
if ($hostJson.allowed_origins -isnot [array] -or $hostJson.allowed_origins.Count -ne 2 -or
    $hostJson.allowed_origins[0] -cne "chrome-extension://$id/" -or
    $hostJson.allowed_origins[1] -cne "chrome-extension://$storeId/" -or
    $hostJson.name -cne 'ru.ecp_doctor.host' -or $hostJson.path -cne 'ecp-doctor.exe' -or $hostJson.type -cne 'stdio') {
    throw 'Wrong Native Messaging manifest in MSI'
}
Write-Output 'MSI scope, registry, payload and cleanup rules OK'
