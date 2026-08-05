import {
  DEFAULT_SETTINGS,
  FAB_ORIGINS,
  MSG,
  NATIVE_HOST,
  PROTOCOL_VERSION,
  SOCIAL_COOKIE_HOST_RE,
} from "../shared/constants.js";

const CONTENT_SCRIPT_ID = "fdfn-page-controls";
const WATCH_ALARM = "fdfn-job-watch";
let pageButtonSyncQueue = Promise.resolve();

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function saveSettings(patch = {}) {
  const allowed = {};
  if (["off", "social", "current", "all"].includes(patch.cookieMode)) {
    allowed.cookieMode = patch.cookieMode === "all" ? "current" : patch.cookieMode;
  }
  if (["fixed", "ask"].includes(patch.saveMode)) {
    allowed.saveMode = patch.saveMode;
  }
  for (const key of ["showPageButton", "autoFetchFormats", "onboardingComplete"]) {
    if (typeof patch[key] === "boolean") allowed[key] = patch[key];
  }
  for (const key of ["fabLeft", "fabTop"]) {
    if (patch[key] === null || Number.isFinite(Number(patch[key]))) {
      allowed[key] = patch[key] === null ? null : Number(patch[key]);
    }
  }
  await chrome.storage.local.set(allowed);
  if (allowed.showPageButton !== undefined) await syncPageButton();
  return getSettings();
}

function nativeErrorMessage(error) {
  const message = error?.message || String(error || "Ошибка companion");
  if (/native messaging host.*not found|specified native messaging|host not found/i.test(message)) {
    return "FDFN Companion не установлен. Откройте мастер установки.";
  }
  if (/access.*forbidden|not allowed|forbidden/i.test(message)) {
    return "Companion установлен для другого ID расширения. Переустановите его.";
  }
  return message;
}

async function nativeRequest(action, payload = {}) {
  let response;
  try {
    response = await chrome.runtime.sendNativeMessage(NATIVE_HOST, {
      action,
      payload,
    });
  } catch (error) {
    const wrapped = new Error(nativeErrorMessage(error));
    wrapped.code = "COMPANION_OFFLINE";
    throw wrapped;
  }
  if (!response?.ok) {
    const wrapped = new Error(response?.error || "Companion вернул ошибку");
    wrapped.code = response?.errorType || "COMPANION_ERROR";
    throw wrapped;
  }
  return response.result;
}

async function companionHealth() {
  const health = await nativeRequest("health");
  if (Number(health?.protocolVersion) !== PROTOCOL_VERSION) {
    const error = new Error(
      `Несовместимый Companion protocol ${health?.protocolVersion ?? "?"}; нужен ${PROTOCOL_VERSION}.`
    );
    error.code = "PROTOCOL_MISMATCH";
    throw error;
  }
  if (!health?.ytDlpVersion) {
    const error = new Error("yt-dlp не найден в FDFN Companion. Переустановите Companion.");
    error.code = "ENGINE_MISSING";
    throw error;
  }
  return health;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return null;
  return { id: tab.id, url: tab.url || "", title: tab.title || "" };
}

async function permittedFabOrigins() {
  const checks = await Promise.all(
    FAB_ORIGINS.map((origin) => chrome.permissions.contains({ origins: [origin] }))
  );
  return FAB_ORIGINS.filter((_origin, index) => checks[index]);
}

async function reconcilePageButton() {
  const settings = await getSettings();
  const matches = await permittedFabOrigins();
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [CONTENT_SCRIPT_ID],
  });
  const shouldRegister = settings.showPageButton !== false && matches.length > 0;
  const previousMatches = existing[0]?.matches || [];
  const matchesChanged =
    JSON.stringify([...previousMatches].sort()) !== JSON.stringify([...matches].sort());
  if (existing.length && (!shouldRegister || matchesChanged)) {
    await chrome.scripting.unregisterContentScripts({ ids: [CONTENT_SCRIPT_ID] });
  }
  if (shouldRegister && (!existing.length || matchesChanged)) {
    await chrome.scripting.registerContentScripts([
      {
        id: CONTENT_SCRIPT_ID,
        matches,
        js: ["content/content.js"],
        css: ["content/fab.css"],
        runAt: "document_idle",
        persistAcrossSessions: true,
      },
    ]);
  }
  return {
    enabled: shouldRegister,
    permitted: matches.length === FAB_ORIGINS.length,
    matches,
  };
}

function syncPageButton() {
  const next = pageButtonSyncQueue.catch(() => {}).then(reconcilePageButton);
  pageButtonSyncQueue = next;
  return next;
}

async function collectCookieBundle(pageUrl, mode) {
  if (mode === "off") return "";
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return "";
  }
  if (!/^https?:$/.test(url.protocol)) return "";
  if (mode === "social" && !SOCIAL_COOKIE_HOST_RE.test(url.hostname)) return "";

  const hasCookieApi = await chrome.permissions.contains({ permissions: ["cookies"] });
  const hasOrigin = await chrome.permissions.contains({
    origins: [`${url.protocol}//${url.hostname}/*`],
  });
  if (!hasCookieApi || !hasOrigin) return "";

  const map = new Map();
  const add = (items) => {
    for (const cookie of items || []) {
      map.set(`${cookie.storeId}\0${cookie.domain}\0${cookie.path}\0${cookie.name}`, cookie);
    }
  };
  add(await chrome.cookies.getAll({ url: pageUrl }));

  if (SOCIAL_COOKIE_HOST_RE.test(url.hostname)) {
    const domains = [url.hostname.replace(/^www\./, "")];
    if (/(^|\.)instagram\.com$/i.test(url.hostname)) {
      domains.push("instagram.com", "facebook.com");
    }
    for (const domain of domains) {
      try {
        add(await chrome.cookies.getAll({ domain }));
      } catch {
        // Permission may intentionally cover only the current site.
      }
    }
  }

  const lines = ["# Netscape HTTP Cookie File", "# FDFN temporary export", ""];
  for (const cookie of map.values()) {
    const domain = cookie.domain || url.hostname;
    lines.push(
      [
        domain,
        domain.startsWith(".") ? "TRUE" : "FALSE",
        cookie.path || "/",
        cookie.secure ? "TRUE" : "FALSE",
        String(cookie.expirationDate ? Math.floor(cookie.expirationDate) : 0),
        cookie.name || "",
        cookie.value || "",
      ].join("\t")
    );
  }
  return map.size ? lines.join("\n") : "";
}

async function attachCookies(payload, pageUrl) {
  const settings = await getSettings();
  const cookiesNetscape = await collectCookieBundle(pageUrl, settings.cookieMode);
  return cookiesNetscape ? { ...payload, cookiesNetscape } : payload;
}

async function resolveDownloadOutput(settings) {
  if (settings.saveMode !== "ask") return null;
  const selected = await nativeRequest("pick_output_folder");
  if (selected?.cancelled || !selected?.downloadDir) {
    const error = new Error("Выбор папки отменён");
    error.code = "CANCELLED";
    throw error;
  }
  return selected.downloadDir;
}

async function startDownload(pageUrl, options = {}) {
  if (!pageUrl) throw new Error("Нет URL для загрузки");
  const settings = await getSettings();
  const outputDir = await resolveDownloadOutput(settings);
  let payload = {
    url: pageUrl,
    formatId: options.formatId || null,
    needsAudio: Boolean(options.needsAudio),
    audioOnly: Boolean(options.audioOnly),
    outputDir,
  };
  payload = await attachCookies(payload, pageUrl);
  const job = await nativeRequest("download", payload);
  await watchJob(job.id);
  return job;
}

async function fetchInfo(pageUrl) {
  if (!pageUrl) throw new Error("Нет URL страницы");
  const payload = await attachCookies({ url: pageUrl }, pageUrl);
  return nativeRequest("info", payload);
}

async function watchJob(id) {
  const stored = await chrome.storage.local.get({ watchedJobs: [] });
  const watched = new Set(stored.watchedJobs || []);
  watched.add(id);
  await chrome.storage.local.set({ watchedJobs: [...watched] });
  await chrome.alarms.create(WATCH_ALARM, { periodInMinutes: 0.5 });
  await updateBadge();
}

async function updateBadge() {
  const stored = await chrome.storage.local.get({ watchedJobs: [] });
  const count = (stored.watchedJobs || []).length;
  await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
  await chrome.action.setBadgeText({ text: count ? String(count) : "" });
}

async function pollWatchedJobs() {
  const stored = await chrome.storage.local.get({ watchedJobs: [] });
  const remaining = [];
  for (const id of stored.watchedJobs || []) {
    try {
      const job = await nativeRequest("job", { id });
      if (["finished", "error", "cancelled"].includes(job.status)) {
        const success = job.status === "finished";
        await chrome.notifications.create(`fdfn-${id}`, {
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: success ? "FDFN — загрузка завершена" : "FDFN — загрузка остановлена",
          message: success
            ? job.basename || job.title || "Файл сохранён"
            : job.error || job.message || "Задача остановлена",
        });
      } else {
        remaining.push(id);
      }
    } catch {
      remaining.push(id);
    }
  }
  await chrome.storage.local.set({ watchedJobs: remaining });
  if (!remaining.length) await chrome.alarms.clear(WATCH_ALARM);
  await updateBadge();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === WATCH_ALARM) pollWatchedJobs().catch(console.warn);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const stored = await chrome.storage.local.get(null);
  const initial = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (stored[key] === undefined) initial[key] = value;
  }
  if (Object.keys(initial).length) await chrome.storage.local.set(initial);
  await syncPageButton();
  if (details.reason === "install") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
  }
});

chrome.runtime.onStartup.addListener(() => {
  syncPageButton().catch(console.warn);
  pollWatchedJobs().catch(() => {});
});

chrome.permissions.onAdded.addListener(() => syncPageButton().catch(console.warn));
chrome.permissions.onRemoved.addListener(() => syncPageButton().catch(console.warn));

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) =>
      sendResponse({
        ok: false,
        error: error?.message || String(error),
        code: error?.code || "ERROR",
      })
    );
  return true;
});

async function handleMessage(message = {}) {
  switch (message.type) {
    case MSG.GET_SETTINGS:
      return getSettings();
    case MSG.SAVE_SETTINGS:
      return saveSettings(message.payload);
    case MSG.GET_ACTIVE_TAB:
      return getActiveTab();
    case MSG.COMPANION_HEALTH:
      return companionHealth();
    case MSG.COMPANION_INFO: {
      const url = message.payload?.url || (await getActiveTab())?.url;
      return fetchInfo(url);
    }
    case MSG.COMPANION_DOWNLOAD: {
      const payload = message.payload || {};
      const url = payload.url || (await getActiveTab())?.url;
      return startDownload(url, payload);
    }
    case MSG.QUICK_DOWNLOAD: {
      const payload = message.payload || {};
      return startDownload(payload.url, { audioOnly: payload.audioOnly });
    }
    case MSG.COMPANION_JOB:
      return nativeRequest("job", { id: message.payload?.id });
    case MSG.COMPANION_JOBS:
      return nativeRequest("jobs", { limit: message.payload?.limit || 50 });
    case MSG.COMPANION_CANCEL:
      return nativeRequest("cancel", { id: message.payload?.id });
    case MSG.COMPANION_RETRY: {
      const job = await nativeRequest("retry", { id: message.payload?.id });
      await watchJob(job.id);
      return job;
    }
    case MSG.CLEAR_HISTORY:
      return nativeRequest("clear_history");
    case MSG.PICK_FOLDER:
      return nativeRequest("pick_folder");
    case MSG.OPEN_DOWNLOADS:
      return nativeRequest("open_downloads");
    case MSG.UPDATE_ENGINE:
      return nativeRequest("update_engine");
    case MSG.SYNC_PAGE_BUTTON:
    case MSG.REQUEST_PAGE_ACCESS:
      return syncPageButton();
    case MSG.OPEN_SETUP:
      await chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
      return { ok: true };
    default:
      throw new Error(`Unknown FDFN message: ${message.type}`);
  }
}

syncPageButton().catch(() => {});
updateBadge().catch(() => {});
