@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where java.exe >nul 2>nul
if errorlevel 1 (
  echo 开房需要 Java 8 或更新版本。也可以用元海高安卓应用直接开房。
  pause
  exit /b 1
)
if exist "web\index.html" (
  java.exe -jar YuanHaiGao_Room.jar --web web
) else (
  java.exe -jar YuanHaiGao_Room.jar --web YuanHaiGao_Explore.html
)
if errorlevel 1 pause
popd
