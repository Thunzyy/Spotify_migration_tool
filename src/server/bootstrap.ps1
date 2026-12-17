$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))

function Test-NodeRuntime {
    if (!(Get-Command node.exe -ErrorAction SilentlyContinue) -or
        !(Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return $false }
    $version = & node.exe -p "process.versions.node"
    return ($LASTEXITCODE -eq 0 -and [version]$version -ge [version]'22.13.0')
}

if (!(Test-NodeRuntime)) {
    # Install only for this user. The hashes come from the release's SHASUMS256.txt.
    $version = '22.24.0'
    $hashes = @{
        x64 = '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366'
        arm64 = '05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61'
    }
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
    $name = "node-v$version-win-$arch"
    $cache = Join-Path $env:LOCALAPPDATA 'SpotifyMigration'
    $runtime = Join-Path $cache $name
    if (!(Test-Path -LiteralPath "$runtime\node.exe") -or !(Test-Path -LiteralPath "$runtime\npm.cmd")) {
        Write-Host "Installing portable Node.js $version ($arch)..."
        [void][IO.Directory]::CreateDirectory($cache)
        $zip = Join-Path $cache "$name.zip"
        try {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            $ProgressPreference = 'SilentlyContinue'
            Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/v$version/$name.zip" -OutFile $zip
            $sha = [Security.Cryptography.SHA256]::Create()
            $stream = [IO.File]::OpenRead($zip)
            try {
                $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '')
            } finally {
                $stream.Dispose()
                $sha.Dispose()
            }
            if ($digest -ne $hashes[$arch]) {
                throw 'Node.js archive integrity check failed.'
            }
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            $staging = Join-Path $cache ([guid]::NewGuid().ToString('N'))
            [IO.Compression.ZipFile]::ExtractToDirectory($zip, $staging)
            if (Test-Path -LiteralPath $runtime) {
                Rename-Item -LiteralPath $runtime -NewName "$name-incomplete-$([guid]::NewGuid())"
            }
            Move-Item -LiteralPath (Join-Path $staging $name) -Destination $runtime
            Remove-Item -LiteralPath $staging
        } finally {
            if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip }
        }
    }
    $env:Path = "$runtime;$env:Path"
    if (!(Test-NodeRuntime)) { throw 'Unable to start Node.js and npm.' }
}

& node.exe src/server/launch.mjs
exit $LASTEXITCODE
