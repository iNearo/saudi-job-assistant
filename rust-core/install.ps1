param([Parameter(Mandatory=$true)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId)
$ErrorActionPreference='Stop'
if ($ExtensionId -cnotmatch '^[a-p]{32}$') { throw 'Invalid Chrome ID' }
$hostName='com.inearo.tawzeef'
$dir=Join-Path $env:LOCALAPPDATA 'TawzeefCore'
$exe=Join-Path $dir 'tawzeef-core.exe'
$manifest=Join-Path $dir ($hostName+'.json')
$key='HKCU:\Software\Google\Chrome\NativeMessagingHosts\'+$hostName
$src=Join-Path $env:LOCALAPPDATA 'TawzeefToolchain\target\release\tawzeef-core.exe'
if (!(Test-Path -LiteralPath $src)) { throw 'Build rust-core first using build.ps1' }
if ((Test-Path $key) -and ((Get-Item $key).GetValue('') -ne $manifest)) { throw 'Different registration already exists.' }
$origin='chrome-extension://'+$ExtensionId+'/'
if (Test-Path $manifest) { $prior=Get-Content -Raw -Encoding UTF8 $manifest | ConvertFrom-Json; if ($prior.allowed_origins[0] -cne $origin) { throw 'Different extension registered. Check your ID and existing history first.' } }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Copy-Item -LiteralPath $src -Destination $exe -Force
if ((Get-FileHash $src).Hash -ne (Get-FileHash $exe).Hash) { throw 'Copy mismatch.' }
$json=@{name=$hostName;description='Tawzeef local companion';type='stdio';path=$exe;allowed_origins=@($origin)} | ConvertTo-Json
[IO.File]::WriteAllText($manifest,$json,[Text.UTF8Encoding]::new($false))
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value $manifest
if ((Get-Item $key).GetValue('') -ne $manifest) { throw 'Registration failed' }
Write-Output 'Registered for current Chrome user. Connect in Advanced Settings.'
