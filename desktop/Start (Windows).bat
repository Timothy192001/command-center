@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org and run this again. & pause & exit /b)
if not exist node_modules\electron\dist (echo First run: downloading the app engine, about 100 MB. One moment... & call npm install)
call npm start
