# Builds mogugi with the native UI into bin/: mogugi-slint.exe starts mogugi-ui.exe.
#
# Usage:
#   .\build-slint.ps1         # both programs
#   .\build-slint.ps1 -Test   # also run the Go and Rust tests
param([switch]$Test)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot 'keys-lib.ps1')

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
    if (-not $env:CARGO_HOME) { throw 'cargo not found: install Rust (https://rustup.rs)' }
    $env:Path = "$env:CARGO_HOME\bin;$env:Path"
}
function Invoke-Checked([string]$What, [scriptblock]$Command) {
    Write-Host "`n[$What]" -ForegroundColor Yellow
    & $Command
    if ($LASTEXITCODE) { throw "$What failed" }
}

if (-not (Test-Path bin/gamedata/mabi_tw.sqlite)) {
    throw 'bin/gamedata is missing: run .\build.ps1 -FrontendOnly once'
}
if (-not (Test-Path front/node_modules)) { Invoke-Checked 'npm ci' { npm --prefix front ci } }
Invoke-Checked 'scripts' { node front/native.build.mjs }
if ($Test) {
    Invoke-Checked 'go test' { go test ./cmd/... ./internal/... ./lib/... }
    Invoke-Checked 'cargo test' { cargo test --release --manifest-path native/Cargo.toml }
}
Invoke-Checked 'ui' { cargo build --release --manifest-path native/Cargo.toml }
# Without the keys the program can neither activate nor read encrypted damage.
$flags = "-s -w -H windowsgui $((Get-LicenseLDFlag).LDFlag) $((Get-ProtocolLDFlag).LDFlag)"
Invoke-Checked 'backend' { go build -ldflags $flags -o bin/mogugi-slint.exe ./cmd/mogugislint }
Copy-Item native/target/release/mogugi-ui.exe bin/mogugi-ui.exe -Force
Get-Item bin/mogugi-slint.exe, bin/mogugi-ui.exe | ForEach-Object { Write-Host ('  {0} {1:n1} MB' -f $_.Name, ($_.Length / 1MB)) }
