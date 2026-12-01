param([string]$ArduinoCli = '')
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $ArduinoCli) {
    $found = Get-Command arduino-cli -ErrorAction SilentlyContinue
    if ($found) { $ArduinoCli = $found.Source }
    else { $ArduinoCli = Join-Path $env:ProgramFiles 'Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe' }
}
if (-not (Test-Path -LiteralPath $ArduinoCli)) { throw 'Instale o Arduino CLI ou informe -ArduinoCli com o caminho do executavel.' }
$sketch = Join-Path $repoRoot 'Firmwares\UGV_AMR'
$buildDir = Join-Path $repoRoot 'build\esp32'
$outputDir = Join-Path $repoRoot 'build\firmware'
# Core validado: esp32:esp32 3.3.11. Bibliotecas conforme README do firmware.
# Este script somente compila; nenhuma porta serial e nenhum upload sao usados.
& $ArduinoCli compile --fqbn esp32:esp32:esp32 --jobs 2 --build-path $buildDir --output-dir $outputDir $sketch
if ($LASTEXITCODE -ne 0) { throw "Compilacao ESP32 falhou: $LASTEXITCODE" }
Get-FileHash -LiteralPath (Join-Path $outputDir 'UGV_AMR.ino.bin') -Algorithm SHA256
