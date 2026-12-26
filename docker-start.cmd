@echo off
rem Start Werewolf with Docker Desktop on Windows (Linux containers / WSL 2).
cd /d "%~dp0"
where docker >nul 2>nul || (echo Docker Desktop is not installed or not in PATH. & exit /b 1)
docker info >nul 2>nul || (echo Start Docker Desktop first, then run this again. & exit /b 1)
docker compose up --build -d || exit /b 1
echo.
echo Game: http://127.0.0.1:3210  (logs: docker compose logs -f werewolf, stop: docker compose down)
