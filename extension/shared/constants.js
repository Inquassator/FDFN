/** Shared constants for the FDFN MV3 extension. */

export const DEFAULT_SETTINGS = {
  cookieMode: "off", // off | social | current
  showPageButton: true,
  autoFetchFormats: true,
  saveMode: "fixed", // fixed | ask
  fabLeft: null,
  fabTop: null,
  onboardingComplete: false,
};

export const MSG = {
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS",
  GET_ACTIVE_TAB: "GET_ACTIVE_TAB",
  COMPANION_HEALTH: "COMPANION_HEALTH",
  COMPANION_INFO: "COMPANION_INFO",
  COMPANION_DOWNLOAD: "COMPANION_DOWNLOAD",
  COMPANION_JOB: "COMPANION_JOB",
  COMPANION_JOBS: "COMPANION_JOBS",
  COMPANION_CANCEL: "COMPANION_CANCEL",
  COMPANION_RETRY: "COMPANION_RETRY",
  CLEAR_HISTORY: "CLEAR_HISTORY",
  QUICK_DOWNLOAD: "QUICK_DOWNLOAD",
  PICK_FOLDER: "PICK_FOLDER",
  OPEN_DOWNLOADS: "OPEN_DOWNLOADS",
  UPDATE_ENGINE: "UPDATE_ENGINE",
  REQUEST_PAGE_ACCESS: "REQUEST_PAGE_ACCESS",
  SYNC_PAGE_BUTTON: "SYNC_PAGE_BUTTON",
  OPEN_SETUP: "OPEN_SETUP",
};

export const NATIVE_HOST = "com.fdfn.companion";
export const PROTOCOL_VERSION = 1;
export const EXTENSION_ID = "ceaoelobapgnjjghgfahidbnjldnandh";
export const PROJECT_URL = "https://github.com/Inquassator/FDFN";
export const RELEASES_URL = `${PROJECT_URL}/releases/latest`;

export const FAB_ORIGINS = [
  "*://*.instagram.com/*",
  "*://*.youtube.com/*",
  "*://youtu.be/*",
  "*://*.tiktok.com/*",
  "*://*.vk.com/*",
  "*://*.vk.ru/*",
  "*://*.x.com/*",
  "*://*.twitter.com/*",
  "*://*.vimeo.com/*",
  "*://*.reddit.com/*"
];

export const COOKIE_SOCIAL_ORIGINS = [
  "https://*.instagram.com/*",
  "https://*.facebook.com/*",
  "https://*.threads.net/*",
  "https://*.tiktok.com/*",
  "https://*.x.com/*",
  "https://*.twitter.com/*"
];

export const FAB_HOST_RE =
  /(^|\.)(instagram\.com|youtube\.com|youtu\.be|tiktok\.com|vk\.com|vk\.ru|x\.com|twitter\.com|vimeo\.com|reddit\.com)$/i;

export const SOCIAL_COOKIE_HOST_RE =
  /(^|\.)(instagram\.com|facebook\.com|threads\.net|tiktok\.com|x\.com|twitter\.com)$/i;
