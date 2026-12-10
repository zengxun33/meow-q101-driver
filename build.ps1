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

$running = Get-Process -Name "STARBUFF_Q101_Driver" -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "Stopping running STARBUFF_Q101_Driver.exe before recompiling..." -ForegroundColor Yellow
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
}

$icoPath = Join-Path $Root "app\meow_desktop.ico"
$outExe  = Join-Path $Root "STARBUFF_Q101_Driver.exe"
$srcCs   = Join-Path $Root "app\Program.cs"

& $csc /nologo /unsafe /target:winexe /optimize+ `
    ("/win32icon:" + $icoPath) `
    ("/out:" + $outExe) `
    /r:System.Windows.Forms.dll `
    /r:System.Drawing.dll `
    $srcCs
if ($LASTEXITCODE -ne 0) { throw "csc.exe failed with exit code $LASTEXITCODE" }

Write-Host "Built $outExe ($([Math]::Round((Get-Item $outExe).Length / 1024, 1)) KB)" -ForegroundColor Green

if ($Package) {
    Write-Host "[3/3] Packaging portable release ZIP into dist/..." -ForegroundColor Cyan
    $verObj = Get-Content (Join-Path $Root "version.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $ver = if ($verObj.version) { $verObj.version } else { "dev" }
    $distDir = Join-Path $Root "dist"
    $stageDir = Join-Path $distDir ("meow-q101-driver-v" + $ver)
    if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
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

    $shaLines = @()
    $htmlSha = ""
    foreach ($f in @($zipPath, (Join-Path $stageDir "STARBUFF_Q101_Driver.exe"), (Join-Path $stageDir "STARBUFF_Q101_WebDriver.html"))) {
        $h = (Get-FileHash -Path $f -Algorithm SHA256).Hash.ToLowerInvariant()
        $shaLines += ($h + "  " + (Split-Path -Leaf $f))
        if ((Split-Path -Leaf $f) -eq "STARBUFF_Q101_WebDriver.html") { $htmlSha = $h }
    }
    $shaPath = Join-Path $distDir "SHA256SUMS.txt"
    Set-Content -Path $shaPath -Value $shaLines -Encoding UTF8

    # Generate cloud hot-update manifest (dist/version.json) with htmlUrl & verified SHA-256
    $releaseManifest = [ordered]@{
        version   = $ver
        updatedAt = if ($verObj.updatedAt) { $verObj.updatedAt } else { (Get-Date -Format "yyyy-MM-dd") }
        htmlFile  = "STARBUFF_Q101_WebDriver.html"
        htmlUrl   = ("https://github.com/zengxun33/meow-q101-driver/releases/download/v" + $ver + "/STARBUFF_Q101_WebDriver.html")
        sha256    = $htmlSha
        notes     = if ($verObj.notes) { $verObj.notes } else { "" }
    }
    $manifestPath = Join-Path $distDir "version.json"
    Set-Content -Path $manifestPath -Value ($releaseManifest | ConvertTo-Json -Depth 4) -Encoding UTF8
    Write-Host "Release package ready: $zipPath (hot-update manifest: $manifestPath)" -ForegroundColor Green
} else {
    Write-Host "[3/3] Done! Double-click STARBUFF_Q101_Driver.exe on your desktop to launch." -ForegroundColor Green
}
