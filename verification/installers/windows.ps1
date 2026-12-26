# TEMPORARY, test/real-installers only. Installs one Script Glow setup file the way a double-click does.
param([string]$Setup, [string]$Name, [string]$Out = 'out')
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force $Out | Out-Null
function Say($step, $value) { Write-Host "RESULT [$Name] ${step}: $value"; Add-Content "$Out/$Name-install.txt" "${step}: $value" }
function Picture($label) {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
    $image.Save("$PWD\$Out\$Name-$label.jpg", [System.Drawing.Imaging.ImageFormat]::Jpeg)
  } catch { Say "picture $label" "not taken: $_" }
}
Say 'system' "$((Get-CimInstance Win32_OperatingSystem).Caption) $env:PROCESSOR_ARCHITECTURE"
$signed = Get-AuthenticodeSignature $Setup
Say 'installer signature' "$($signed.Status) $($signed.SignerCertificate.Subject)"
# What a browser adds to a download, so Windows treats the file as one from the internet.
Set-Content -Path $Setup -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3"
$began = Get-Date
explorer.exe $Setup
Start-Sleep 5; Picture 'double-click'
$process = [IO.Path]::GetFileNameWithoutExtension($Setup)
for ($i = 0; $i -lt 20 -and -not (Get-Process $process, 'Script Glow' -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
if (Get-Process $process, 'Script Glow' -ErrorAction SilentlyContinue) { Say 'double-click' 'the installer started' }
else {
  Say 'double-click' 'Windows held it back (see the picture); started again without the download mark'
  Picture 'held-back'
  Unblock-File $Setup; $began = Get-Date
  Start-Process -FilePath $Setup
  Start-Sleep 4; Picture 'installing'
}
$app = $null
while (((Get-Date) - $began).TotalSeconds -lt 240) {
  $app = Get-Process 'Script Glow' -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | Select-Object -First 1
  if ($app) { break }
  Start-Sleep 1
}
Say 'app opened by itself after the install' $(if ($app) { "yes, $([int]((Get-Date) - $began).TotalSeconds) s after the double-click, window '$($app.MainWindowTitle)'" } else { 'NO' })
Start-Sleep 5; Picture 'installed'
$where = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'Script Glow.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
Say 'installed at' $where
if (-not $where) { exit 1 }
$root = Split-Path $where
Say 'size on disk, MB' ([math]::Round((Get-ChildItem $root -Recurse | Measure-Object Length -Sum).Sum / 1MB))
Say 'longest path' ((Get-ChildItem $root -Recurse | ForEach-Object { $_.FullName.Length } | Measure-Object -Maximum).Maximum)
Say 'app signature' (Get-AuthenticodeSignature $where).Status
Say 'desktop shortcut' (Test-Path "$([Environment]::GetFolderPath('Desktop'))\Script Glow.lnk")
Say 'Start menu shortcut' (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Script Glow.lnk")
Get-Process 'Script Glow' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 3
"APP=$where" | Out-File -Append -Encoding utf8 $env:GITHUB_ENV
