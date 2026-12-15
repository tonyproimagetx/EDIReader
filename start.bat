@echo off
rem Starts the EDI Claim Reader with live NPPES lookups. Close this window to stop it.
cd /d "%~dp0"
py serve.py
pause
