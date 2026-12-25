# Smoke test on a Windows runner (no microphone): output shape, ConsentStore reading through fake entries under
# HKCU, running programs, a window title, a call window, and an update with stand-ins. Usage: pwsh smoke/windows.ps1 path\to\panda-system.exe
param([string]$Bin)
$ErrorActionPreference = 'Stop'
$Bin = (Resolve-Path $Bin).Path
function Check($what, [scriptblock]$ok, $raw) {
  $v = $raw | ConvertFrom-Json -NoEnumerate
  if (-not (& $ok $v)) { throw "failed: $what`n$raw" }
  Write-Host "ok: $what"
}

$raw = & $Bin mic-apps
Check 'mic-apps is a JSON list' { param($v) $v -is [array] } $raw

# fake privacy entries: in use by this shell, in use by a program not running (a crash), ended, and a Store app
$store = 'Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
$hk = [Microsoft.Win32.Registry]::CurrentUser
$qword = [Microsoft.Win32.RegistryValueKind]::QWord
function Entry($path, [long]$start, [long]$stop) {
  $k = $hk.CreateSubKey("$store\$path")
  $k.SetValue('LastUsedTimeStart', $start, $qword)
  $k.SetValue('LastUsedTimeStop', $stop, $qword)
  $k.Close()
}
$shell = (Get-Process -Id $PID).Path -replace '\\', '#'
Entry "NonPackaged\$shell" 133700000000000000 0
Entry 'NonPackaged\C:#Fake#notrunninghere.exe' 133700000000000000 0
Entry 'NonPackaged\C:#Windows#System32#svchost.exe' 133700000000000000 133700000100000000
Entry 'Fake.Package_abcd1234efgh' 133700000000000000 0
$me = (Split-Path (Get-Process -Id $PID).Path -Leaf).ToLower()

$raw = & $Bin mic-apps
Write-Host "mic-apps: $raw"
Check "an app in use is listed as $me" { param($v) @($v | Where-Object { $_.bundleId -eq $me -and $_.pid -gt 0 -and $_.name }).Count -eq 1 } $raw
Check 'an app that is not running is not' { param($v) -not ($v | Where-Object { $_.bundleId -eq 'notrunninghere.exe' }) } $raw
Check 'an ended entry is not' { param($v) -not ($v | Where-Object { $_.bundleId -eq 'svchost.exe' }) } $raw
Check 'keys like the Mac helper' { param($v) @($v | Where-Object { (($_.PSObject.Properties.Name | Sort-Object) -join ',') -ne 'bundleId,name,pid' }).Count -eq 0 } $raw

Check 'running apps in the order asked' { param($v) ($v -join ',') -eq "$me,svchost.exe" } (& $Bin running-apps $me notrunninghere.exe SVCHOST.EXE | ForEach-Object { $_.ToLower() })

# a window with a known title in another process
$title = 'Meet - abc-defg-hij'
$form = "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object System.Windows.Forms.Form; `$f.Text = '$title'; [System.Windows.Forms.Application]::Run(`$f)"
$p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-Command', $form -PassThru
try {
  # a cold runner can take a while to load Windows Forms
  for ($i = 0; $i -lt 60; $i++) {
    $raw = & $Bin browser-title powershell.exe
    if (($raw | ConvertFrom-Json).title) { break }
    Start-Sleep -Milliseconds 500
  }
  Check 'the window title' { param($v) $v.title -eq $title } $raw
} finally { Stop-Process -Id $p.Id -Force }
Check 'no window for an app that is not open' { param($v) $null -eq $v.title } (& $Bin browser-title notrunninghere.exe)

# call-watch: a window shaped like a Meet call (its title has the word Meet) with a person's name in it, read through
# UI Automation; the watch ends when its stdin closes
$form = "Add-Type -AssemblyName System.Windows.Forms; `$f = New-Object System.Windows.Forms.Form; `$f.Text = '$title'; `$l = New-Object System.Windows.Forms.Label; `$l.Text = 'Ana Ruiz'; `$f.Controls.Add(`$l); [System.Windows.Forms.Application]::Run(`$f)"
$p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-Command', $form -PassThru
try {
  $psi = New-Object System.Diagnostics.ProcessStartInfo $Bin
  $psi.Arguments = 'call-watch 400 notrunninghere.exe powershell.exe'
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardInput = $true
  $w = [System.Diagnostics.Process]::Start($psi)
  $raw = $null
  for ($i = 0; $i -lt 60 -and -not $raw; $i++) {
    $line = $w.StandardOutput.ReadLine()
    if ($line -match '"app":"powershell.exe"' -and $line -match 'Ana Ruiz') { $raw = $line }
  }
  if (-not $raw) { throw "failed: call-watch never read the window; last line: $line" }
  Write-Host "call-watch: $($raw.Substring(0, [Math]::Min(600, $raw.Length)))"
  function Find($n, $role, $text) {
    if ($n.r -eq $role -and $n.t -eq $text) { return $true }
    foreach ($k in @($n.k)) { if ($k -and (Find $k $role $text)) { return $true } }
    return $false
  }
  Check 'call-watch reads the call window' { param($v) $v.app -eq 'powershell.exe' -and $v.windows[0].title -eq $title -and $v.t -gt 0 } $raw
  Check 'the name is a label, as AT-SPI calls it' { param($v) Find $v.windows[0].tree 'label' 'Ana Ruiz' } $raw
  $w.StandardInput.Close()
  if (-not $w.WaitForExit(5000)) { $w.Kill(); throw 'failed: call-watch did not end when its stdin closed' }
  Write-Host 'ok: call-watch ends when its stdin closes'
} finally { Stop-Process -Id $p.Id -Force }
$raw = & $Bin call-watch 2>$null
if ($LASTEXITCODE -eq 0) { throw 'call-watch with no ids should fail' }

& $Bin browser-title 2>$null
if ($LASTEXITCODE -eq 0) { throw 'browser-title with no id should fail' }

# the music players, of which a runner has none
Check 'media-pause answers with a list' { param($v) $v.paused -is [array] -and $v.paused.Count -eq 0 } (& $Bin media-pause)
Check 'media-resume too' { param($v) $v.resumed -is [array] -and $v.resumed.Count -eq 0 } (& $Bin media-resume 'Spotify.exe')

# an update, with batch files for the installer and for Panda: whatever the installer does, Panda is opened again, and
# only a failure is written down. An installer that ended well has put in another Panda; one that left it as it was did
# nothing, whatever it says (src/update.rs, next)
$dir = Join-Path ([IO.Path]::GetTempPath()) "panda-update-$PID"
New-Item -ItemType Directory -Force $dir | Out-Null
$app = "$dir\Panda.cmd"; $opened = "$dir\opened.txt"; $failed = "$dir\failed"
Set-Content $app "@echo %* > `"$opened`""
function Update($what, $setup, $code, [bool]$writes, [bool]$fine) {
  Remove-Item $opened -ErrorAction SilentlyContinue
  # left by the try before: it says nothing of this one
  Set-Content $failed 'an old failure'
  $put = if ($writes) { "@echo rem>> `"$app`"`r`n" } else { '' }
  if ($null -ne $code) { Set-Content $setup "@echo %* > `"$dir\setup.txt`"`r`n$put@exit /b $code" }
  # no process has this number
  & $Bin update-run 4294967294 $setup $app $failed
  for ($i = 0; $i -lt 40 -and -not (Test-Path $opened); $i++) { Start-Sleep -Milliseconds 250 }
  if (-not (Test-Path $opened)) { throw "failed: ${what}: Panda was not opened again" }
  # the file is there a moment before its text
  Start-Sleep -Milliseconds 500
  if ((Get-Content $opened).Trim() -ne '--updated') { throw "failed: ${what}: Panda was opened with $(Get-Content $opened)" }
  $note = if (Test-Path $failed) { (Get-Content $failed -Raw).Trim() } else { '' }
  if ($fine -ne ($note -eq '') -or $note -eq 'an old failure') { throw "failed: ${what}: the note about a failure is wrong: '$note'" }
  Write-Host "ok: $what"
}
Update 'an update that goes in' "$dir\good.cmd" 0 $true $true
if ((Get-Content "$dir\setup.txt").Trim() -ne '/S --updated') { throw "failed: the installer got $(Get-Content "$dir\setup.txt")" }
Update 'an installer that ends well and changes nothing' "$dir\idle.cmd" 0 $false $false
Update 'an installer that fails' "$dir\bad.cmd" 2 $false $false
Update 'an installer that is gone' "$dir\gone.exe" $null $false $false

# Panda's own windows and services end a moment after it: they are waited for, and the update still goes in
$busy = "$dir\Panda.exe"
Copy-Item $Bin $busy
Remove-Item "$dir\setup.txt"
$psi = New-Object System.Diagnostics.ProcessStartInfo $busy
$psi.Arguments = 'call-watch 400 notrunninghere.exe'
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardInput = $true
$last = [System.Diagnostics.Process]::Start($psi)
$end = Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', "Start-Sleep 3; Stop-Process -Id $($last.Id) -Force" -WindowStyle Hidden -PassThru
& $Bin update-run 4294967294 "$dir\good.cmd" $busy $failed
if (-not $last.HasExited) { $last.Kill(); throw 'failed: the update did not wait for the last of Panda' }
if (-not (Test-Path "$dir\setup.txt")) { throw 'failed: the update gave up on a Panda that was still ending' }
Write-Host 'ok: the last of Panda is waited for'
Write-Host 'all Windows smoke checks passed'
exit 0
