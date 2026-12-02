# Builds the Breather Android APK and copies it to the repo root as Breather.apk.
#
#   powershell -ExecutionPolicy Bypass -File app\scripts\build-android.ps1
#
# Why not just `npx tauri android build`? It finishes compiling Rust, then
# symlinks the .so into jniLibs, and Windows refuses symlinks unless Developer
# Mode is on. So: let the CLI compile each target (expected to fail at the
# symlink step), copy the libraries into place, and package with Gradle.
#
# Output: a universal APK (arm64 phones + x86_64 emulator), release-optimised,
# signed with the standard Android debug key so it installs by sideloading.
param([string[]]$Targets = @("aarch64", "x86_64"))
$ErrorActionPreference = "Stop"
$app = Resolve-Path (Join-Path $PSScriptRoot "..")
$tauri = Join-Path $app "src-tauri"
$android = Join-Path $tauri "gen\android"
if (-not $env:NDK_HOME) {
  $ndk = Get-ChildItem "$env:LOCALAPPDATA\Android\Sdk\ndk" -Directory | Sort-Object Name | Select-Object -Last 1
  $env:NDK_HOME = $ndk.FullName
}

$abi = @{ aarch64 = "arm64-v8a"; x86_64 = "x86_64"; armv7 = "armeabi-v7a"; i686 = "x86" }
$triple = @{ aarch64 = "aarch64-linux-android"; x86_64 = "x86_64-linux-android"; armv7 = "armv7-linux-androideabi"; i686 = "i686-linux-android" }

Push-Location $app
try {
  foreach ($t in $Targets) {
    Write-Host "== Compiling Rust for $t"
    $so = Join-Path $tauri "target\$($triple[$t])\release\libapp_lib.so"
    $before = if (Test-Path $so) { (Get-Item $so).LastWriteTime } else { [datetime]::MinValue }
    # Expected to exit non-zero at the symlink step on Windows without Developer Mode.
    cmd /c "npx tauri android build --apk --target $t 2>&1" | Select-String "Finished|error\[|Error" | ForEach-Object { $_.Line }
    if (-not (Test-Path $so) -or (Get-Item $so).LastWriteTime -le $before) { throw "Rust build for $t produced no new library" }
    $dest = Join-Path $android "app\src\main\jniLibs\$($abi[$t])"
    New-Item -ItemType Directory -Force $dest | Out-Null
    Remove-Item (Join-Path $dest "libapp_lib.so") -Force -ErrorAction SilentlyContinue
    Copy-Item $so $dest
  }

  Write-Host "== Packaging with Gradle"
  # Gradle's daemon fails with "Unable to establish loopback connection" when
  # TEMP is the 8.3 short path (C:\Users\ZAIDHO~1\...): Java's Windows selector
  # makes a Unix-domain socket there. A plain short folder fixes it.
  $tmp = Join-Path (Split-Path $app -Qualifier) "\tmp-gradle"
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $savedTemp = $env:TEMP; $savedTmp = $env:TMP
  $env:TEMP = $tmp; $env:TMP = $tmp
  $env:GRADLE_OPTS = "-Djava.io.tmpdir=$tmp -Djdk.net.unixdomain.tmpdir=$tmp"
  try {
    $p = Start-Process -FilePath (Join-Path $android "gradlew.bat") `
      -ArgumentList "assembleUniversalRelease", "-x", "rustBuildUniversalRelease", "--console=plain" `
      -WorkingDirectory $android -NoNewWindow -PassThru `
      -RedirectStandardOutput "$tmp\gradle.log" -RedirectStandardError "$tmp\gradle.err"
    # WaitForExit, not -Wait: -Wait also waits for the Gradle daemon, which
    # stays alive after the build and would hang this script.
    $null = $p.Handle   # cache the handle so ExitCode is readable afterwards
    $p.WaitForExit()
    Get-Content "$tmp\gradle.log", "$tmp\gradle.err" | Select-String "BUILD|What went wrong" | ForEach-Object { $_.Line }
    if ($p.ExitCode -ne 0) { throw "Gradle build failed (log: $tmp\gradle.log)" }
  } finally {
    $env:TEMP = $savedTemp; $env:TMP = $savedTmp; Remove-Item env:GRADLE_OPTS -ErrorAction SilentlyContinue
  }

  $apk = Get-ChildItem (Join-Path $android "app\build\outputs\apk\universal\release") -Filter *.apk | Select-Object -First 1
  $out = Join-Path (Split-Path $app) "Breather.apk"
  Copy-Item $apk.FullName $out -Force
  Write-Host "== Done: $out ($([math]::Round((Get-Item $out).Length / 1MB, 1)) MB)"
} finally {
  Pop-Location
}
