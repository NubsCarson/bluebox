#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

if ($args.Count -gt 0) {
  [Console]::Error.WriteLine("Unknown argument: $($args[0])`nUsage: setup-voice-env.ps1")
  exit 2
}

function Stop-Setup([string]$Message) {
  [Console]::Error.WriteLine("Error: $Message")
  exit 1
}

function Invoke-Tool([string]$What, [string]$Program, [string[]]$Arguments) {
  & $Program @Arguments
  if ($LASTEXITCODE -ne 0) { Stop-Setup "$What failed (exit code $LASTEXITCODE)." }
}

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataDir = if ($env:BLUEBOX_DATA_DIR) { $env:BLUEBOX_DATA_DIR } else { Join-Path $env:USERPROFILE '.bluebox' }
$VenvDir = if ($env:BLUEBOX_VENV_DIR) { $env:BLUEBOX_VENV_DIR } else { Join-Path $DataDir 'venv' }
$BinDir = Join-Path $DataDir 'bin'
$PythonBin = Join-Path (Join-Path $VenvDir 'Scripts') 'python.exe'

foreach ($dir in @($DataDir, $BinDir, (Join-Path $DataDir 'voices'), (Join-Path $DataDir 'state'))) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
  Stop-Setup 'uv is required to provision the Bluebox voice venv (https://docs.astral.sh/uv/).'
}

if (-not (Test-Path -LiteralPath $PythonBin -PathType Leaf)) {
  Write-Host "[bluebox] Creating Python 3.12 venv at $VenvDir"
  Invoke-Tool 'Creating the Python venv' 'uv' @('venv', '--python', '3.12', $VenvDir)
} else {
  Write-Host "[bluebox] Reusing existing venv at $VenvDir"
}

Write-Host '[bluebox] Installing core local voice stack (FastAPI, ONNX Runtime, Kokoro-82M, Faster-Whisper)...'
Invoke-Tool 'Installing the voice packages' 'uv' @(
  'pip', 'install', '--python', $PythonBin,
  'fastapi>=0.115.0',
  'uvicorn[standard]>=0.32.0',
  'websockets>=13.0',
  'python-multipart>=0.0.12',
  'numpy>=1.26.0',
  'sounddevice>=0.5.0',
  'soundfile>=0.13.0',
  'onnxruntime>=1.19.0',
  'kokoro-onnx==0.6.1',
  'faster-whisper>=1.1.0'
)

Write-Host '[bluebox] Installing Paradee-8M-v1.3 (ONNX int8 TTS + word timestamps + misaki en_core_web_sm)...'
Invoke-Tool 'Installing Paradee' 'uv' @(
  'pip', 'install', '--python', $PythonBin,
  'paradee @ https://github.com/sahilmahendrakar/paradee/archive/2de547e45da92840a636c499eb0782e988be1e47.tar.gz',
  'https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl'
)

$KokoroSource = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0'
$KokoroDir = if ($env:BLUEBOX_KOKORO_DIR) { $env:BLUEBOX_KOKORO_DIR } else { Join-Path (Join-Path $DataDir 'models') 'kokoro' }
$SharedKokoro = Join-Path (Join-Path $env:USERPROFILE '.cache') 'kokoro-onnx'
if (-not $env:BLUEBOX_KOKORO_DIR -and (Test-Path -LiteralPath (Join-Path $SharedKokoro 'voices-v1.0.bin') -PathType Leaf)) {
  $KokoroDir = $SharedKokoro
}

function Get-KokoroFile([string]$File, [string]$Expected) {
  $target = Join-Path $KokoroDir $File
  if (Test-Path -LiteralPath $target -PathType Leaf) { return }
  $part = "$target.part"
  Write-Host "[bluebox] Downloading $File..."
  $done = $false
  for ($try = 1; $try -le 4 -and -not $done; $try++) {
    try {
      Invoke-WebRequest -UseBasicParsing -Uri "$KokoroSource/$File" -OutFile $part
      $done = $true
    } catch {
      if ($try -eq 4) { Stop-Setup "$File could not be downloaded: $($_.Exception.Message)" }
      Start-Sleep -Seconds 2
    }
  }
  $actual = (Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $Expected) {
    Remove-Item -LiteralPath $part -Force
    Stop-Setup "$File does not match its expected SHA-256, so it was not installed."
  }
  Move-Item -LiteralPath $part -Destination $target -Force
}

New-Item -ItemType Directory -Force -Path $KokoroDir | Out-Null
Get-KokoroFile 'kokoro-v1.0.onnx' '7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5'
Get-KokoroFile 'voices-v1.0.bin' 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d'
Write-Host "[bluebox] Kokoro-82M model files are in $KokoroDir"

Write-Host '[bluebox] Verifying installed Python modules...'
$check = Join-Path (Join-Path $DataDir 'state') "voice-check-$PID.py"
$lines = @(
  'import importlib',
  "for mod in ('fastapi', 'uvicorn', 'websockets', 'numpy', 'soundfile', 'onnxruntime', 'kokoro_onnx', 'paradee', 'faster_whisper'):",
  '    try:',
  '        importlib.import_module(mod)',
  "        print(f'  [ok] {mod}')",
  '    except Exception as exc:',
  "        print(f'  [missing] {mod}: {exc}')"
)
[IO.File]::WriteAllLines($check, $lines, (New-Object Text.UTF8Encoding $false))
try {
  Invoke-Tool 'Checking the Python modules' $PythonBin @($check)
} finally {
  Remove-Item -LiteralPath $check -Force -ErrorAction SilentlyContinue
}

Write-Host '[bluebox] On Windows, Bluebox listens with Faster-Whisper and speaks with Paradee or Kokoro.'
Write-Host '[bluebox] The voices are set up.'
if (-not $env:BLUEBOX_COMMAND) {
  Write-Host "Start Bluebox with its voice worker:`n  pnpm bluebox serve --spawn-voice"
}
