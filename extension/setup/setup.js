import { FAB_ORIGINS, MSG, RELEASES_URL } from "../shared/constants.js";

const $ = (id) => document.getElementById(id);

function setStatus(id, text, kind = "") {
  const element = $(id);
  element.textContent = text || "";
  element.className = `status${kind ? ` ${kind}` : ""}`;
}

function verifiedHealthText(health) {
  const missing = [];
  if (!health.ytDlpVersion) missing.push("yt-dlp");
  if (!health.ffmpegVersion) missing.push("FFmpeg");
  if (!health.jsRuntimeVersion) missing.push("Deno");
  if (missing.length) {
    throw new Error(`Companion установлен не полностью: ${missing.join(", ")}`);
  }
  return [
    `Companion ${health.companionVersion}`,
    `yt-dlp ${health.ytDlpVersion}`,
    `FFmpeg ${health.ffmpegVersion}`,
    health.jsRuntimeVersion,
  ].join(" · ");
}

async function send(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (!response?.ok) throw new Error(response?.error || "Ошибка FDFN");
  return response.result;
}

$("extId").textContent = chrome.runtime.id;

$("btnInstaller").addEventListener("click", async () => {
  await chrome.tabs.create({
    url: `${RELEASES_URL}/download/FDFN-Setup.exe`,
  });
  setStatus("status1", "Открыта страница загрузки. Запустите Setup и вернитесь сюда.", "ok");
});

$("btnTest").addEventListener("click", async () => {
  const button = $("btnTest");
  button.disabled = true;
  setStatus("status2", "Проверяю…");
  try {
    const health = await send(MSG.COMPANION_HEALTH);
    setStatus("status2", `Готово ✓ ${verifiedHealthText(health)}`, "ok");
  } catch (error) {
    setStatus("status2", error.message || String(error), "err");
  } finally {
    button.disabled = false;
  }
});

$("btnPageAccess").addEventListener("click", async () => {
  try {
    const granted = await chrome.permissions.request({ origins: FAB_ORIGINS });
    if (!granted) {
      setStatus("status3", "Доступ не выдан — popup продолжит работать без кнопок.", "err");
      return;
    }
    await send(MSG.SAVE_SETTINGS, {
      showPageButton: true,
      onboardingComplete: true,
    });
    await send(MSG.SYNC_PAGE_BUTTON);
    setStatus("status3", "Быстрые кнопки включены ✓", "ok");
  } catch (error) {
    setStatus("status3", error.message || String(error), "err");
  }
});

$("btnClose").addEventListener("click", async () => {
  await send(MSG.SAVE_SETTINGS, { onboardingComplete: true });
  window.close();
});

send(MSG.COMPANION_HEALTH)
  .then((health) => setStatus("status2", `Уже установлен ✓ ${verifiedHealthText(health)}`, "ok"))
  .catch(() => {});
