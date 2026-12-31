@echo off
cd /d "%~dp0"
node tests\docs-review-server.cjs
pause
