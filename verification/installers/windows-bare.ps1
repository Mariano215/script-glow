# Takes away the Visual C++ files, as on a Windows computer where no other program installed them. The
# voices failed there until the app brought its own copies. This changes Windows itself: run by
# .github/workflows/installers.yml, only on a machine that is thrown away afterwards.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Only for a throwaway GitHub machine.' }
$files = Get-ChildItem "$env:SystemRoot\System32\*" -Include msvcp140*.dll, vcruntime140*.dll, concrt140.dll | Where-Object Name -notmatch 'clr0400'
if (-not $files) { throw 'No Visual C++ files were found, so this machine tests nothing.' }
foreach ($file in $files) {
  takeown /F $file.FullName | Out-Null
  icacls $file.FullName /grant '*S-1-5-32-544:F' | Out-Null
  Rename-Item $file.FullName "$($file.Name).away"
  Write-Host "took away $($file.Name)"
}
