@echo off
cd /d "%~dp0"
node scripts/build-seo.js
if errorlevel 1 (echo Build failed. Check the error above.) else (echo Updated. Redeploy the project to publish.)
pause
