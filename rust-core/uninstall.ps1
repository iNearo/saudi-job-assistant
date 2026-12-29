$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'TawzeefCore'
$manifest=Join-Path $dir 'com.inearo.tawzeef.json'
$key='HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.inearo.tawzeef'
if (Test-Path $key) {
 if ((Get-Item $key).GetValue('') -ne $manifest) { throw 'Not our registration' }
 Remove-Item -LiteralPath $key
 if (Test-Path $key) { throw 'Removal failed' }
}
foreach ($f in @($manifest,(Join-Path $dir 'tawzeef-core.exe'))) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f } }
Write-Output 'Removed host. Local history.json was preserved.'
