import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { zipSync, unzipSync } from "fflate";
import assert from "node:assert/strict";
import { join, relative } from "node:path";

const manifest = JSON.parse(readFileSync("dist/manifest.json"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const id = hash(Buffer.from(manifest.key, "base64"))
  .slice(0, 32)
  .replace(/./g, (x) => String.fromCharCode(97 + parseInt(x, 16)));
assert.equal(id, readFileSync("extension-id.txt", "utf8").trim());
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
assert.deepEqual(manifest.optional_permissions, [
  "management",
  "nativeMessaging",
]);
assert.ok(
  !manifest.host_permissions &&
    !manifest.content_scripts &&
    !manifest.background,
);
const setup = "EcpDoctorSetup.msi";
mkdirSync("release", { recursive: true });
const files = {};
for (const entry of readdirSync("dist", {
  recursive: true,
  withFileTypes: true,
})) {
  if (entry.isDirectory()) continue;
  const path = join(entry.parentPath, entry.name);
  const key = relative("dist", path).replaceAll("\\", "/");
  assert.match(
    key,
    /^(index\.html|icon(16|32|48|128)\.png|manifest\.json|Golos-LICENSE\.txt|assets\/golos-text-(latin|cyrillic)-wght-normal-[a-zA-Z0-9_-]+\.woff2|assets\/index-[A-Za-z0-9_-]+\.(css|js))$/,
  );
  files[key] = readFileSync(path);
  if (key.endsWith(".js"))
    assert.doesNotMatch(
      files[key].toString(),
      /\beval\(|new Function\(|XMLHttpRequest|\bfetch\(|WebSocket|sendBeacon/,
    );
}
assert.equal(Object.keys(files).length, 11);
assert.ok(files["Golos-LICENSE.txt"].includes("Open Font License"));
for (const subset of ["latin", "cyrillic"]) {
  const font = Object.keys(files).find((name) =>
    name.startsWith("assets/golos-text-" + subset + "-"),
  );
  assert.ok(font && files[font].toString("ascii", 0, 4) === "wOF2");
}
for (const [width, name] of Object.entries(manifest.icons)) {
  assert.equal(files[name].readUInt32BE(16), Number(width));
  assert.equal(files[name].readUInt32BE(20), Number(width));
}
assert.ok(existsSync("dist/" + manifest.action.default_popup));
const output = "ecp-doctor-" + manifest.version + ".zip";
const zip = zipSync(files, { level: 9 });
const extracted = unzipSync(zip);
for (const [name, bytes] of Object.entries(files))
  assert.equal(hash(extracted[name]), hash(bytes));
writeFileSync("release/" + output, zip);
// Store signing supplies its own identity. Preserve the existing key only for
// users of the unpacked ZIP, whose ID is already registered by the installer.
const storeManifest = { ...manifest };
delete storeManifest.key;
writeFileSync(
  "release/ecp-doctor-chrome-web-store-" + manifest.version + ".zip",
  zipSync(
    {
      ...files,
      "manifest.json": Buffer.from(
        JSON.stringify(storeManifest, null, 2) + "\n",
      ),
    },
    { level: 9 },
  ),
);
writeFileSync(
  "release/SHA256SUMS.txt",
  [output, setup]
    .filter((f) => existsSync(join("release", f)))
    .map((f) => hash(readFileSync("release/" + f)) + "  " + f)
    .join("\n") + "\n",
);
console.log("Archive verified", output, zip.length, "bytes, ID", id);
