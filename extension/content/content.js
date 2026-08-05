/**
 * FDFN content script:
 * - Floating download button (draggable) on major platforms
 * - Instagram Reels: resolve CURRENT reel from DOM (scroll-safe)
 */

const MSG = {
  QUICK_DOWNLOAD: "QUICK_DOWNLOAD",
  COMPANION_JOB: "COMPANION_JOB",
  GET_SETTINGS: "GET_SETTINGS",
};

const FAB_HOST_RE =
  /(^|\.)(instagram\.com|youtube\.com|youtu\.be|tiktok\.com|vk\.com|vk\.ru|x\.com|twitter\.com|vimeo\.com|reddit\.com)$/i;

const ROOT_ID = "fdfn-root";
let pollTimer = null;
let toastTimer = null;
let lastResolvedKey = "";
let trackTimer = null;
let historyHooked = false;
let dragState = null;
let dragMoved = false;
let trackDebounce = null;

function hostMatches() {
  try {
    return FAB_HOST_RE.test(location.hostname);
  } catch {
    return false;
  }
}

function isInstagram() {
  return /(^|\.)instagram\.com$/i.test(location.hostname);
}

function isYouTube() {
  return /(^|\.)(youtube\.com|youtu\.be)$/i.test(location.hostname);
}

function isTikTok() {
  return /(^|\.)tiktok\.com$/i.test(location.hostname);
}

function shortcodeFromPath(pathname) {
  const m = pathname.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
  return m ? m[1] : null;
}

function shortcodeFromHref(href) {
  if (!href) return null;
  try {
    const u = new URL(href, location.origin);
    if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null;
    return shortcodeFromPath(u.pathname);
  } catch {
    const m = String(href).match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i);
    return m ? m[1] : null;
  }
}

function getPrimaryVideo() {
  const videos = [...document.querySelectorAll("video")];
  if (!videos.length) return null;

  const vh = window.innerHeight || 1;
  const centerY = vh / 2;
  let best = null;
  let bestScore = -Infinity;

  for (const v of videos) {
    const r = v.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) continue;
    if (r.bottom < 40 || r.top > vh - 40) continue;

    const mid = (r.top + r.bottom) / 2;
    const dist = Math.abs(mid - centerY);
    const visible =
      Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0)) /
      Math.max(r.height, 1);
    const playing = !v.paused && !v.ended && v.readyState >= 2;
    const score = (playing ? 50000 : 0) + visible * 2000 - dist;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

function findShortcodeNear(el) {
  if (!el) return null;

  let node = el;
  for (let depth = 0; depth < 16 && node; depth++) {
    if (node.getAttribute) {
      for (const attr of ["href", "data-id", "data-media-id"]) {
        const val = node.getAttribute(attr);
        const sc = shortcodeFromHref(val);
        if (sc) return sc;
      }
    }

    if (node.querySelectorAll) {
      const links = node.querySelectorAll(
        'a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]'
      );
      for (const a of links) {
        const sc = shortcodeFromHref(a.getAttribute("href"));
        if (sc) return sc;
      }
    }
    node = node.parentElement;
  }

  const root =
    el.closest("article, section, main, div[role='presentation']") ||
    el.parentElement;
  if (root?.querySelectorAll) {
    const links = root.querySelectorAll(
      'a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]'
    );
    for (const a of links) {
      const sc = shortcodeFromHref(a.getAttribute("href"));
      if (sc) return sc;
    }
  }
  return null;
}

function igShortcodeFromPage() {
  const fromLoc = shortcodeFromPath(location.pathname);
  if (fromLoc) return fromLoc;

  const canon = document.querySelector('link[rel="canonical"]')?.href;
  const fromCanon = shortcodeFromHref(canon);
  if (fromCanon) return fromCanon;

  const og = document.querySelector('meta[property="og:url"]')?.content;
  const fromOg = shortcodeFromHref(og);
  if (fromOg) return fromOg;

  const video = getPrimaryVideo();
  const near = findShortcodeNear(video);
  if (near) return near;

  if (video) {
    const all = document.querySelectorAll(
      'a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]'
    );
    const vRect = video.getBoundingClientRect();
    let best = null;
    let bestDist = Infinity;
    for (const a of all) {
      const sc = shortcodeFromHref(a.getAttribute("href"));
      if (!sc) continue;
      const r = a.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const dist =
        Math.abs((r.top + r.bottom) / 2 - (vRect.top + vRect.bottom) / 2) +
        Math.abs((r.left + r.right) / 2 - (vRect.left + vRect.right) / 2);
      if (dist < bestDist) {
        bestDist = dist;
        best = sc;
      }
    }
    if (best) return best;
  }

  return null;
}

function resolveDownloadUrl() {
  if (isInstagram()) {
    const sc = igShortcodeFromPage();
    if (sc) return `https://www.instagram.com/reel/${sc}/`;
    return location.href.split("?")[0];
  }

  if (isYouTube()) {
    try {
      const u = new URL(location.href);
      if (u.hostname.includes("youtu.be")) {
        const id = u.pathname.replace(/^\//, "").split("/")[0];
        if (id) return `https://www.youtube.com/watch?v=${id}`;
      }
      const shorts = u.pathname.match(/\/shorts\/([A-Za-z0-9_-]+)/);
      if (shorts) return `https://www.youtube.com/shorts/${shorts[1]}`;
      const v = u.searchParams.get("v");
      if (v) return `https://www.youtube.com/watch?v=${v}`;
    } catch {
      /* ignore */
    }
    return location.href;
  }

  if (isTikTok()) {
    const m = location.pathname.match(/(@[\w.-]+\/video\/\d+)/);
    if (m) return `https://www.tiktok.com/${m[1]}`;
    const video = getPrimaryVideo();
    const root = video?.closest("article, div") || document;
    const a = root.querySelector?.('a[href*="/video/"]');
    if (a?.href) return a.href.split("?")[0];
    return location.href.split("?")[0];
  }

  return location.href.split("#")[0];
}

function resolveKey(url) {
  if (isInstagram()) {
    return shortcodeFromHref(url) || shortcodeFromPath(location.pathname) || url;
  }
  return url;
}

function isMediaPageUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    const h = u.hostname;
    const p = u.pathname;

    if (/(^|\.)instagram\.com$/i.test(h)) {
      return (
        /\/(reel|reels|p|tv)\//i.test(p) ||
        /\/stories\//i.test(p) ||
        Boolean(igShortcodeFromPage()) ||
        p === "/" ||
        /^\/[^/]+\/?$/.test(p)
      );
    }
    if (/(^|\.)youtube\.com$/i.test(h)) {
      return (
        p.startsWith("/watch") ||
        p.startsWith("/shorts/") ||
        p.startsWith("/live/") ||
        p.startsWith("/embed/")
      );
    }
    if (/(^|\.)youtu\.be$/i.test(h)) return p.length > 1;
    if (/(^|\.)tiktok\.com$/i.test(h)) {
      return /@.+\/video\//i.test(p) || p.includes("/video/") || p === "/";
    }
    return true;
  } catch {
    return false;
  }
}

function send(type, payload) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ type, payload }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!res?.ok) {
          reject(new Error(res?.error || "Ошибка FDFN"));
          return;
        }
        resolve(res.result);
      });
    } catch (err) {
      reject(err);
    }
  });
}

function iconDownload() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/></svg>`;
}

function iconAudio() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
}

function animateQueuedDownload(audioOnly) {
  const source = document.getElementById(audioOnly ? "fdfn-audio" : "fdfn-dl");
  if (!source || !document.documentElement) return;

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const target = document.createElement("div");
  target.className = "fdfn-queue-target";
  target.setAttribute("aria-hidden", "true");
  target.innerHTML = iconDownload();
  document.documentElement.appendChild(target);

  if (reducedMotion || typeof target.animate !== "function") {
    target.classList.add("fdfn-landed");
    setTimeout(() => target.remove(), 900);
    return;
  }

  const sourceRect = source.getBoundingClientRect();
  const flight = document.createElement("div");
  flight.className = "fdfn-download-flight";
  flight.setAttribute("aria-hidden", "true");
  flight.innerHTML = `
    <span class="fdfn-download-flight__icon">${audioOnly ? iconAudio() : iconDownload()}</span>
    <span>${audioOnly ? "Аудио" : "Видео"}</span>
  `;
  flight.style.left = `${sourceRect.left + sourceRect.width / 2}px`;
  flight.style.top = `${sourceRect.top + sourceRect.height / 2}px`;
  document.documentElement.appendChild(flight);

  const targetRect = target.getBoundingClientRect();
  const deltaX = targetRect.left + targetRect.width / 2 - (sourceRect.left + sourceRect.width / 2);
  const deltaY = targetRect.top + targetRect.height / 2 - (sourceRect.top + sourceRect.height / 2);
  const midwayX = deltaX * 0.56;
  const midwayY = deltaY * 0.32 - 28;

  const flightAnimation = flight.animate(
    [
      { transform: "translate(-50%, -50%) scale(.72)", opacity: 0 },
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1, offset: 0.14 },
      {
        transform: `translate(calc(-50% + ${midwayX}px), calc(-50% + ${midwayY}px)) scale(.88)`,
        opacity: 1,
        offset: 0.58,
      },
      {
        transform: `translate(calc(-50% + ${deltaX}px), calc(-50% + ${deltaY}px)) scale(.3)`,
        opacity: 0.15,
      },
    ],
    { duration: 720, easing: "cubic-bezier(.2,.75,.2,1)", fill: "forwards" }
  );

  flightAnimation.finished
    .catch(() => {})
    .finally(() => {
      flight.remove();
      target.classList.add("fdfn-landed");
      setTimeout(() => target.remove(), 900);
    });
}

function friendlyErr(msg) {
  const s = String(msg || "");
  if (/empty media response|logged-in|cookiefile|login required/i.test(s)) {
    return "Нужна сессия сайта — включите cookies в настройках FDFN";
  }
  if (/Companion.*не установлен|native messaging host/i.test(s)) {
    return "Установите FDFN Companion через мастер настройки";
  }
  if (/Выбор папки отменён/i.test(s)) return "Сохранение отменено";
  return s.length > 120 ? s.slice(0, 117) + "…" : s;
}

/* ---------------- position / drag ---------------- */

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function applyFabPosition(left, top) {
  const root = document.getElementById(ROOT_ID);
  if (!root) return;

  if (left == null || top == null || Number.isNaN(left) || Number.isNaN(top)) {
    root.classList.remove("fdfn-placed");
    root.style.left = "";
    root.style.top = "";
    root.style.right = "";
    root.style.transform = "";
    return;
  }

  const rect = root.getBoundingClientRect();
  const w = rect.width || 56;
  const h = rect.height || 120;
  const x = clamp(left, 4, window.innerWidth - w - 4);
  const y = clamp(top, 4, window.innerHeight - h - 4);

  root.classList.add("fdfn-placed");
  root.style.right = "auto";
  root.style.transform = "none";
  root.style.left = `${x}px`;
  root.style.top = `${y}px`;
}

async function loadFabPosition() {
  try {
    const data = await chrome.storage.local.get(["fabLeft", "fabTop"]);
    if (data.fabLeft != null && data.fabTop != null) {
      applyFabPosition(Number(data.fabLeft), Number(data.fabTop));
    }
  } catch {
    /* ignore */
  }
}

function saveFabPosition(left, top) {
  try {
    chrome.storage.local.set({ fabLeft: left, fabTop: top });
  } catch {
    /* ignore */
  }
}

function setupDrag(root) {
  const chip = root.querySelector("#fdfn-chip");
  if (!chip || chip.dataset.dragBound) return;
  chip.dataset.dragBound = "1";
  chip.title = "Перетащи, чтобы переместить кнопки";

  const onPointerDown = (e) => {
    if (e.button != null && e.button !== 0) return;
    const rect = root.getBoundingClientRect();
    dragState = {
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      pointerId: e.pointerId,
    };
    dragMoved = false;
    try {
      chip.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const onPointerMove = (e) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
    if (!dragMoved) return;

    root.classList.add("fdfn-dragging");
    applyFabPosition(dragState.origLeft + dx, dragState.origTop + dy);
    e.preventDefault();
  };

  const onPointerUp = (e) => {
    if (!dragState) return;
    const wasDrag = dragMoved;
    if (wasDrag) {
      const rect = root.getBoundingClientRect();
      applyFabPosition(rect.left, rect.top);
      saveFabPosition(rect.left, rect.top);
    }
    root.classList.remove("fdfn-dragging");
    try {
      chip.releasePointerCapture(dragState.pointerId);
    } catch {
      /* ignore */
    }
    dragState = null;
    // prevent click-after-drag
    if (wasDrag) {
      e.preventDefault();
      e.stopPropagation();
      setTimeout(() => {
        dragMoved = false;
      }, 0);
    }
  };

  chip.addEventListener("pointerdown", onPointerDown);
  chip.addEventListener("pointermove", onPointerMove);
  chip.addEventListener("pointerup", onPointerUp);
  chip.addEventListener("pointercancel", onPointerUp);

  // Double-click chip = reset position
  chip.addEventListener("dblclick", (e) => {
    e.preventDefault();
    e.stopPropagation();
    applyFabPosition(null, null);
    try {
      chrome.storage.local.remove(["fabLeft", "fabTop"]);
    } catch {
      /* ignore */
    }
    showToast("Позиция сброшена", "ok");
  });
}

function ensureRoot() {
  let root = document.getElementById(ROOT_ID);
  if (root) return root;

  root = document.createElement("div");
  root.id = ROOT_ID;
  // Panel keeps button geometry fixed; toast is position:absolute and never reflows.
  root.innerHTML = `
    <div class="fdfn-panel">
      <div class="fdfn-toast" id="fdfn-toast" role="status"></div>
      <div class="fdfn-chip" id="fdfn-chip" title="Перетащи · текущий ролик"></div>
      <div class="fdfn-stack">
        <button type="button" class="fdfn-btn" id="fdfn-dl" data-label="Скачать видео" aria-label="FDFN: скачать видео в лучшем качестве" title="FDFN: скачать видео">${iconDownload()}</button>
        <button type="button" class="fdfn-btn secondary" id="fdfn-audio" data-label="Только аудио" aria-label="FDFN: скачать только аудио" title="FDFN: только аудио">${iconAudio()}</button>
      </div>
    </div>
  `;
  (document.documentElement || document.body).appendChild(root);

  root.querySelector("#fdfn-dl").addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragMoved) return;
    quickDownload(false);
  });
  root.querySelector("#fdfn-audio").addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragMoved) return;
    quickDownload(true);
  });

  setupDrag(root);
  loadFabPosition();
  return root;
}

function setButtonsBusy(busy) {
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  root.classList.toggle("fdfn-busy", Boolean(busy));
  root.querySelectorAll("button").forEach((b) => {
    b.disabled = busy;
  });
}

function showToast(text, kind = "busy") {
  const el = document.getElementById("fdfn-toast");
  if (!el) return;
  el.textContent = text;
  el.className = `fdfn-toast show ${kind}`;
  if (toastTimer) clearTimeout(toastTimer);
  if (kind === "ok" || kind === "err") {
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 5000);
  }
}

function updateChip(url) {
  const chip = document.getElementById("fdfn-chip");
  const dl = document.getElementById("fdfn-dl");
  if (!chip) return;

  // Narrow chip under buttons — short label only
  let label = "FDFN";
  if (isInstagram()) {
    const sc = shortcodeFromHref(url);
    label = sc ? sc.slice(0, 6) : "IG";
  } else if (isYouTube()) {
    label = "YT";
  } else if (isTikTok()) {
    label = "TT";
  }

  chip.textContent = label;
  chip.dataset.url = url || "";
  if (dl) dl.title = `FDFN: скачать\n${url}`;
}

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function pollJob(id) {
  stopPoll();
  pollTimer = setInterval(async () => {
    try {
      const job = await send(MSG.COMPANION_JOB, { id });
      const pct = Math.max(0, Math.min(100, Number(job.percent) || 0));
      if (job.status === "finished") {
        stopPoll();
        setButtonsBusy(false);
        const name =
          job.basename ||
          (job.filename ? job.filename.split(/[/\\]/).pop() : "файл");
        showToast(`Готово: ${name}`, "ok");
        return;
      }
      if (job.status === "error" || job.status === "cancelled") {
        stopPoll();
        setButtonsBusy(false);
        showToast(
          friendlyErr(job.error || job.message || "Загрузка остановлена"),
          "err"
        );
        return;
      }
      showToast(`Скачиваю… ${pct.toFixed(0)}%`, "busy");
    } catch (err) {
      stopPoll();
      setButtonsBusy(false);
      showToast(friendlyErr(err.message || String(err)), "err");
    }
  }, 700);
}

async function quickDownload(audioOnly) {
  const url = resolveDownloadUrl();
  updateChip(url);
  lastResolvedKey = resolveKey(url);

  if (!url || (!isMediaPageUrl(url) && !hostMatches())) {
    showToast("Не вижу текущий reel — прокрути ещё раз", "err");
    return;
  }

  if (
    isInstagram() &&
    !shortcodeFromHref(url) &&
    !shortcodeFromPath(location.pathname)
  ) {
    await new Promise((r) => setTimeout(r, 150));
    const retry = resolveDownloadUrl();
    updateChip(retry);
    if (!shortcodeFromHref(retry)) {
      showToast("Подожди кадр рилса и жми ↓ ещё раз", "err");
      return;
    }
    return quickDownloadResolved(retry, audioOnly);
  }

  return quickDownloadResolved(url, audioOnly);
}

async function quickDownloadResolved(url, audioOnly) {
  setButtonsBusy(true);
  const sc = shortcodeFromHref(url);
  showToast(
    audioOnly ? `Аудио… ${sc || ""}`.trim() : `Скачиваю… ${sc || ""}`.trim(),
    "busy"
  );
  try {
    const job = await send(MSG.QUICK_DOWNLOAD, {
      url,
      audioOnly,
    });
    if (!job?.id) throw new Error("Нет id задачи");
    animateQueuedDownload(audioOnly);
    showToast("Добавлено в очередь", "ok");
    await pollJob(job.id);
  } catch (err) {
    setButtonsBusy(false);
    showToast(friendlyErr(err.message || String(err)), "err");
  }
}

function updateIgClass() {
  const isIg = isInstagram();
  const isReel =
    /\/(reel|reels)\//i.test(location.pathname) || Boolean(igShortcodeFromPage());
  document.documentElement.classList.toggle("fdfn-ig-reels", isIg && isReel);
}

function trackCurrentMedia() {
  if (!hostMatches() || !document.getElementById(ROOT_ID)) return;
  if (dragState) return; // don't fight with drag

  const url = resolveDownloadUrl();
  const key = resolveKey(url);
  updateChip(url);
  updateIgClass();

  if (key && key !== lastResolvedKey) {
    lastResolvedKey = key;
    if (!pollTimer) {
      const sc = shortcodeFromHref(url);
      if (sc) {
        const chip = document.getElementById("fdfn-chip");
        if (chip) {
          chip.classList.add("flash");
          setTimeout(() => chip.classList.remove("flash"), 400);
        }
      }
    }
  }
}

function scheduleTrack(delay = 80) {
  if (trackDebounce) clearTimeout(trackDebounce);
  trackDebounce = setTimeout(() => {
    trackDebounce = null;
    trackCurrentMedia();
  }, delay);
}

function syncFabVisibility(enabled) {
  if (!enabled || !hostMatches()) {
    document.getElementById(ROOT_ID)?.remove();
    if (trackTimer) {
      clearInterval(trackTimer);
      trackTimer = null;
    }
    return;
  }
  ensureRoot();
  updateIgClass();
  trackCurrentMedia();
  if (!trackTimer) {
    trackTimer = setInterval(trackCurrentMedia, 1000);
  }
}

async function initFab() {
  if (!hostMatches()) return;
  let show = true;
  try {
    const settings = await send(MSG.GET_SETTINGS);
    show = settings?.showPageButton !== false;
  } catch {
    /* extension context may be missing briefly */
  }
  syncFabVisibility(show);
}

function hookSpaNavigation() {
  if (historyHooked) return;
  historyHooked = true;

  const notify = () => {
    scheduleTrack(0);
  };

  const wrap = (type) => {
    const orig = history[type];
    if (typeof orig !== "function") return;
    history[type] = function (...args) {
      const ret = orig.apply(this, args);
      notify();
      return ret;
    };
  };
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);

  window.addEventListener("scroll", () => scheduleTrack(80), {
    passive: true,
    capture: true,
  });
  document.addEventListener(
    "wheel",
    () => {
      scheduleTrack(100);
    },
    { passive: true, capture: true }
  );
  document.addEventListener(
    "touchend",
    () => {
      scheduleTrack(120);
    },
    { passive: true, capture: true }
  );

  document.addEventListener(
    "play",
    (e) => {
      if (e.target?.tagName === "VIDEO") scheduleTrack(0);
    },
    true
  );

  const mo = new MutationObserver(() => scheduleTrack(120));
  const startMo = () => {
    if (document.body) {
      mo.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "src"],
      });
    }
  };
  if (document.body) startMo();
  else document.addEventListener("DOMContentLoaded", startMo);

  try {
    if (window.navigation?.addEventListener) {
      window.navigation.addEventListener("navigate", () => {
        scheduleTrack(80);
      });
    }
  } catch {
    /* ignore */
  }

  window.addEventListener("resize", () => {
    const root = document.getElementById(ROOT_ID);
    if (!root?.classList.contains("fdfn-placed")) return;
    const rect = root.getBoundingClientRect();
    applyFabPosition(rect.left, rect.top);
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GET_RESOLVED_URL") {
    sendResponse({ url: resolveDownloadUrl() });
    return true;
  }
  return false;
});

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.showPageButton) {
    syncFabVisibility(changes.showPageButton.newValue !== false);
  }
  if (changes.fabLeft || changes.fabTop) {
    const left = changes.fabLeft?.newValue;
    const top = changes.fabTop?.newValue;
    if (left != null && top != null) applyFabPosition(Number(left), Number(top));
  }
});

initFab();
hookSpaNavigation();
