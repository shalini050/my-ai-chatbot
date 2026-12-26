@echo off
title My AI Chatbot
echo ============================================
echo   Starting My AI Chatbot...
echo   URL: http://127.0.0.1:8000
echo ============================================
echo.
cd /d "%~dp0"
python app.py
pause
