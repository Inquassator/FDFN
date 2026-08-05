import { MSG } from "../shared/constants.js";

const $ = (id) => document.getElementById(id);

const els = {
  companionStatus: $("companionStatus"),
  pageTitle: $("pageTitle"),
  pageUrl: $("pageUrl"),
  autoHint: $("autoHint"),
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
  progressFill: $("progressFill"),
  progressDetail: $("progressDetail"),
  errorBox: $("errorBox"),
  portInput: $("portInput"),
  tokenInput: $("tokenInput"),
  cookiesInput: $("cookiesInput"),
  fabInput: $("fabInput"),
  autoFetchInput: $("autoFetchInput"),
  saveModeInput: $("saveModeInput"),
  btnSaveSettings: $("btnSaveSettings"),
  version: $("version"),
};

let currentUrl = "";
let pollTimer = null;
let settingsCache = null;

function showError(msg) {
  if (!msg) {
    els.errorBox.classList.add("hidden");
    els.errorBox.textContent = "";
    return;
  }
  els.errorBox.textContent = msg;
  els.errorBox.classList.remove("hidden");
}

function setBusy(busy) {
  els.btnInfo.disabled = busy;
  els.btnBest.disabled = busy;
  els.btnAudio.disabled = busy;
}

function setHint(text) {
  if (!els.autoHint) return;
  if (!text) {
    els.autoHint.classList.add("hidden");
    els.autoHint.textContent = "";
    return;
  }
  els.autoHint.classList.remove("hidden");
  els.autoHint.textContent = text;
}

async function send(type, payload) {
  const res = await chrome.runtime.sendMessage({ type, payload });
  if (!res?.ok) {
    const err = new Error(res?.error || "Ошибка");
    err.code = res?.code;
    throw err;
  }
  return res.result;
}

function formatBytes(n) {
  if (n == null || n < 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function formatLabel(f) {
  const parts = [];
  if (f.height) parts.push(`${f.height}p`);
  if (f.ext) parts.push(f.ext);
  if (f.vcodec && f.vcodec !== "none") parts.push("video");
  if (f.acodec && f.acodec !== "none") parts.push("audio");
  if (f.abr) parts.push(`${Math.round(f.abr)}kbps`);
  if (f.filesize || f.filesize_approx) {
    parts.push(formatBytes(f.filesize || f.filesize_approx));
  }
  return parts.join(" · ") || f.format_id;
}

function isHttpUrl(url) {
  return /^https?:\/\//i.test(url || "");
}

async function resolveTabUrl(tab) {
  // Instagram Reels: address bar can lag; content script knows the visible reel
  if (!tab?.id) return tab?.url || "";
  try {
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "GET_RESOLVED_URL",
    });
    if (res?.url) return res.url;
  } catch {
    /* no content script on this page */
  }
  return tab.url || "";
}

async function refreshTab() {
  const tab = await send(MSG.GET_ACTIVE_TAB);
  currentUrl = (await resolveTabUrl(tab)) || tab?.url || "";
  els.pageTitle.textContent = tab?.title || "—";
  els.pageUrl.textContent = currentUrl || "—";
  return tab;
}

async function refreshHealth() {
  try {
    const health = await send(MSG.COMPANION_HEALTH);
    els.companionStatus.textContent = `● online${
      health.yt_dlp_version ? ` · yt-dlp ${health.yt_dlp_version}` : ""
    }`;
    els.companionStatus.classList.remove("offline");
    els.companionStatus.classList.add("online");
    return true;
  } catch {
    els.companionStatus.textContent = "● offline";
    els.companionStatus.classList.remove("online");
    els.companionStatus.classList.add("offline");
    return false;
  }
}

async function refreshDownloadDir() {
  const box = document.getElementById("downloadDirPath");
  if (!box) return;
  try {
    const info = await send(MSG.GET_DOWNLOAD_DIR);
    if (info?.online && info.download_dir) {
      box.textContent = info.download_dir;
      box.title = info.download_dir;
    } else {
      box.textContent = "Companion offline — запусти start-companion.bat";
    }
  } catch {
    box.textContent = "Companion offline";
  }
}

async function loadSettings() {
  const s = await send(MSG.GET_SETTINGS);
  settingsCache = s;
  els.portInput.value = s.companionPort;
  els.tokenInput.value = s.companionToken;
  els.cookiesInput.checked = Boolean(s.sendCookies);
  els.fabInput.checked = s.showPageButton !== false;
  els.autoFetchInput.checked = s.autoFetchFormats !== false;
  if (els.saveModeInput) {
    els.saveModeInput.value = s.saveMode === "ask" ? "ask" : "fixed";
  }
  await refreshDownloadDir();
  return s;
}

async function saveSettings() {
  showError("");
  settingsCache = await send(MSG.SAVE_SETTINGS, {
    companionPort: Number(els.portInput.value) || 8765,
    companionToken: els.tokenInput.value.trim(),
    sendCookies: els.cookiesInput.checked,
    showPageButton: els.fabInput.checked,
    autoFetchFormats: els.autoFetchInput.checked,
    saveMode: els.saveModeInput?.value === "fixed" ? "fixed" : "ask",
  });
  await refreshHealth();
  setHint("Настройки сохранены");
  setTimeout(() => setHint(""), 1500);
}

function renderFormats(info) {
  els.meta.classList.remove("hidden");
  els.videoTitle.textContent = info.title || "Без названия";
  const bits = [];
  if (info.extractor) bits.push(info.extractor);
  if (info.duration) bits.push(`${Math.round(info.duration)} c`);
  if (info.uploader) bits.push(info.uploader);
  els.videoMeta.textContent = bits.join(" · ");

  els.formats.innerHTML = "";
  const list = info.formats || [];
  if (!list.length) {
    els.formatsSection.classList.add("hidden");
    setHint("Форматы не найдены — можно жать «Скачать best»");
    return;
  }

  els.formatsSection.classList.remove("hidden");
  setHint("");
  const preferred = list.filter((f) => f.format_id).slice(0, 40);

  for (const f of preferred) {
    const row = document.createElement("div");
    row.className = "format-item";
    row.innerHTML = `
      <div class="format-meta">
        <div>${formatLabel(f)}</div>
        <div class="format-id">${f.format_id}${
      f.format_note ? " · " + f.format_note : ""
    }</div>
      </div>
    `;
    const btn = document.createElement("button");
    btn.className = "btn mini secondary";
    btn.type = "button";
    btn.textContent = "↓";
    btn.title = "Скачать этот формат";
    btn.addEventListener("click", () => startDownload({ formatId: f.format_id }));
    row.appendChild(btn);
    els.formats.appendChild(row);
  }
}

async function findFormats({ silent = false } = {}) {
  showError("");
  if (!silent) {
    els.formatsSection.classList.add("hidden");
    els.meta.classList.add("hidden");
  }
  setBusy(true);
  setHint("Ищу форматы…");
  try {
    const online = await refreshHealth();
    if (!online) {
      throw new Error(
        "Companion offline. Запустите companion\\start-companion.bat"
      );
    }
    if (!isHttpUrl(currentUrl)) {
      setHint("Открой страницу с видео (http/https)");
      return;
    }
    const info = await send(MSG.COMPANION_INFO, { url: currentUrl });
    renderFormats(info);
    els.btnBest.disabled = false;
    els.btnAudio.disabled = false;
  } catch (err) {
    if (!silent) showError(err.message || String(err));
    else setHint(err.message || String(err));
    // Still allow download attempt if companion is up
    const online = els.companionStatus.classList.contains("online");
    els.btnBest.disabled = !online;
    els.btnAudio.disabled = !online;
  } finally {
    setBusy(false);
  }
}

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function pollJob(id) {
  stopPoll();
  els.progressSection.classList.remove("hidden");
  pollTimer = setInterval(async () => {
    try {
      const job = await send(MSG.COMPANION_JOB, { id });
      const pct = Math.max(0, Math.min(100, Number(job.percent) || 0));
      els.progressFill.style.width = `${pct}%`;
      els.progressText.textContent = `${job.status || "…"} · ${pct.toFixed(1)}%`;
      els.progressDetail.textContent =
        job.filename || job.error || job.message || "";

      if (job.status === "finished") {
        stopPoll();
        setBusy(false);
        els.progressText.textContent = "Готово";
        els.progressFill.style.width = "100%";
        try {
          const delivered = await send(MSG.DELIVER_FILE, job);
          els.progressDetail.textContent =
            delivered?.message ||
            (job.filename ? `Сохранено: ${job.filename}` : "Готово");
        } catch (deliverErr) {
          els.progressDetail.textContent = job.filename
            ? `Файл: ${job.filename} (диалог: ${deliverErr.message})`
            : deliverErr.message;
        }
      }
      if (job.status === "error") {
        stopPoll();
        setBusy(false);
        showError(job.error || "Ошибка загрузки");
      }
    } catch (err) {
      stopPoll();
      setBusy(false);
      showError(err.message || String(err));
    }
  }, 800);
}

async function startDownload({ formatId = null, audioOnly = false } = {}) {
  showError("");
  setBusy(true);
  els.progressSection.classList.remove("hidden");
  els.progressFill.style.width = "0%";
  els.progressText.textContent = "Запуск…";
  els.progressDetail.textContent = "";
  try {
    const job = await send(MSG.COMPANION_DOWNLOAD, {
      url: currentUrl,
      formatId,
      audioOnly,
    });
    if (!job?.id) throw new Error("Companion не вернул id задачи");
    await pollJob(job.id);
  } catch (err) {
    setBusy(false);
    showError(err.message || String(err));
  }
}

els.btnInfo.addEventListener("click", () => findFormats({ silent: false }));
els.btnBest.addEventListener("click", () => startDownload({}));
els.btnAudio.addEventListener("click", () =>
  startDownload({ audioOnly: true })
);
els.btnSaveSettings.addEventListener("click", saveSettings);

const btnResetFab = document.getElementById("btnResetFab");
if (btnResetFab) {
  btnResetFab.addEventListener("click", async () => {
    await chrome.storage.local.remove(["fabLeft", "fabTop"]);
    setHint("Позиция кнопки сброшена — обнови вкладку IG");
  });
}

const btnPickFolder = document.getElementById("btnPickFolder");
if (btnPickFolder) {
  btnPickFolder.addEventListener("click", async () => {
    showError("");
    setHint("Открой диалог папки (окно companion)…");
    try {
      const res = await send(MSG.PICK_FOLDER);
      if (res?.cancelled) {
        setHint("Выбор папки отменён");
        return;
      }
      if (res?.download_dir) {
        document.getElementById("downloadDirPath").textContent =
          res.download_dir;
        // Remember fixed mode when user picks a folder
        await send(MSG.SAVE_SETTINGS, { saveMode: "fixed" });
        if (els.saveModeInput) els.saveModeInput.value = "fixed";
        setHint("Папка сохранена — качаем сюда");
      } else {
        setHint(res?.error || "Не удалось выбрать папку");
      }
    } catch (err) {
      showError(
        err.message ||
          "Companion offline. Запусти start-companion.bat и выбери папку снова."
      );
    }
  });
}

const btnProvision = document.getElementById("btnProvision");
if (btnProvision) {
  btnProvision.addEventListener("click", async () => {
    showError("");
    setHint("Скачиваю companion + yt-dlp в Загрузки\\FDFN-companion…");
    try {
      const res = await send(MSG.PROVISION_SETUP, { includeYtDlp: true });
      setHint(
        res?.folder
          ? `Готово: ${res.folder} — открой «Мастер установки»`
          : "Файлы отправлены в загрузки"
      );
    } catch (err) {
      showError(err.message || String(err));
    }
  });
}

const btnOpenSetup = document.getElementById("btnOpenSetup");
if (btnOpenSetup) {
  btnOpenSetup.addEventListener("click", async () => {
    try {
      await send(MSG.OPEN_SETUP);
    } catch (err) {
      showError(err.message || String(err));
    }
  });
}

const btnEnsure = document.getElementById("btnEnsure");
if (btnEnsure) {
  btnEnsure.addEventListener("click", async () => {
    showError("");
    setHint("Стартую companion…");
    try {
      const res = await send(MSG.ENSURE_COMPANION);
      if (res?.ok) {
        setHint(`Companion: ${res.status || "online"}`);
        await refreshHealth();
        await refreshDownloadDir();
      } else if (res?.needSetup) {
        showError("Сначала мастер установки → install-native-host.bat");
        await send(MSG.OPEN_SETUP);
      } else {
        showError(res?.error || "Не удалось запустить");
      }
    } catch (err) {
      showError(err.message || String(err));
    }
  });
}

(async function init() {
  try {
    els.version.textContent =
      chrome.runtime.getManifest()?.version || "0.4.0";
    const s = await loadSettings();
    await refreshTab();

    // Wake companion when popup opens (extension "session" start)
    try {
      const wake = await send(MSG.ENSURE_COMPANION);
      if (!wake?.ok && wake?.needSetup) {
        setHint("Нужен мост: Настройки → Мастер установки (один раз)");
      }
    } catch {
      /* ignore */
    }

    const online = await refreshHealth();

    if (!online) {
      setHint(
        "Companion offline — «Запустить companion» или мастер установки"
      );
      return;
    }

    // Best / audio available immediately without waiting for format list
    if (isHttpUrl(currentUrl)) {
      els.btnBest.disabled = false;
      els.btnAudio.disabled = false;
    }

    if (s.autoFetchFormats !== false && isHttpUrl(currentUrl)) {
      await findFormats({ silent: true });
    } else {
      setHint("Жми «Скачать best» или включи авто-поиск в настройках");
    }
  } catch (err) {
    showError(err.message || String(err));
  }
})();
