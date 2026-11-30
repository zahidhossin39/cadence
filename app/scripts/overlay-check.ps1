# Regression check: a break overlay must never stay on screen after its break.
#
# Needs: the dev server running (npm run dev, port 1440) and a debug build
# (cargo build in src-tauri). Each case briefly covers the screen, and the app
# is ALWAYS force-killed at the end, so a failure can't lock the PC.
#
#   powershell -File app\scripts\overlay-check.ps1
#
# Case 1 "click": presses "Take a break now" through the real IPC path with a
#   5s break. The overlay must close when the break ends. (This deadlocked
#   before: the window was built inside a sync command on the main thread.)
# Case 2 "orphan": shows an overlay with no break behind it. The engine's
#   sweep must remove it.
param([int]$BreakSecs = 5)
$ErrorActionPreference = "Stop"
$exe = Join-Path $PSScriptRoot "..\src-tauri\target\debug\app.exe"
$data = Join-Path $env:TEMP "cadence-overlay-check"

Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class CadenceProbe {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  // Returns "overlays=<visible overlay count> hung=<any Cadence window not answering>"
  public static string Probe(uint pid) {
    int overlays = 0; bool hung = false;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid) return true;
      var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      var t = sb.ToString();
      if (!t.StartsWith("Cadence")) return true;
      IntPtr r;
      if (SendMessageTimeout(h, 0, IntPtr.Zero, IntPtr.Zero, 2, 800, out r) == IntPtr.Zero) hung = true;
      if (t == "Cadence break" && IsWindowVisible(h)) overlays++;
      return true;
    }, IntPtr.Zero);
    return "overlays=" + overlays + " hung=" + hung;
  }
}
"@

function Invoke-Case([string]$Name, [hashtable]$EnvVars, [int]$Seconds) {
  Get-Process app -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*Productivity app*" } | Stop-Process -Force
  New-Item -ItemType Directory -Force $data | Out-Null
  $env:CADENCE_DATA_DIR = $data
  foreach ($k in $EnvVars.Keys) { Set-Item "env:$k" $EnvVars[$k] }
  $p = Start-Process $exe -PassThru
  foreach ($k in $EnvVars.Keys) { Remove-Item "env:$k" }
  Remove-Item env:CADENCE_DATA_DIR
  $sawOverlay = $false
  try {
    $start = Get-Date
    while (((Get-Date) - $start).TotalSeconds -lt $Seconds) {
      Start-Sleep -Milliseconds 200
      if ([CadenceProbe]::Probe([uint32]$p.Id) -notmatch "overlays=0") { $sawOverlay = $true }
    }
    $final = [CadenceProbe]::Probe([uint32]$p.Id)
  } finally {
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  }
  if (-not $sawOverlay) { return "${Name}: SKIP (overlay never appeared; is the dev server running?)" }
  if ($final -notmatch "overlays=0") { return "${Name}: FAIL (overlay still on screen) $final" }
  if ($final -match "hung=True") { return "${Name}: FAIL (app hung) $final" }
  return "${Name}: PASS"
}

$results = @(
  (Invoke-Case "click" @{ CADENCE_DEBUG_BREAK = "$BreakSecs" } (4 + $BreakSecs + 7)),
  (Invoke-Case "orphan" @{ CADENCE_DEBUG_ORPHAN = "1" } 16)
)
$results
if ($results -match "FAIL|SKIP") { exit 1 }
