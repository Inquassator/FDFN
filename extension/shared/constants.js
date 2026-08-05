/** Shared defaults for FDFN extension */

export const DEFAULT_SETTINGS = {
  companionPort: 8765,
  companionToken: "fdfn-dev-token-change-me",
  sendCookies: true,
  preferAudio: false,
  showPageButton: true,
  autoFetchFormats: true,
  // floating button position (px); null = default right side
  fabLeft: null,
  fabTop: null,
  /**
   * ask  — после скачивания открыть «Сохранить как…» (проводник)
   * fixed — всегда в выбранную папку companion, без диалога
   */
  saveMode: "fixed",
  setupProvisioned: false,
  nativeHostReady: false,
};

export const MSG = {
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS",
  GET_ACTIVE_TAB: "GET_ACTIVE_TAB",
  COMPANION_HEALTH: "COMPANION_HEALTH",
  COMPANION_INFO: "COMPANION_INFO",
  COMPANION_DOWNLOAD: "COMPANION_DOWNLOAD",
  COMPANION_JOB: "COMPANION_JOB",
  GET_PAGE_MEDIA: "GET_PAGE_MEDIA",
  QUICK_DOWNLOAD: "QUICK_DOWNLOAD",
  DELIVER_FILE: "DELIVER_FILE",
  PICK_FOLDER: "PICK_FOLDER",
  GET_DOWNLOAD_DIR: "GET_DOWNLOAD_DIR",
  PROVISION_SETUP: "PROVISION_SETUP",
  ENSURE_COMPANION: "ENSURE_COMPANION",
  OPEN_SETUP: "OPEN_SETUP",
};

/** Must match com.fdfn.companion.json "name" and registry key */
export const NATIVE_HOST = "com.fdfn.companion";

/** Hosts where the floating download button is shown */
export const FAB_HOST_RE =
  /(^|\.)(instagram\.com|youtube\.com|youtu\.be|tiktok\.com|vk\.com|vk\.ru|x\.com|twitter\.com|vimeo\.com|reddit\.com)$/i;

export const SOCIAL_COOKIE_HOST_RE =
  /(^|\.)(instagram\.com|cdninstagram\.com|tiktok\.com|facebook\.com|threads\.net|x\.com|twitter\.com)$/i;
