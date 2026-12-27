# Installs one Script Glow setup file the way a double-click does, and checks what it leaves behind.
# Run by .github/workflows/installers.yml, only on a machine that is thrown away afterwards.
param([string]$Setup, [string]$Out = 'out', [switch]$Release)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
function Say($step, $value) { Write-Host "${step}: $value"; Add-Content "$Out/install.txt" "${step}: $value" }
Say 'system' "$((Get-CimInstance Win32_OperatingSystem).Caption) $env:PROCESSOR_ARCHITECTURE"
$signed = Get-AuthenticodeSignature $Setup
Say 'installer signature' "$($signed.Status) $($signed.SignerCertificate.Subject)"
# The release workflow lets an unsigned Windows build through when the Azure values are missing.
if ($Release -and $signed.Status -ne 'Valid') { Write-Host '::warning::The Windows installer is not validly signed.' }
# Nobody is here to answer the blue SmartScreen question, so the file has no download mark.
$began = Get-Date
Start-Process -FilePath $Setup
$app = $null
while (-not $app -and ((Get-Date) - $began).TotalSeconds -lt 240) {
  Start-Sleep 1
  $app = Get-Process 'Script Glow' -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | Select-Object -First 1
}
if (-not $app) { throw 'The app did not open by itself after the install.' }
Say 'app opened by itself' "$([int]((Get-Date) - $began).TotalSeconds) s after the double-click"
$where = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'Script Glow.exe' | Select-Object -First 1 -ExpandProperty FullName
if (-not $where) { throw 'The app is not in the user''s Programs folder.' }
Say 'installed at' $where
foreach ($link in "$([Environment]::GetFolderPath('Desktop'))\Script Glow.lnk", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Script Glow.lnk") {
  if (-not (Test-Path $link)) { throw "Missing shortcut: $link" }
}
Say 'shortcuts' 'desktop and Start menu'
Get-Process 'Script Glow' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 3
"APP=$where" | Out-File -Append -Encoding utf8 $env:GITHUB_ENV
