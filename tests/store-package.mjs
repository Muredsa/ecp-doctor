import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
const version = JSON.parse(readFileSync("package.json")).version;
const read = (name) =>
  unzipSync(readFileSync("release/ecp-doctor-" + name + version + ".zip"));
const local = read(""),
  store = read("chrome-web-store-");
const manifest = JSON.parse(Buffer.from(local["manifest.json"]));
assert.ok(manifest.key);
assert.equal(manifest.version, version);
delete manifest.key;
assert.deepEqual(JSON.parse(Buffer.from(store["manifest.json"])), manifest);
assert.deepEqual(Object.keys(store).sort(), Object.keys(local).sort());
for (const file of Object.keys(store)) {
  if (file !== "manifest.json")
    assert.deepEqual(store[file], local[file], file);
}
console.log("Store ZIP matches local build without development key", version);
