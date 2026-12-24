$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$test = Join-Path $root 'dist\compile\UpdateTests.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe ("/out:" + $test) `
    /r:System.Web.Extensions.dll (Join-Path $PSScriptRoot 'UpdateTests.cs') (Join-Path $root 'app\UpdateCore.cs')
if ($LASTEXITCODE) { throw "Cannot compile updater tests" }
& $test $root
if ($LASTEXITCODE) { throw "Update tests failed" }

$firmwareTest = Join-Path $root 'dist\compile\FirmwareTests.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe ("/out:" + $firmwareTest) (Join-Path $PSScriptRoot 'FirmwareTests.cs')
if ($LASTEXITCODE) { throw "Cannot compile firmware preparation tests" }
& $firmwareTest $root
if ($LASTEXITCODE) { throw "Firmware tests failed" }

# Compare the actual ZIP, manifest and helper destined for release.
$dist = Join-Path $root 'dist'
foreach ($name in @('SHA256SUMS.txt','version.json')) {
    $bytes = [IO.File]::ReadAllBytes((Join-Path $dist $name))
    if ($bytes.Length -lt 3 -or ($bytes[0] -eq 239 -and $bytes[1] -eq 187 -and $bytes[2] -eq 191)) {
        throw "Missing contents or unexpected UTF-8 BOM in $name"
    }
}
$m = Get-Content -LiteralPath (Join-Path $dist 'version.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$zip = Join-Path $dist ("meow-q101-driver-v" + $m.version + "-win-x64.zip")
if ((Get-FileHash -LiteralPath $zip).Hash -ne $m.zipSha256) { throw "ZIP hash mismatch" }
$checksums = Get-Content -LiteralPath (Join-Path $dist 'SHA256SUMS.txt') -Encoding UTF8
foreach ($file in @($zip,(Join-Path $dist 'Meow-Q101-Upgrade.exe'),(Join-Path $root 'STARBUFF_Q101_WebDriver.html'),(Join-Path $root 'STARBUFF_Q101_Driver.exe'))) {
    $entry = (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() + "  " + (Split-Path -Leaf $file)
    if ($checksums -cnotcontains $entry) { throw "Missing checksum for $file" }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    $required = @('STARBUFF_Q101_WebDriver.html','STARBUFF_Q101_Driver.exe','version.json','update-config.json','app/meow_desktop.ico','assets/meow_icon_white.png','LICENSE','THIRD_PARTY_NOTICES.md')
    $files = @($archive.Entries | Where-Object { $_.Name -ne '' })
    if ($files.Count -ne $required.Count) { throw "Unexpected ZIP contents" }
    foreach ($name in $required) {
        $found = @($files | Where-Object { $_.FullName.Replace('\','/') -ceq $name })
        if ($found.Count -ne 1) { throw "Unexpected ZIP entry $name" }
        $stream = $found[0].Open()
        try {
            if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $name)).Hash) {
                throw "ZIP file mismatch for $name"
            }
        } finally { $stream.Dispose() }
    }
} finally { $archive.Dispose() }
Write-Host 'PASS portable ZIP contents, version and SHA256SUMS'

foreach ($scriptName in @('macros.cjs','preview.cjs')) {
    & node (Join-Path $PSScriptRoot $scriptName)
    if ($LASTEXITCODE) { throw "$scriptName failed" }
}
