$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'This setup targets Windows x64. Install whisper-cli and set WHISPER_BIN and WHISPER_MODEL on other platforms.'
}

$voiceDirectory = (New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot '../.local/speech')).FullName
if (-not (Test-Path -LiteralPath (Join-Path $voiceDirectory 'whisper-cli.exe'))) {
    $archive = Join-Path $voiceDirectory 'whisper-1.9.2.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip' -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a') {
        throw 'whisper.cpp archive checksum mismatch.'
    }
    $expanded = Join-Path $voiceDirectory 'whisper-1.9.2'
    Expand-Archive -LiteralPath $archive -DestinationPath $expanded -Force
    Get-ChildItem -LiteralPath (Join-Path $expanded 'Release') -File | Where-Object Extension -eq '.dll' | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $voiceDirectory -Force
    }
    Copy-Item -LiteralPath (Join-Path $expanded 'Release/whisper-cli.exe') -Destination $voiceDirectory -Force
}

$model = Join-Path $voiceDirectory 'ggml-base.bin'
if (-not (Test-Path -LiteralPath $model)) {
    $partial = "$model.part"
    Invoke-WebRequest -UseBasicParsing -Uri 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin?download=true' -OutFile $partial
    if ((Get-FileHash -LiteralPath $partial -Algorithm SHA1).Hash -ne '465707469ff3a37a2b9b8d8f89f2f99de7299dac') {
        throw 'Whisper model checksum mismatch.'
    }
    Move-Item -LiteralPath $partial -Destination $model
}
Write-Output 'Voice setup ready. Start or restart npm run dev:local to enable voice input.'
