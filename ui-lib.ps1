# Builds the native UI (native/) and packs it where go:embed finds it.
# build.ps1 and release.ps1 dot-source this file; both run from the repo root.

function Build-NativeUI {
    param([switch]$Test)

    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        if (-not $env:CARGO_HOME) { throw 'cargo not found: install Rust (https://rustup.rs)' }
        $env:Path = "$env:CARGO_HOME\bin;$env:Path"
    }
    # The UI is a 32-bit program, see native/.cargo/config.toml.
    if (Get-Command rustup -ErrorAction SilentlyContinue) { rustup -q target add i686-pc-windows-msvc }

    # cargo and esbuild report progress on stderr, which must not stop the script.
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        node front/native.build.mjs 2>&1 | Out-Host
        if ($LASTEXITCODE) { throw 'bundling the UI scripts failed' }
        # native/.cargo/config.toml only applies inside native/.
        Push-Location native
        try {
            if ($Test) {
                cargo test --release 2>&1 | Out-Host
                if ($LASTEXITCODE) { throw 'cargo test failed' }
            }
            cargo build --release 2>&1 | Out-Host
            if ($LASTEXITCODE) { throw 'cargo build failed' }
        } finally { Pop-Location }
    } finally { $ErrorActionPreference = $prevPref }

    $exe = (Resolve-Path 'native/target/i686-pc-windows-msvc/release/mogugi-ui.exe').Path
    $packed = Join-Path $PSScriptRoot 'internal/shell/ui/mogugi-ui.exe.gz'
    $in = [IO.File]::OpenRead($exe)
    $out = [IO.File]::Create($packed)
    $gz = [IO.Compression.GZipStream]::new($out, [IO.Compression.CompressionLevel]::Optimal)
    try { $in.CopyTo($gz) } finally { $gz.Dispose(); $out.Dispose(); $in.Dispose() }
    Write-Host ("  mogugi-ui.exe {0:n1} MB, packed {1:n1} MB" -f ((Get-Item $exe).Length / 1MB), ((Get-Item $packed).Length / 1MB)) -ForegroundColor Green
}
