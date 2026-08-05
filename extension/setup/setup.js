import { MSG } from "../shared/constants.js";

const $ = (id) => document.getElementById(id);

$("extId").textContent = chrome.runtime.id;

function setStatus(el, text, kind) {
  el.textContent = text || "";
  el.className = "status" + (kind ? " " + kind : "");
}

async function send(type, payload) {
  const res = await chrome.runtime.sendMessage({ type, payload });
  if (!res?.ok) throw new Error(res?.error || "Ошибка");
  return res.result;
}

/**
 * Generate one-click installer with this extension's ID baked in.
 */
function buildInstallBat(extensionId) {
  // Keep ASCII-friendly for cmd; Russian messages via chcp 65001
  return `@echo off
chcp 65001 >nul
setlocal EnableExtensions

echo ============================================
echo   FDFN — установка native host (мост)
echo ============================================
echo.

where python >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Python не найден в PATH.
  echo Установи Python 3 с https://www.python.org/downloads/
  echo и отметь "Add python.exe to PATH".
  pause
  exit /b 1
)

set "EXT_ID=${extensionId}"
set "INSTALL_DIR=%LOCALAPPDATA%\\FDFN"
set "SRC_DIR=%USERPROFILE%\\Downloads\\FDFN-companion"

if not exist "%SRC_DIR%\\server.py" (
  if exist "%~dp0server.py" set "SRC_DIR=%~dp0"
)

if not exist "%SRC_DIR%\\server.py" (
  echo [ERROR] Не найден server.py
  echo Сначала в расширении нажми «Скачать файлы» (шаг 1),
  echo либо положи этот bat в папку FDFN-companion.
  pause
  exit /b 1
)

echo [1/4] Копирую в %INSTALL_DIR% ...
mkdir "%INSTALL_DIR%" 2>nul
copy /Y "%SRC_DIR%\\server.py" "%INSTALL_DIR%\\" >nul
copy /Y "%SRC_DIR%\\fdfn_native_host.py" "%INSTALL_DIR%\\" >nul
copy /Y "%SRC_DIR%\\run_host.bat" "%INSTALL_DIR%\\" >nul
copy /Y "%SRC_DIR%\\requirements.txt" "%INSTALL_DIR%\\" >nul
if exist "%SRC_DIR%\\config.example.json" copy /Y "%SRC_DIR%\\config.example.json" "%INSTALL_DIR%\\" >nul
if exist "%SRC_DIR%\\start-companion.bat" copy /Y "%SRC_DIR%\\start-companion.bat" "%INSTALL_DIR%\\" >nul
if exist "%SRC_DIR%\\yt-dlp.exe" copy /Y "%SRC_DIR%\\yt-dlp.exe" "%INSTALL_DIR%\\" >nul

echo [2/4] pip install yt-dlp ...
python -m pip install -r "%INSTALL_DIR%\\requirements.txt" -q
if errorlevel 1 (
  echo [WARN] pip вернул ошибку — проверь сеть/права.
)

echo [3/4] Пишу native messaging manifest ...
set "HOST_BAT=%INSTALL_DIR%\\run_host.bat"
set "MANIFEST=%INSTALL_DIR%\\com.fdfn.companion.json"

python -c "import json,pathlib; d=pathlib.Path(r'%INSTALL_DIR%'); host=str(d/'run_host.bat'); m={'name':'com.fdfn.companion','description':'FDFN Companion launcher','path':host,'type':'stdio','allowed_origins':['chrome-extension://%EXT_ID%/']}; (d/'com.fdfn.companion.json').write_text(json.dumps(m,indent=2),encoding='utf-8'); print('manifest ok', host)"
if errorlevel 1 (
  echo [ERROR] Не удалось записать manifest
  pause
  exit /b 1
)

echo [4/4] Регистрация в реестре (HKCU, без админа) ...
reg add "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.fdfn.companion" /ve /t REG_SZ /d "%MANIFEST%" /f >nul
reg add "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.fdfn.companion" /ve /t REG_SZ /d "%MANIFEST%" /f >nul
reg add "HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.fdfn.companion" /ve /t REG_SZ /d "%MANIFEST%" /f >nul 2>nul

echo.
echo ========== OK ==========
echo Мост установлен.
echo Companion: %INSTALL_DIR%
echo.
echo Дальше: в окне FDFN нажми «Запустить / проверить companion».
echo Расширение само будет поднимать companion при старте.
echo.
pause
`;
}

$("btnDownload").addEventListener("click", async () => {
  const btn = $("btnDownload");
  const st = $("status1");
  btn.disabled = true;
  setStatus(st, "Скачиваю…");
  try {
    const res = await send(MSG.PROVISION_SETUP, { includeYtDlp: true });
    setStatus(
      st,
      `Готово → ${res.folder || "Загрузки/FDFN-companion"}. Можно шаг 2.`,
      "ok"
    );
  } catch (err) {
    setStatus(st, err.message || String(err), "err");
  } finally {
    btn.disabled = false;
  }
});

$("btnInstallHost").addEventListener("click", async () => {
  const st = $("status2");
  try {
    const bat = buildInstallBat(chrome.runtime.id);
    const blob = new Blob([bat], { type: "application/x-bat" });
    const url = URL.createObjectURL(blob);
    await chrome.downloads.download({
      url,
      filename: "FDFN-companion/install-native-host.bat",
      conflictAction: "overwrite",
      saveAs: false,
    });
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setStatus(
      st,
      "Скачан install-native-host.bat — запусти его двойным кликом.",
      "ok"
    );
  } catch (err) {
    setStatus(st, err.message || String(err), "err");
  }
});

$("btnTest").addEventListener("click", async () => {
  const btn = $("btnTest");
  const st = $("status3");
  btn.disabled = true;
  setStatus(st, "Стартую companion через мост…");
  try {
    const res = await send(MSG.ENSURE_COMPANION);
    if (res?.ok) {
      setStatus(
        st,
        `Online ✓ (${res.status || "ok"}${res.port ? ", :" + res.port : ""})`,
        "ok"
      );
    } else if (res?.needSetup) {
      setStatus(
        st,
        "Мост ещё не установлен — выполни шаг 2 (install-native-host.bat).",
        "err"
      );
    } else {
      setStatus(st, res?.error || "Не удалось запустить", "err");
    }
  } catch (err) {
    setStatus(st, err.message || String(err), "err");
  } finally {
    btn.disabled = false;
  }
});

$("btnClose").addEventListener("click", () => {
  window.close();
});

// Auto-run step 1 on open if never provisioned
(async () => {
  try {
    const s = await send(MSG.GET_SETTINGS);
    if (!s.setupProvisioned) {
      $("btnDownload").click();
    }
  } catch {
    /* ignore */
  }
})();
