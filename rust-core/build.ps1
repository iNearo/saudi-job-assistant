$ErrorActionPreference='Stop'
$base=Join-Path $env:LOCALAPPDATA 'TawzeefToolchain'
$env:CARGO_HOME=Join-Path $base 'cargo'
$env:RUSTUP_HOME=Join-Path $base 'rustup'
$env:CARGO_TARGET_DIR=Join-Path $base 'target'
$env:Path=(Join-Path $env:CARGO_HOME 'bin')+';'+$env:Path
Push-Location $PSScriptRoot
try {
 cargo check --locked --offline
 if ($LASTEXITCODE) { throw 'check failed' }
 cargo test --locked --offline
 if ($LASTEXITCODE) { throw 'test failed' }
 cargo build --release --locked --offline
 if ($LASTEXITCODE) { throw 'build failed' }
 cargo build --lib --release --target wasm32-unknown-unknown --locked --offline
 if ($LASTEXITCODE) { throw 'WASM build failed' }
 Copy-Item (Join-Path $env:CARGO_TARGET_DIR 'wasm32-unknown-unknown\release\tawzeef_core.wasm') (Join-Path $PSScriptRoot '..\src\lib\tawzeef.wasm') -Force
} finally { Pop-Location }
