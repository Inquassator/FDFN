import {
  DEFAULT_SETTINGS,
  MSG,
  NATIVE_HOST,
  SOCIAL_COOKIE_HOST_RE,
} from "../shared/constants.js";

const SETUP_FILES = [
  "server.py",
  "start-companion.bat",
  "requirements.txt",
  "config.example.json",
  "INSTALL.txt",
  "fdfn_native_host.py",
  "run_host.bat",
];

const YT_DLP_EXE_URL =
  "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";

/**
 * Unpack companion + yt-dlp.exe into the user's Downloads/FDFN-companion.
 */
async function provisionCompanionFiles({ includeYtDlp = true } = {}) {
  const results = [];

  for (const name of SETUP_FILES) {
    const res = await fetch(chrome.runtime.getURL(`setup/${name}`));
    if (!res.ok) {
      results.push({ name, ok: false, error: `HTTP ${res.status}` });
      continue;
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const id = await chrome.downloads.download({
        url: objUrl,
        filename: `FDFN-companion/${name}`,
        conflictAction: "overwrite",
        saveAs: false,
      });
      results.push({ name, ok: true, downloadId: id });
    } catch (err) {
      results.push({ name, ok: false, error: err.message || String(err) });
    } finally {
      setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
    }
  }

  if (includeYtDlp) {
    try {
      const id = await chrome.downloads.download({
        url: YT_DLP_EXE_URL,
        filename: "FDFN-companion/yt-dlp.exe",
        conflictAction: "uniquify",
        saveAs: false,
      });
      results.push({ name: "yt-dlp.exe", ok: true, downloadId: id });
    } catch (err) {
      results.push({
        name: "yt-dlp.exe",
        ok: false,
        error: err.message || String(err),
      });
    }
  }

  await chrome.storage.local.set({ setupProvisioned: true });
  return {
    ok: results.every((r) => r.ok || r.name === "yt-dlp.exe"),
    folder: "Downloads/FDFN-companion",
    results,
  };
}

function openSetupPage() {
  const url = chrome.runtime.getURL("setup/setup.html");
  chrome.tabs.create({ url });
}

/**
 * Ask native host to start companion if needed.
 * No Windows autostart — only when extension wakes and calls this.
 */
async function ensureCompanionRunning() {
  // Fast path: already online
  try {
    await companionFetch("/health");
    await chrome.storage.local.set({ nativeHostReady: true });
    return { ok: true, status: "already_running", via: "http" };
  } catch {
    /* try native host */
  }

  try {
    const res = await chrome.runtime.sendNativeMessage(NATIVE_HOST, {
      action: "ensure_running",
    });
    if (res?.ok) {
      await chrome.storage.local.set({ nativeHostReady: true });
      // brief wait — server may still be binding
      for (let i = 0; i < 20; i++) {
        try {
          await companionFetch("/health");
          return { ...res, via: "native", http: true };
        } catch {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      return { ...res, via: "native", http: false };
    }
    return {
      ok: false,
      needSetup: false,
      error: res?.error || "Native host returned error",
      detail: res,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    // Typical: "Specified native messaging host not found"
    const needSetup =
      /not found|host.*not|Specified native|Accessing a|native messaging/i.test(
        msg
      );
    await chrome.storage.local.set({ nativeHostReady: false });
    return {
      ok: false,
      needSetup,
      error: needSetup
        ? "Мост не установлен. Открой страницу установки FDFN (шаг 2)."
        : msg,
    };
  }
}

async function wakeCompanionBestEffort() {
  try {
    const res = await ensureCompanionRunning();
    if (res?.ok) {
      console.log("[FDFN] companion ready", res.status || res.via);
    } else if (res?.needSetup) {
      console.log("[FDFN] native host not installed yet");
    } else {
      console.warn("[FDFN] ensure companion", res?.error);
    }
    return res;
  } catch (err) {
    console.warn("[FDFN] wake failed", err);
    return { ok: false, error: String(err) };
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const stored = await chrome.storage.local.get(null);
  const toSet = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (stored[key] === undefined) toSet[key] = value;
  }
  if (Object.keys(toSet).length) {
    await chrome.storage.local.set(toSet);
  }
  console.log(
    "[FDFN] installed",
    chrome.runtime.getManifest().version,
    details.reason
  );

  if (details.reason === "install") {
    try {
      await provisionCompanionFiles({ includeYtDlp: true });
    } catch (err) {
      console.warn("[FDFN] provision failed", err);
    }
    openSetupPage();
    try {
      chrome.notifications?.create?.("fdfn-welcome", {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "FDFN — почти готово",
        message:
          "Файлы companion скачаны. Пройди 2 шага на странице установки (мост).",
      });
    } catch {
      /* optional */
    }
  } else if (details.reason === "update") {
    // Try auto-start if host already installed
    wakeCompanionBestEffort();
  }
});

// Browser started with extension enabled
chrome.runtime.onStartup?.addListener?.(() => {
  wakeCompanionBestEffort();
});

// Service worker cold start — try wake companion
wakeCompanionBestEffort();

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

function companionBase(settings) {
  return `http://127.0.0.1:${settings.companionPort}`;
}

async function companionFetch(path, { method = "GET", body } = {}) {
  const settings = await getSettings();
  const url = `${companionBase(settings)}${path}`;
  const headers = {
    "X-FDFN-Token": settings.companionToken,
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    const error = new Error(
      "Companion не запущен. Запустите start-companion.bat"
    );
    error.code = "COMPANION_OFFLINE";
    error.cause = err;
    throw error;
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const msg =
      (data && (data.error || data.message)) || `HTTP ${response.status}`;
    const error = new Error(friendlyError(msg));
    error.code = "COMPANION_HTTP";
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function friendlyError(msg) {
  const s = String(msg || "");
  if (/Could not copy Chrome cookie database/i.test(s)) {
    return (
      "Chrome заблокировал cookies профиля (браузер открыт). " +
      "FDFN больше не лезет в cookie DB Chrome — обнови companion и расширение. " +
      "Нужны cookies из сессии IG в этом браузере."
    );
  }
  if (/empty media response|cookies-from-browser|not.*logged-in/i.test(s)) {
    return (
      "Instagram не отдал видео без сессии. " +
      "Залогинься в IG в этом Chrome, cookies вкл. в FDFN, companion запущен."
    );
  }
  return s;
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab) return null;
  return {
    id: tab.id,
    url: tab.url || "",
    title: tab.title || "",
  };
}

/**
 * Full cookie jar for yt-dlp (Netscape format).
 * Cookie header alone is NOT enough for Instagram.
 */
async function collectCookieBundle(pageUrl) {
  try {
    const u = new URL(pageUrl);
    if (!u.protocol.startsWith("http")) {
      return { header: "", netscape: "" };
    }

    const host = u.hostname.replace(/^www\./, "");
    const domains = new Set([host, `.${host}`, u.hostname]);

    // Instagram often ties login to Facebook cookies
    if (/instagram\.com$/i.test(host) || /threads\.net$/i.test(host)) {
      domains.add("instagram.com");
      domains.add(".instagram.com");
      domains.add("www.instagram.com");
      domains.add("facebook.com");
      domains.add(".facebook.com");
    }
    if (/tiktok\.com$/i.test(host)) {
      domains.add("tiktok.com");
      domains.add(".tiktok.com");
      domains.add("www.tiktok.com");
    }

    const map = new Map(); // key: domain|path|name
    const addList = (list) => {
      for (const c of list || []) {
        map.set(`${c.domain}\0${c.path}\0${c.name}`, c);
      }
    };

    addList(await chrome.cookies.getAll({ url: pageUrl }));
    addList(await chrome.cookies.getAll({ url: `https://${host}/` }));
    addList(await chrome.cookies.getAll({ url: `https://www.${host}/` }));
    for (const d of domains) {
      try {
        addList(await chrome.cookies.getAll({ domain: d.replace(/^\./, "") }));
        addList(await chrome.cookies.getAll({ domain: d }));
      } catch {
        /* ignore invalid domain */
      }
    }

    const cookies = [...map.values()];
    if (!cookies.length) {
      return { header: "", netscape: "" };
    }

    // Header form (fallback)
    const byName = new Map();
    for (const c of cookies) byName.set(c.name, c.value);
    const header = [...byName.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");

    // Netscape HTTP Cookie File
    const lines = ["# Netscape HTTP Cookie File", "# FDFN export", ""];
    for (const c of cookies) {
      let domain = c.domain || host;
      // yt-dlp expects leading dot for include-subdomains
      const includeSub = domain.startsWith(".") ? "TRUE" : "FALSE";
      if (!domain.startsWith(".") && cookies.some((x) => x.domain?.startsWith("."))) {
        // keep as-is
      }
      const path = c.path || "/";
      const secure = c.secure ? "TRUE" : "FALSE";
      const exp = c.expirationDate ? Math.floor(c.expirationDate) : 0;
      const name = c.name || "";
      const value = c.value || "";
      // domain \t flag \t path \t secure \t expiration \t name \t value
      lines.push(
        [domain, includeSub, path, secure, String(exp), name, value].join("\t")
      );
    }

    return { header, netscape: lines.join("\n") };
  } catch (err) {
    console.warn("[FDFN] cookies", err);
    return { header: "", netscape: "" };
  }
}

function shouldAttachCookies(settings, pageUrl) {
  if (settings.sendCookies) return true;
  try {
    return SOCIAL_COOKIE_HOST_RE.test(new URL(pageUrl).hostname);
  } catch {
    return false;
  }
}

async function getPageMedia(tabId) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, {
      type: MSG.GET_PAGE_MEDIA,
    });
    return res?.media || [];
  } catch {
    return [];
  }
}

async function attachAuth(body, pageUrl) {
  const settings = await getSettings();
  if (!shouldAttachCookies(settings, pageUrl)) return body;
  const bundle = await collectCookieBundle(pageUrl);
  if (bundle.netscape) body.cookies_netscape = bundle.netscape;
  if (bundle.header) body.cookies = bundle.header;
  // Do NOT set prefer_browser_cookies — Chrome locks cookie DB while open
  return body;
}

/**
 * After companion finished: either leave file in FDFN/downloads (fixed)
 * or open native «Save As» dialog (ask) via chrome.downloads.
 */
async function deliverFinishedFile(job) {
  const settings = await getSettings();
  const mode = settings.saveMode || "ask";
  const basename =
    job.basename ||
    (job.filename ? job.filename.split(/[/\\]/).pop() : null) ||
    "video.mp4";

  if (mode === "fixed") {
    return {
      mode: "fixed",
      path: job.filename || null,
      dir: job.download_dir || null,
      message: job.filename
        ? `Сохранено: ${job.filename}`
        : "Готово (папка downloads)",
    };
  }

  // ask — проводник «Сохранить как…»
  const fileUrl =
    `${companionBase(settings)}/jobs/${encodeURIComponent(job.id)}/file` +
    `?token=${encodeURIComponent(settings.companionToken)}`;

  const downloadId = await chrome.downloads.download({
    url: fileUrl,
    filename: basename,
    saveAs: true,
    conflictAction: "uniquify",
  });

  return {
    mode: "ask",
    downloadId,
    basename,
    message: "Выбери папку в проводнике…",
  };
}

async function startDownloadForUrl(
  pageUrl,
  { formatId = null, audioOnly = false } = {}
) {
  if (!pageUrl) throw new Error("Нет URL для загрузки");
  const settings = await getSettings();
  let body = {
    url: pageUrl,
    format_id: formatId || null,
    audio_only: Boolean(audioOnly ?? settings.preferAudio),
  };
  body = await attachAuth(body, pageUrl);
  return companionFetch("/download", { method: "POST", body });
}

async function fetchInfoForUrl(pageUrl) {
  if (!pageUrl) throw new Error("Нет URL вкладки");
  let body = { url: pageUrl };
  body = await attachAuth(body, pageUrl);
  return companionFetch("/info", { method: "POST", body });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err.message || String(err),
        code: err.code || "ERROR",
      })
    );
  return true;
});

async function handleMessage(message) {
  switch (message.type) {
    case MSG.GET_SETTINGS:
      return getSettings();

    case MSG.SAVE_SETTINGS: {
      const patch = message.payload || {};
      const allowed = {};
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (patch[key] !== undefined) allowed[key] = patch[key];
      }
      // allow fab position keys too
      if (patch.fabLeft !== undefined) allowed.fabLeft = patch.fabLeft;
      if (patch.fabTop !== undefined) allowed.fabTop = patch.fabTop;
      await chrome.storage.local.set(allowed);
      return getSettings();
    }

    case MSG.GET_ACTIVE_TAB:
      return getActiveTab();

    case MSG.COMPANION_HEALTH:
      return companionFetch("/health");

    case MSG.COMPANION_INFO: {
      const tab = message.payload?.url
        ? { url: message.payload.url }
        : await getActiveTab();
      return fetchInfoForUrl(tab?.url);
    }

    case MSG.COMPANION_DOWNLOAD: {
      const { url, formatId, audioOnly } = message.payload || {};
      const pageUrl = url || (await getActiveTab())?.url;
      return startDownloadForUrl(pageUrl, { formatId, audioOnly });
    }

    case MSG.QUICK_DOWNLOAD: {
      const { url, audioOnly } = message.payload || {};
      const pageUrl = url || (await getActiveTab())?.url;
      return startDownloadForUrl(pageUrl, {
        formatId: null,
        audioOnly: Boolean(audioOnly),
      });
    }

    case MSG.COMPANION_JOB: {
      const id = message.payload?.id;
      if (!id) throw new Error("Нет id задачи");
      return companionFetch(`/jobs/${encodeURIComponent(id)}`);
    }

    case MSG.DELIVER_FILE: {
      const job = message.payload;
      if (!job?.id) throw new Error("Нет job для сохранения");
      return deliverFinishedFile(job);
    }

    case MSG.GET_DOWNLOAD_DIR: {
      try {
        const h = await companionFetch("/settings");
        return { online: true, download_dir: h.download_dir || null };
      } catch {
        return { online: false, download_dir: null };
      }
    }

    case MSG.PICK_FOLDER: {
      // Opens native folder dialog via companion (Windows)
      return companionFetch("/pick-folder", { method: "POST", body: {} });
    }

    case MSG.PROVISION_SETUP: {
      return provisionCompanionFiles({
        includeYtDlp: message.payload?.includeYtDlp !== false,
      });
    }

    case MSG.ENSURE_COMPANION:
      return ensureCompanionRunning();

    case MSG.OPEN_SETUP:
      openSetupPage();
      return { ok: true };

    case MSG.GET_PAGE_MEDIA: {
      const tab = await getActiveTab();
      if (!tab?.id) return [];
      return getPageMedia(tab.id);
    }

    default:
      throw new Error(`Unknown message: ${message.type}`);
  }
}

// When user opens popup — wake companion (extension "start" for practical use)
chrome.runtime.onConnect.addListener(() => {
  /* reserved */
});

console.log("[FDFN] service worker ready");
