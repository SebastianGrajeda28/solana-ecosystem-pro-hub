@echo off
echo === Solana Ecosystem Pro Hub - Modo Desarrollo ===
echo Reconstruyendo contenedores...
cd /d "%~dp0"

docker-compose down 2>nul
docker-compose build --no-cache
docker-compose up

pause
