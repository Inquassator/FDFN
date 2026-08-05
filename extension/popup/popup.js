import {
  COOKIE_SOCIAL_ORIGINS,
  FAB_ORIGINS,
  MSG,
} from "../shared/constants.js";

const $ = (id) => document.getElementById(id);
const els = {
  status: $("companionStatus"),
  setupNotice: $("setupNotice"),
  pageTitle: $("pageTitle"),
  pageUrl: $("pageUrl"),
  hint: $("autoHint"),
  thumbnail: $("thumbnail"),
  btnInfo: $("btnInfo"),
  btnBest: $("btnBest"),
  btnAudio: $("btnAudio"),
  meta: $("meta"),
  videoTitle: $("videoTitle"),
  videoMeta: $("videoMeta"),
  formatsSection: $("formatsSection"),
  formats: $("formats"),
  progressSection: $("progressSection"),
  progressText: $("progressText"),
  progressState: $("progressState"),
  progressFill: $("progressFill"),
  progressDetail: $("progressDetail"),
  btnCancel: $("btnCancel"),
  errorBox: $("errorBox"),
  errorSummary: $("errorSummary"),
  errorDetailsWrap: $("errorDetailsWrap"),
  errorDetails: $("errorDetails"),
  jobs: $("jobs"),
  cookieModeInput: $("cookieModeInput"),
  fabInput: $("fabInput"),
  autoFetchInput: $("autoFetchInput"),
  saveModeInput: $("saveModeInput"),
  downloadDirPath: $("downloadDirPath"),
  companionPathText: $("companionPathText"),
  versionsText: $("versionsText"),
};

let currentUrl = "";
let currentJobId = null;
let pollToken = 0;
let companionOnline = false;

const JOB_STATUS = {
  queued: "В очереди",
  starting: "Подготовка",
  downloading: "Скачивание",
  processing: "Обработка",
  finished: "Готово",
  error: "Ошибка",
  cancelled: "Отменено",
};

function statusLabel(status) {
  return JOB_STATUS[status] || status || "Ожидание";
}

function setCompanionStatus(text, online) {
  const dot = document.createElement("span");
  dot.className = "status-dot";
  dot.setAttribute("aria-hidden", "true");
  els.status.replaceChildren(dot, document.createTextNode(text));
  els.status.className = `status ${online ? "online" : "offline"}`;
}

async function send(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (!response?.ok) {
    const error = new Error(response?.error || "Ошибка FDFN");
    error.code = response?.code;
    throw error;
  }
  return response.result;
}

function friendlyError(raw) {
  const text = String(raw || "Неизвестная ошибка");
  if (/Companion не установлен|native messaging host/i.test(text)) {
    return "FDFN Companion не установлен";
  }
  if (/private|локальн|служебн|числовые адреса/i.test(text)) {
    return "Этот адрес заблокирован правилами безопасности";
  }
  if (/login|logged-in|cookie|empty media response/i.test(text)) {
    return "Сайт требует вход — включите cookies для этой площадки";
  }
  if (/ffmpeg/i.test(text)) return "Для этого формата требуется ffmpeg";
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

function showError(error = null) {
  if (!error) {
    els.errorBox.classList.add("hidden");
    els.errorSummary.textContent = "";
    els.errorDetails.textContent = "";
    els.errorDetailsWrap.classList.add("hidden");
    return;
  }
  const raw = error?.message || String(error);
  els.errorSummary.textContent = friendlyError(raw);
  els.errorDetails.textContent = raw;
  els.errorDetailsWrap.classList.toggle("hidden", raw === els.errorSummary.textContent);
  els.errorBox.classList.remove("hidden");
}

function setHint(text = "") {
  els.hint.textContent = text;
  els.hint.classList.toggle("hidden", !text);
}

function setDownloadButtons(enabled) {
  els.btnBest.disabled = !enabled;
  els.btnAudio.disabled = !enabled;
  els.btnInfo.disabled = !enabled;
}

function formatBytes(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number < 1024 ** 2) return `${(number / 1024).toFixed(0)} KB`;
  if (number < 1024 ** 3) return `${(number / 1024 ** 2).toFixed(1)} MB`;
  return `${(number / 1024 ** 3).toFixed(2)} GB`;
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "";
  const minutes = Math.floor(value / 60);
  const rest = Math.floor(value % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatLabel(format) {
  const parts = [];
  if (format.height) parts.push(`${format.height}p`);
  else if (format.abr) parts.push(`Audio ${Math.round(format.abr)} kbps`);
  if (format.ext) parts.push(String(format.ext).toUpperCase());
  if (format.needs_audio) parts.push("+ audio");
  const size = formatBytes(format.filesize || format.filesize_approx);
  if (size) parts.push(size);
  return parts.join(" · ") || `Format ${format.format_id}`;
}

async function resolveTabUrl(tab) {
  if (!tab?.id) return tab?.url || "";
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "GET_RESOLVED_URL" });
    return response?.url || tab.url || "";
  } catch {
    return tab.url || "";
  }
}

async function refreshTab() {
  const tab = await send(MSG.GET_ACTIVE_TAB);
  currentUrl = await resolveTabUrl(tab);
  els.pageTitle.textContent = tab?.title || "—";
  els.pageUrl.textContent = currentUrl || "—";
}

async function refreshHealth() {
  try {
    const health = await send(MSG.COMPANION_HEALTH);
    companionOnline = true;
    setCompanionStatus("готов", true);
    els.setupNotice.classList.add("hidden");
    els.downloadDirPath.textContent = health.downloadDir || "—";
    els.downloadDirPath.title = health.downloadDir || "";
    els.companionPathText.textContent = health.companionPath || "неизвестно";
    els.companionPathText.title = health.companionPath || "";
    els.versionsText.textContent = [
      `Companion ${health.companionVersion || "?"}`,
      `yt-dlp ${health.ytDlpVersion || "не найден"}`,
      `ffmpeg ${health.ffmpegVersion || "не найден"}`,
      `JS ${health.jsRuntimeVersion || "не найден"}`,
    ].join(" · ");
    setDownloadButtons(/^https?:\/\//i.test(currentUrl));
    return health;
  } catch (error) {
    companionOnline = false;
    setCompanionStatus("не подключён", false);
    els.setupNotice.classList.remove("hidden");
    setDownloadButtons(false);
    els.companionPathText.textContent = "Companion недоступен";
    els.versionsText.textContent = "Companion недоступен";
    return null;
  }
}

async function loadSettings() {
  const settings = await send(MSG.GET_SETTINGS);
  const cookieMode = settings.cookieMode === "all" ? "current" : settings.cookieMode;
  els.cookieModeInput.value = cookieMode || "off";
  if (settings.cookieMode === "all") {
    await send(MSG.SAVE_SETTINGS, { cookieMode: "current" });
  }
  els.fabInput.checked = settings.showPageButton !== false;
  els.autoFetchInput.checked = settings.autoFetchFormats !== false;
  els.saveModeInput.value = settings.saveMode === "ask" ? "ask" : "fixed";
  return settings;
}

async function requestCookiePermission(mode) {
  if (mode === "off") {
    await chrome.permissions.remove({ permissions: ["cookies"] });
    return true;
  }
  let origins = COOKIE_SOCIAL_ORIGINS;
  if (mode === "current") {
    const url = new URL(currentUrl);
    if (!/^https?:$/.test(url.protocol)) {
      throw new Error("Откройте обычную веб-страницу для доступа к cookies");
    }
    origins = [`${url.protocol}//${url.hostname}/*`];
  }
  return chrome.permissions.request({ permissions: ["cookies"], origins });
}

async function saveSettings() {
  showError();
  const mode = els.cookieModeInput.value;
  const granted = await requestCookiePermission(mode);
  if (!granted) {
    els.cookieModeInput.value = "off";
    setHint("Доступ к cookies не выдан — режим выключен");
  }
  await send(MSG.SAVE_SETTINGS, {
    cookieMode: granted ? mode : "off",
    showPageButton: els.fabInput.checked,
    autoFetchFormats: els.autoFetchInput.checked,
    saveMode: els.saveModeInput.value,
  });
  setHint("Настройки сохранены");
  setTimeout(() => setHint(""), 1800);
}

function preferredFormats(formats) {
  const seen = new Set();
  const result = [];
  for (const format of formats || []) {
    const kind = format.vcodec !== "none" ? "video" : "audio";
    const key = `${kind}:${format.height || 0}:${format.ext || ""}:${format.abr || 0}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(format);
    if (result.length >= 20) break;
  }
  return result;
}

function renderInfo(info) {
  els.meta.classList.remove("hidden");
  els.videoTitle.textContent = info.title || "Без названия";
  els.pageTitle.textContent = info.title || els.pageTitle.textContent;
  const metadata = [
    info.extractor,
    formatDuration(info.duration),
    info.uploader,
  ].filter(Boolean);
  els.videoMeta.textContent = metadata.join(" · ");
  if (info.thumbnail) {
    els.thumbnail.src = info.thumbnail;
    els.thumbnail.classList.remove("hidden");
  }

  els.formats.replaceChildren();
  const formats = preferredFormats(info.formats);
  els.formatsSection.classList.toggle("hidden", !formats.length);
  for (const format of formats) {
    const row = document.createElement("div");
    row.className = "format-item";
    const copy = document.createElement("div");
    copy.className = "format-meta";
    const title = document.createElement("div");
    title.textContent = formatLabel(format);
    const detail = document.createElement("div");
    detail.className = "format-id";
    detail.textContent = [format.format_id, format.format_note].filter(Boolean).join(" · ");
    copy.append(title, detail);
    const button = document.createElement("button");
    button.className = "btn mini secondary";
    button.type = "button";
    button.textContent = "↓";
    button.title = `Скачать ${formatLabel(format)}`;
    button.addEventListener("click", () =>
      startDownload({ formatId: format.format_id, needsAudio: format.needs_audio })
    );
    row.append(copy, button);
    els.formats.append(row);
  }
}

async function findFormats({ silent = false } = {}) {
  showError();
  if (!silent) setHint("Получаю форматы…");
  try {
    const info = await send(MSG.COMPANION_INFO, { url: currentUrl });
    renderInfo(info);
    setHint("");
  } catch (error) {
    if (silent) setHint(friendlyError(error.message));
    else showError(error);
  }
}

function jobDetail(job) {
  return [
    job.speed,
    job.eta ? `ETA ${job.eta}` : null,
    job.basename || job.message,
  ].filter(Boolean).join(" · ");
}

async function pollJob(id) {
  currentJobId = id;
  const token = ++pollToken;
  els.progressSection.classList.remove("hidden");
  while (token === pollToken && currentJobId === id) {
    try {
      const job = await send(MSG.COMPANION_JOB, { id });
      const percent = Math.max(0, Math.min(100, Number(job.percent) || 0));
      els.progressFill.style.width = `${percent}%`;
      els.progressFill.parentElement.setAttribute("aria-valuenow", String(Math.round(percent)));
      els.progressText.textContent =
        job.status === "finished"
          ? job.basename || job.title || "Файл сохранён"
          : `${statusLabel(job.status)} · ${percent.toFixed(0)}%`;
      els.progressState.textContent = statusLabel(job.status);
      els.progressState.className = `task-state state-${job.status}`;
      els.progressDetail.textContent = jobDetail(job);
      if (["finished", "error", "cancelled"].includes(job.status)) {
        currentJobId = null;
        els.btnCancel.disabled = true;
        if (job.status === "error") showError(new Error(job.error || "Ошибка загрузки"));
        await refreshJobs();
        return;
      }
      els.btnCancel.disabled = false;
    } catch (error) {
      showError(error);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
}

async function startDownload(options = {}) {
  showError();
  if (!companionOnline) return;
  els.progressFill.style.width = "0%";
  els.progressText.textContent = options.audioOnly ? "Добавляю аудио в очередь…" : "Добавляю видео в очередь…";
  els.progressState.textContent = "Подготовка";
  els.progressState.className = "task-state state-starting";
  els.progressSection.classList.remove("hidden");
  els.progressSection.classList.remove("is-queuing");
  requestAnimationFrame(() => els.progressSection.classList.add("is-queuing"));
  try {
    const job = await send(MSG.COMPANION_DOWNLOAD, { url: currentUrl, ...options });
    els.progressText.textContent = "Задание принято Companion";
    els.progressState.textContent = "В очереди";
    els.progressState.className = "task-state state-queued";
    await refreshJobs();
    pollJob(job.id);
  } catch (error) {
    if (error.code !== "CANCELLED") showError(error);
  }
}

function renderJob(job) {
  const row = document.createElement("div");
  row.className = `job-item status-${job.status}`;
  const copy = document.createElement("div");
  copy.className = "job-copy";
  const title = document.createElement("div");
  title.className = "job-title";
  title.textContent = job.title || job.basename || "Загрузка";
  const detail = document.createElement("div");
  detail.className = "muted small";
  const percent = Math.round(Number(job.percent) || 0);
  detail.textContent = job.status === "finished"
    ? "Готово · файл сохранён"
    : `${statusLabel(job.status)} · ${percent}%`;
  copy.append(title, detail);
  const actions = document.createElement("div");
  actions.className = "job-actions";
  if (!["finished", "error", "cancelled"].includes(job.status)) {
    const cancel = document.createElement("button");
    cancel.className = "linkish danger";
    cancel.textContent = "×";
    cancel.title = "Отменить";
    cancel.addEventListener("click", async () => {
      await send(MSG.COMPANION_CANCEL, { id: job.id });
      await refreshJobs();
    });
    actions.append(cancel);
  } else if (job.status !== "finished") {
    const retry = document.createElement("button");
    retry.className = "linkish";
    retry.textContent = "↻";
    retry.title = "Повторить без сохранённых cookies";
    retry.addEventListener("click", async () => {
      const next = await send(MSG.COMPANION_RETRY, { id: job.id });
      await refreshJobs();
      pollJob(next.id);
    });
    actions.append(retry);
  }
  row.append(copy, actions);
  return row;
}

async function refreshJobs() {
  if (!companionOnline) return;
  try {
    const result = await send(MSG.COMPANION_JOBS, { limit: 12 });
    els.jobs.replaceChildren();
    if (!result.jobs?.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Здесь появятся загруженные файлы";
      els.jobs.append(empty);
      return;
    }
    for (const job of result.jobs) els.jobs.append(renderJob(job));
    const active = result.jobs.find((job) =>
      ["queued", "starting", "downloading", "processing"].includes(job.status)
    );
    if (active && !currentJobId) pollJob(active.id);
  } catch {
    // Health card already communicates the offline state.
  }
}

els.btnBest.addEventListener("click", () => startDownload());
els.btnAudio.addEventListener("click", () => startDownload({ audioOnly: true }));
els.btnInfo.addEventListener("click", () => findFormats());
els.btnCancel.addEventListener("click", async () => {
  if (!currentJobId) return;
  await send(MSG.COMPANION_CANCEL, { id: currentJobId });
  els.progressText.textContent = "Отменяю загрузку…";
  els.progressState.textContent = "Отмена";
});
$("btnRefreshJobs").addEventListener("click", refreshJobs);
$("btnClearHistory").addEventListener("click", async () => {
  await send(MSG.CLEAR_HISTORY);
  await refreshJobs();
});
$("btnOpenDownloads").addEventListener("click", () =>
  send(MSG.OPEN_DOWNLOADS).catch(showError)
);
$("btnPickFolder").addEventListener("click", async () => {
  try {
    const result = await send(MSG.PICK_FOLDER);
    if (result?.downloadDir) {
      els.downloadDirPath.textContent = result.downloadDir;
      els.saveModeInput.value = "fixed";
      await send(MSG.SAVE_SETTINGS, { saveMode: "fixed" });
    }
  } catch (error) {
    showError(error);
  }
});
$("btnPageAccess").addEventListener("click", async () => {
  try {
    const granted = await chrome.permissions.request({ origins: FAB_ORIGINS });
    if (granted) {
      els.fabInput.checked = true;
      await send(MSG.SAVE_SETTINGS, { showPageButton: true });
      setHint("Быстрые кнопки включены");
    } else {
      setHint("Доступ к сайтам не выдан");
    }
  } catch (error) {
    showError(error);
  }
});
$("btnResetFab").addEventListener("click", async () => {
  await chrome.storage.local.remove(["fabLeft", "fabTop"]);
  setHint("Позиция кнопки сброшена");
});
$("btnSaveSettings").addEventListener("click", () => saveSettings().catch(showError));
$("btnUpdateEngine").addEventListener("click", async () => {
  setHint("Обновляю yt-dlp…");
  try {
    const result = await send(MSG.UPDATE_ENGINE);
    if (!result?.ok) throw new Error(result?.error || "Обновление недоступно");
    setHint(result.message || "yt-dlp обновлён");
    await refreshHealth();
  } catch (error) {
    showError(error);
  }
});
for (const id of ["btnOpenSetup", "btnOpenSetupTop"]) {
  $(id).addEventListener("click", () => send(MSG.OPEN_SETUP).catch(showError));
}

(async function init() {
  const manifest = chrome.runtime.getManifest();
  $("version").textContent = manifest.version_name || manifest.version;
  showError();
  const settings = await loadSettings();
  await refreshTab();
  const health = await refreshHealth();
  await refreshJobs();
  if (health && settings.autoFetchFormats !== false && /^https?:\/\//i.test(currentUrl)) {
    await findFormats({ silent: true });
  } else if (health) {
    setHint("Можно скачать сразу или выбрать качество вручную");
  }
})().catch(showError);
