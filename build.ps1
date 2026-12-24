<#
.SYNOPSIS
  Build Meow Studio Q101 Driver (single-file offline HTML + Win32 native HID tray EXE).
.PARAMETER VectorOnly
  Force built-in vector keyboard layers even if local studio photos exist in assets/.
.PARAMETER Package
  Create a portable release ZIP and SHA256SUMS.txt under dist/.
#>
param(
    [switch]$VectorOnly,
    [switch]$Package
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "[1/3] Building single-file offline WebDriver HTML..." -ForegroundColor Cyan
$nodeArgs = @("build.mjs")
if ($VectorOnly) { $nodeArgs += "--vector-only" }
& node @nodeArgs
if ($LASTEXITCODE -ne 0) { throw "node build.mjs failed with exit code $LASTEXITCODE" }

# Verify 0 unreplaced placeholders and valid JS syntax across all <script> blocks
& node -e "const fs=require('fs'); const html=fs.readFileSync('STARBUFF_Q101_WebDriver.html','utf8'); const leftover=html.match(/__(?:BASE64|INLINE)_[A-Z0-9_]+__/g); if(leftover){ console.error('UNREPLACED:', leftover); process.exit(1); } const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]); scripts.forEach((code,i)=>{ new Function(code); }); console.log('HTML check OK:', scripts.length, 'scripts verified');"
if ($LASTEXITCODE -ne 0) { throw "HTML validation failed" }

Write-Host "[2/3] Compiling native Win32 HID tray daemon (STARBUFF_Q101_Driver.exe)..." -ForegroundColor Cyan
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    $csc = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe"
}
if (-not (Test-Path $csc)) {
    throw ".NET Framework 4.x csc.exe not found under $env:WINDIR\Microsoft.NET"
}

$running = Get-Process -Name "STARBUFF_Q101_Driver" -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -eq (Join-Path $Root "STARBUFF_Q101_Driver.exe") }
if ($running) { throw "Exit the driver in this directory before building. Other installations are unaffected." }

$verObj = Get-Content (Join-Path $Root "version.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$ver = [string]$verObj.version
if ($ver -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$' -or ([Version]$ver).ToString(3) -cne $ver) {
    throw "Use a stable major.minor.patch version for desktop releases"
}
if ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -cne "v$ver") {
    throw "Git tag does not match version.json"
}
$distDir = Join-Path $Root "dist"
$privateDir = Join-Path $distDir 'compile'
New-Item -ItemType Directory -Path $privateDir -Force | Out-Null
$versionCs = Join-Path $privateDir 'BuildVersion.cs'
Set-Content -LiteralPath $versionCs -Encoding ASCII -Value ('[assembly: System.Reflection.AssemblyVersion("' + $ver + '.0")]')
$core = Join-Path $Root 'app\UpdateCore.cs'

$icoPath = Join-Path $Root "app\meow_desktop.ico"
$outExe  = Join-Path $Root "STARBUFF_Q101_Driver.exe"
$srcCs   = Join-Path $Root "app\Program.cs"

# Share exactly the data from the standalone 0.4.5 generator. No base BIN or HTML in the EXE.
$generator = Join-Path $Root 'firmware-patches\0.4.5\Meow-Q101-RGB-v0.4.5.html'
$patch = [regex]::Match((Get-Content -LiteralPath $generator -Raw -Encoding UTF8), '(?m)^const delta = (\[[^\r\n]+\]);\r?$')
if (-not $patch.Success) { throw 'Firmware delta missing' }
$delta = Join-Path $privateDir 'meow-rgb-045.delta'
[IO.File]::WriteAllText($delta, $patch.Groups[1].Value, [Text.Encoding]::ASCII)

# Embed only the small x86 GUI host. No vendor EXE, firmware or paths from the build machine.
$window = Join-Path $privateDir 'Meow-Q101-Firmware.exe'
$vendorFiles = Join-Path $Root 'app\VendorFiles.cs'
& $csc /nologo /platform:x86 /target:winexe /optimize+ `
    ("/out:" + $window) /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    (Join-Path $Root 'app\FirmwareWindow.cs') $vendorFiles
if ($LASTEXITCODE -ne 0) { throw "Firmware window build failed" }

& $csc /nologo /unsafe /target:winexe /optimize+ `
    ("/win32icon:" + $icoPath) `
    ("/out:" + $outExe) `
    /r:System.Windows.Forms.dll `
    /r:System.Drawing.dll `
    /r:System.Web.Extensions.dll `
    /r:System.IO.Compression.dll ("/resource:" + $window + ",meow-firmware-window") `
    $vendorFiles (Join-Path $Root 'app\FirmwareBridge.cs') `
    ("/resource:" + $delta + ",meow-rgb-045.delta") `
    $srcCs (Join-Path $Root "app\MainAudio.cs") (Join-Path $Root "app\Firmware045.cs") (Join-Path $Root "app\FirmwareProbe.cs") $core $versionCs
if ($LASTEXITCODE -ne 0) { throw "csc.exe failed with exit code $LASTEXITCODE" }

Write-Host "Built $outExe ($([Math]::Round((Get-Item $outExe).Length / 1024, 1)) KB)" -ForegroundColor Green

if ($Package) {
    Write-Host "[3/3] Packaging portable release ZIP into dist/..." -ForegroundColor Cyan
    $stageDir = Join-Path $distDir ("meow-q101-driver-v" + $ver)
    # Never recycle a potentially modified staging directory into a release ZIP.
    if (Test-Path -LiteralPath $stageDir) { $stageDir = Join-Path $privateDir ([Guid]::NewGuid().ToString("N")) }
    New-Item -ItemType Directory -Force -Path (Join-Path $stageDir "app"), (Join-Path $stageDir "assets") | Out-Null

    Copy-Item (Join-Path $Root "STARBUFF_Q101_Driver.exe")     $stageDir
    Copy-Item (Join-Path $Root "STARBUFF_Q101_WebDriver.html") $stageDir
    Copy-Item (Join-Path $Root "version.json")                 $stageDir
    Copy-Item (Join-Path $Root "update-config.json")           $stageDir
    Copy-Item (Join-Path $Root "LICENSE")                      $stageDir
    Copy-Item (Join-Path $Root "THIRD_PARTY_NOTICES.md")       $stageDir
    Copy-Item (Join-Path $Root "app\meow_desktop.ico")         (Join-Path $stageDir "app")
    Copy-Item (Join-Path $Root "assets\meow_icon_white.png")   (Join-Path $stageDir "assets")

    $zipPath = Join-Path $distDir ("meow-q101-driver-v" + $ver + "-win-x64.zip")
    if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
    Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipPath -CompressionLevel Optimal

    # One self-contained, versioned upgrade for both migration and subsequent installs.
    # Embed only the web UI, local version and desktop executable, never settings or firmware.
    $helper = Join-Path $distDir 'Meow-Q101-Upgrade.exe'
    $hashCs = Join-Path $privateDir 'BuildHashes.cs'
    $resources = @()
    $digests = @()
    foreach ($name in @("STARBUFF_Q101_WebDriver.html","version.json","STARBUFF_Q101_Driver.exe")) {
        $item = Join-Path $stageDir $name
        $resources += ("/resource:" + $item + "," + $name)
        $digests += ('"' + (Get-FileHash -LiteralPath $item -Algorithm SHA256).Hash.ToLowerInvariant() + '"')
    }
    Set-Content -LiteralPath $hashCs -Encoding ASCII -Value ('internal static class BuildHashes { internal static readonly string[] Files = new string[]{' + ($digests -join ',') + '}; }')
    & $csc /nologo /target:winexe /optimize+ ("/win32icon:" + $icoPath) ("/out:" + $helper) `
        /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll @resources $core $versionCs $hashCs (Join-Path $Root "app\Upgrade.cs")
    if ($LASTEXITCODE -ne 0) { throw "Upgrade helper compile failed" }
    $helperSize = (Get-Item -LiteralPath $helper).Length
    if ($helperSize -lt 10000 -or $helperSize -gt 24MB) { throw "Unsupported helper size" }
    $shaLines = @()
    $htmlSha = ""
    foreach ($f in @($zipPath, $helper, (Join-Path $stageDir "STARBUFF_Q101_Driver.exe"), (Join-Path $stageDir "STARBUFF_Q101_WebDriver.html"))) {
        $h = (Get-FileHash -Path $f -Algorithm SHA256).Hash.ToLowerInvariant()
        $shaLines += ($h + "  " + (Split-Path -Leaf $f))
        if ((Split-Path -Leaf $f) -eq "STARBUFF_Q101_WebDriver.html") { $htmlSha = $h }
    }
    $shaPath = Join-Path $distDir "SHA256SUMS.txt"
    # Keep checksums readable by sha256sum and the release JSON by strict UTF-8 parsers.
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::WriteAllText($shaPath, (($shaLines -join "`n") + "`n"), $utf8NoBom)

    # Generate cloud hot-update manifest (dist/version.json) with htmlUrl & verified SHA-256
    $releaseManifest = [ordered]@{
        version   = $ver
        updatedAt = if ($verObj.updatedAt) { $verObj.updatedAt } else { (Get-Date -Format "yyyy-MM-dd") }
        htmlFile  = "STARBUFF_Q101_WebDriver.html"
        htmlUrl   = ("https://github.com/zengxun33/meow-q101-driver/releases/download/v" + $ver + "/STARBUFF_Q101_WebDriver.html")
        sha256    = $htmlSha
        desktopVersion = $ver
        upgradeUrl = ("https://github.com/zengxun33/meow-q101-driver/releases/download/v" + $ver + "/Meow-Q101-Upgrade.exe")
        upgradeSha256 = (Get-FileHash -LiteralPath $helper -Algorithm SHA256).Hash.ToLowerInvariant()
        upgradeSize = $helperSize
        zipSha256 = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
        notes     = if ($verObj.notes) { $verObj.notes } else { "" }
    }
    $manifestPath = Join-Path $distDir "version.json"
    [System.IO.File]::WriteAllText($manifestPath, ($releaseManifest | ConvertTo-Json -Depth 4), $utf8NoBom)
    Write-Host "Release package ready: $zipPath (hot-update manifest: $manifestPath)" -ForegroundColor Green
} else {
    Write-Host "[3/3] Done! Double-click STARBUFF_Q101_Driver.exe on your desktop to launch." -ForegroundColor Green
}
