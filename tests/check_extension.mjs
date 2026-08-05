import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const manifest = JSON.parse(read("extension", "manifest.json"));
if (Number.parseInt(manifest.minimum_chrome_version, 10) < 102) {
  throw new Error("minimum_chrome_version must cover dynamic content script APIs");
}

const forbiddenRequired = new Set(["cookies", "tabs", "downloads"]);
for (const permission of manifest.permissions || []) {
  if (forbiddenRequired.has(permission)) {
    throw new Error(`Permission must be optional or removed: ${permission}`);
  }
}
if (manifest.host_permissions?.length) {
  throw new Error("Host access must not be required at install time");
}
if (manifest.content_scripts?.length) {
  throw new Error("Content scripts must be registered only after optional permission");
}
if (!manifest.optional_permissions?.includes("cookies")) {
  throw new Error("Cookies permission must remain opt-in");
}
if (!manifest.permissions?.includes("nativeMessaging")) {
  throw new Error("Native Messaging permission is required");
}
if (!manifest.key) throw new Error("Stable extension ID key is missing");

const keyBytes = Buffer.from(manifest.key, "base64");
const idBytes = crypto.createHash("sha256").update(keyBytes).digest().subarray(0, 16);
const extensionId = [...idBytes]
  .flatMap((byte) => [byte >> 4, byte & 0x0f])
  .map((nibble) => String.fromCharCode("a".charCodeAt(0) + nibble))
  .join("");

const constants = read("extension", "shared", "constants.js");
if (!constants.includes(`EXTENSION_ID = "${extensionId}"`)) {
  throw new Error(`constants.js does not match key-derived ID ${extensionId}`);
}
if (
  constants.includes('"*://') &&
  !manifest.optional_host_permissions?.includes("*://*/*")
) {
  throw new Error(
    "Wildcard-scheme runtime requests require *://*/* in optional_host_permissions"
  );
}
const nativeManifest = JSON.parse(read("installer", "com.fdfn.companion.json"));
if (!nativeManifest.allowed_origins?.includes(`chrome-extension://${extensionId}/`)) {
  throw new Error(`Native host does not allow key-derived ID ${extensionId}`);
}

for (const [scriptPath, htmlPath] of [
  [["extension", "popup", "popup.js"], ["extension", "popup", "popup.html"]],
  [["extension", "setup", "setup.js"], ["extension", "setup", "setup.html"]],
]) {
  const script = read(...scriptPath);
  const html = read(...htmlPath);
  for (const match of script.matchAll(/\$\("([A-Za-z0-9_-]+)"\)/g)) {
    if (!html.includes(`id="${match[1]}"`)) {
      throw new Error(`${scriptPath.join("/")} references missing #${match[1]}`);
    }
  }
}

for (const icon of Object.values(manifest.icons || {})) {
  if (!fs.existsSync(path.join(root, "extension", icon))) {
    throw new Error(`Missing extension icon: ${icon}`);
  }
}

const extensionSource = [
  read("extension", "background", "service-worker.js"),
  read("extension", "popup", "popup.js"),
  constants,
].join("\n");
for (const forbidden of ["127.0.0.1", "X-FDFN-Token", "fdfn-dev-token"]) {
  if (extensionSource.includes(forbidden)) {
    throw new Error(`Legacy HTTP bridge marker remains: ${forbidden}`);
  }
}
const popupSource = read("extension", "popup", "popup.js");
if (/permissions\.request\([^)]*["']https?:\/\/\*\/\*/s.test(popupSource)) {
  throw new Error("Cookie settings must not request all-site access");
}

const serviceWorkerSource = read("extension", "background", "service-worker.js");
if (!serviceWorkerSource.includes("pageButtonSyncQueue")) {
  throw new Error("Dynamic content script registration must remain serialized");
}

console.log(`extension policy ok; stable ID ${extensionId}`);
