@echo off
setlocal
cd /d "%~dp0"
dotnet run --project "web\SkywiseWeather.Web.csproj" --urls http://localhost:5187
if errorlevel 1 pause
