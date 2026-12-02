# Builds and publishes a Breather release on GitHub, for Windows and Android.
#
#   powershell -ExecutionPolicy Bypass -File app\scripts\release.ps1 -Version 0.1.1 -Notes "What changed"
#
# Installed copies find it through latest.json on the newest release:
#   - Windows: Tauri's updater downloads the installer and checks its
#     signature against the public key in tauri.conf.json.
#   - Android: the app downloads the APK in `android.url` and opens Android's
#     installer, which only accepts it if it's signed with the same key.
#
# Two keys must never be lost, or installed copies can't update any more:
#   %USERPROFILE%\.tauri\cadence.key        signs Windows updates (+ .password)
#   %USERPROFILE%\.android\debug.keystore   signs the APK
#
# -Build only builds into release-out\ (no commit, tag, or upload).
# -UseBuilt publishes what -Build left in release-out\ without rebuilding.
param(
  [Parameter(Mandatory)][string]$Version,
  [string]$Notes = "",
  [switch]$Build,
  [switch]$UseBuilt,
  [switch]$SkipAndroid
)
$ErrorActionPreference = "Stop"
$Repo = "zahidhossin39/cadence"
$app = Resolve-Path (Join-Path $PSScriptRoot "..")
$root = Split-Path $app
$tauri = Join-Path $app "src-tauri"
$out = Join-Path $root "release-out"
$tag = "v$Version"

$key = Join-Path $env:USERPROFILE ".tauri\cadence.key"
$keystore = Join-Path $env:USERPROFILE ".android\debug.keystore"
if (-not (Test-Path $key) -or -not (Test-Path "$key.password")) { throw "Missing update signing key or its password file: $key" }
if (-not $SkipAndroid -and -not (Test-Path $keystore)) { throw "Missing APK signing keystore: $keystore" }

if (-not $Build) {
  if (-not $UseBuilt -and (git -C $root status --porcelain)) { throw "Commit or stash your changes first." }
  if (git -C $root tag -l $tag) { throw "Tag $tag already exists." }
}

if (-not $UseBuilt) {
# 1. Version, in the three places that carry it.
function Set-Version([string]$file, [string]$pattern, [string]$replacement) {
  $text = [IO.File]::ReadAllText($file)
  $new = [regex]::Replace($text, $pattern, $replacement, 1)
  [IO.File]::WriteAllText($file, $new)
}
Set-Version (Join-Path $app "package.json") '"version":\s*"[^"]+"' "`"version`": `"$Version`""
Set-Version (Join-Path $tauri "tauri.conf.json") '"version":\s*"[^"]+"' "`"version`": `"$Version`""
Set-Version (Join-Path $tauri "Cargo.toml") '(?m)^version\s*=\s*"[^"]+"' "version = `"$Version`""

Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $out | Out-Null

# 2. Windows installer + its updater signature.
Write-Host "== Building Windows installer"
$env:TAURI_SIGNING_PRIVATE_KEY = [IO.File]::ReadAllText($key)
# An empty password makes Tauri stop and wait for one to be typed, so the
# key has a real password, kept next to it.
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [IO.File]::ReadAllText("$key.password").Trim()
Push-Location $app
try {
  cmd /c "npx tauri build 2>&1 < nul" | Select-String "Finished|Error|error\[|warning: unused" | ForEach-Object { $_.Line }
  if ($LASTEXITCODE -ne 0) { throw "Windows build failed" }
} finally {
  Pop-Location
  Remove-Item env:TAURI_SIGNING_PRIVATE_KEY, env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
}
$nsis = Join-Path $tauri "target\release\bundle\nsis"
$exe = Get-ChildItem $nsis -Filter "*_${Version}_x64-setup.exe" | Select-Object -First 1
if (-not $exe -or -not (Test-Path "$($exe.FullName).sig")) {
  # Without the .sig every installed copy would refuse this update forever.
  throw "No signed installer for $Version in $nsis"
}
$exeName = "Breather_${Version}_Windows_x64-setup.exe"
Copy-Item $exe.FullName (Join-Path $out $exeName)
Copy-Item "$($exe.FullName).sig" (Join-Path $out "$exeName.sig")

# 3. Android APK.
$apkName = "Breather_${Version}_Android.apk"
if (-not $SkipAndroid) {
  Write-Host "== Building Android APK"
  & (Join-Path $PSScriptRoot "build-android.ps1")
  Copy-Item (Join-Path $root "Breather.apk") (Join-Path $out $apkName)
}

# 4. latest.json: what installed copies read to find this release.
$base = "https://github.com/$Repo/releases/download/$tag"
$manifest = [ordered]@{
  version   = $Version
  notes     = $(if ($Notes) { $Notes } else { "See the release page for details." })
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      url       = "$base/$exeName"
      signature = [IO.File]::ReadAllText((Join-Path $out "$exeName.sig")).Trim()
    }
  }
}
if (-not $SkipAndroid) { $manifest.android = [ordered]@{ url = "$base/$apkName" } }
[IO.File]::WriteAllText((Join-Path $out "latest.json"), ($manifest | ConvertTo-Json -Depth 5))
Write-Host "== Built into $out"
Get-ChildItem $out | ForEach-Object { "   {0}  ({1:N1} MB)" -f $_.Name, ($_.Length / 1MB) }
if ($Build) { return }
} else {
  foreach ($n in "Breather_${Version}_Windows_x64-setup.exe", "latest.json") {
    if (-not (Test-Path (Join-Path $out $n))) { throw "$n not in ${out}: run with -Build first" }
  }
  $exeName = "Breather_${Version}_Windows_x64-setup.exe"; $apkName = "Breather_${Version}_Android.apk"
}

# 5. Commit, tag, push, publish.
Write-Host "== Publishing $tag"
git -C $root add -A app/package.json app/src-tauri/tauri.conf.json app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock app/src-tauri/gen/android
git -C $root commit -q -m "Release $tag"
git -C $root tag $tag
git -C $root push origin HEAD
git -C $root push origin $tag
$body = @"
$Notes

**Windows**: download ``$exeName`` and run it. Windows may say it "protected your PC" because the installer isn't code-signed: choose **More info** then **Run anyway**.

**Android**: download ``$apkName`` on your phone, open it, and allow installs from your browser or files app when asked.

Already installed (as Breather or Cadence)? It finds this update by itself and offers it in the app (Settings > Updates > Check now).
"@
$assets = Get-ChildItem $out | ForEach-Object { $_.FullName }
# Notes go through a file: PowerShell 5.1 splits a multi-line argument into
# separate words, which gh then reads as file names.
$notesFile = Join-Path $out "notes.md"
[IO.File]::WriteAllText($notesFile, $body)
gh release create $tag @assets --repo $Repo --title "Breather $tag" --notes-file $notesFile --latest
if ($LASTEXITCODE -ne 0) { throw "gh release create failed. The tag is already pushed: rerun just the gh release create line above." }
Write-Host "== Released: https://github.com/$Repo/releases/tag/$tag"
