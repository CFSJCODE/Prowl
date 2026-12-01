param(
    [switch]$SkipCBuild
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

function Invoke-Logged {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Label,
        [Parameter(Mandatory = $true)]
        [scriptblock]$Command
    )

    Write-Host "==> $Label"
    & $Command
}

function Get-PythonCommand {
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) {
        return @("py", "-3")
    }

    $python = Get-Command python -ErrorAction SilentlyContinue
    if ($python) {
        return @("python")
    }

    throw "Python nao encontrado no PATH."
}

function Invoke-NativeCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Command,
        [Parameter(Mandatory = $true)]
        [string[]]$Arguments
    )

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Comando falhou com codigo ${LASTEXITCODE}: $Command $($Arguments -join ' ')"
    }
}

Push-Location $repoRoot
try {
    Invoke-Logged "Verificando arquivos obrigatorios" {
        $required = @(
            "README.md",
            ".gitignore",
            ".gitattributes",
            ".editorconfig",
            "Codigos_Python/UGV_AMR_BME688_DataPipeline/README.md",
            "Codigos_Python/UGV_AMR_BME688_BoschExporter/README.md",
            "Firmwares/UGV_AMR/UGV_AMR.ino",
            "Firmwares/UGV_AMR/segredos.exemplo.h"
        )

        foreach ($path in $required) {
            if (-not (Test-Path -LiteralPath $path)) {
                throw "Arquivo obrigatorio ausente: $path"
            }
        }
    }

    $pythonCommand = @(Get-PythonCommand)
    $pythonExe = $pythonCommand[0]
    $pythonArgs = @()
    if ($pythonCommand.Count -gt 1) {
        $pythonArgs = $pythonCommand[1..($pythonCommand.Count - 1)]
    }

    Invoke-Logged "Compilando fontes Python" {
        $pythonFiles = Get-ChildItem -LiteralPath (Join-Path $repoRoot 'Codigos_Python') -Recurse -File -Filter "*.py" |
            Where-Object {
                $_.FullName -notmatch "\\Softwares\\" -and
                $_.FullName -notmatch "\\__pycache__\\"
            } |
            ForEach-Object { $_.FullName }

        if (-not $pythonFiles) {
            throw "Nenhum arquivo Python encontrado."
        }

        & $pythonExe @pythonArgs -m py_compile @pythonFiles
        if ($LASTEXITCODE -ne 0) { throw "Falhou a compilacao dos fontes Python." }
    }

    if (-not $SkipCBuild) {
        if (Get-Command g++ -ErrorAction SilentlyContinue) {
            Invoke-Logged "Testes unitarios em C++ (sem simulador)" {
                $buildDir = Join-Path $repoRoot "build"
                New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
                foreach ($alvo in @("teste_ugv_amr", "teste_coleta")) {
                    $binario = Join-Path $buildDir "$alvo.exe"
                    Invoke-NativeCommand "g++" @("-std=c++17", "-Wall", "-Wextra", "-Werror", "-O2", "tests/$alvo.cpp", "-o", $binario)
                    & $binario
                    if ($LASTEXITCODE -ne 0) { throw "Falhou: $alvo" }
                }
            }
        }
        else {
            Write-Host "g++ nao encontrado; testes C++ ignorados."
        }
    }

    Write-Host "Validacao concluida sem erros."
}
finally {
    Pop-Location
}
