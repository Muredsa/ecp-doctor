# Windows PowerShell 5.1 or PowerShell 7. Does not install the generated MSI.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'native/target/release/ecp-doctor.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Build the Rust release host first' }
$extension = Get-Content -Encoding UTF8 -Raw "$root/public/manifest.json" | ConvertFrom-Json
$id = (Get-Content -Raw "$root/extension-id.txt").Trim()
$storeId = (Get-Content -Raw "$root/store-extension-id.txt").Trim()
$version = $extension.version
if ($version -notmatch '^\d+\.\d+\.\d+$' -or
    (Get-Content -Raw "$root/native/Cargo.toml") -notmatch "(?m)^version\s*=\s*`"$([regex]::Escape($version))`"\s*$") {
    throw 'Extension and native host must use the same three-part version'
}
& "$PSScriptRoot/test-manifest.ps1"
$manifest = & "$PSScriptRoot/manifest.ps1" $id $extension.key $storeId

$cache = (New-Item -ItemType Directory -Force -Path "$PSScriptRoot/.tools").FullName
$archive = Join-Path $cache 'wix314-binaries.zip'
$sha256 = '6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31'
if (!(Test-Path -LiteralPath $archive)) {
    $url = 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) {
    throw "WiX SHA-256 mismatch. Check $archive before retrying."
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$work = Join-Path $cache ([guid]::NewGuid().ToString('N'))
try {
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $work)
    $jsonPath = Join-Path $work 'ru.ecp_doctor.host.json'
    [IO.File]::WriteAllText($jsonPath, $manifest)

    # Escape non-ASCII text for the Russian Windows Installer terms dialog.
    $terms = Get-Content -Raw -Encoding UTF8 "$PSScriptRoot/usage.txt"
    $rtf = [regex]::Replace($terms, '[^\x00-\x7f]|[\\{}]', { param($m) "\u$([int][char]$m.Value)?" })
    $rtf = $rtf -replace '\r?\n', '\par '
    [IO.File]::WriteAllText("$work/terms.rtf", "{\rtf1\ansi\deff0{\fonttbl{\f0 Segoe UI;}}\f0\fs19 $rtf}")

    & "$work/candle.exe" -nologo -wx -arch x64 "-dVersion=$version" "-dExecutable=$exe" `
        "-dManifest=$jsonPath" "-dTerms=$work/terms.rtf" "$PSScriptRoot/setup.wxs" -out "$work/setup.wixobj"
    if ($LASTEXITCODE) { throw 'WiX compilation failed' }
    $msi = Join-Path $work 'EcpDoctorSetup.msi'
    # ICE91: per-user only, enforced by launch condition. ICE61: intentionally replace
    # same-version builds (only 3-part versions are accepted, so no fourth-part downgrade).
    & "$work/light.exe" -nologo -wx -sice:ICE91 -sice:ICE61 -ext "$work/WixUIExtension.dll" `
        -cultures:ru-ru "$work/setup.wixobj" -out $msi
    if ($LASTEXITCODE) { throw 'WiX linking failed' }
    & "$PSScriptRoot/test-package.ps1" -Msi $msi -Wix $work
    $release = (New-Item -ItemType Directory -Force -Path "$root/release").FullName
    Copy-Item -LiteralPath $msi -Destination $release -Force
    Get-FileHash -LiteralPath "$release/EcpDoctorSetup.msi" -Algorithm SHA256
} finally {
    if ((Test-Path -LiteralPath $work) -and (Split-Path -Parent (Resolve-Path -LiteralPath $work).Path) -eq $cache) {
        Remove-Item -LiteralPath $work -Recurse -Force
    }
}
