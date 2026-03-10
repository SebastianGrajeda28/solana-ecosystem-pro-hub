# Script para desarrollo con actualizacion automatica (hot reload)
# Ejecutar: .\dev.ps1

Write-Host "=== Solana Ecosystem Pro Hub - Modo Desarrollo ===" -ForegroundColor Green
Write-Host "Reconstruyendo y levantando contenedores..." -ForegroundColor Yellow

Set-Location $PSScriptRoot

docker-compose down 2>$null
docker-compose build --no-cache
docker-compose up

# Con docker-compose up (sin -d) veras los logs y los cambios se aplicaran automaticamente
# Guarda un archivo en frontend/ y el navegador se recargara solo
