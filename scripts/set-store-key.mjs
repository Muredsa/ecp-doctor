import { readFileSync, writeFileSync } from "node:fs";
import { createHash, createPublicKey } from "node:crypto";
import assert from "node:assert/strict";
const [path, expected] = process.argv.slice(2);
if (!path || !expected)
  throw new Error(
    "Укажите файл открытого ключа Chrome Web Store и ID из кабинета.",
  );
const text = readFileSync(path, "utf8");
assert.ok(!text.includes("PRIVATE"));
const key = text.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
const der = Buffer.from(key, "base64");
createPublicKey({ key: der, format: "der", type: "spki" });
const id = createHash("sha256")
  .update(der)
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
assert.equal(id, expected, "Открытый ключ и ID не совпали");
assert.notEqual(
  id,
  readFileSync("extension-id.txt", "utf8").trim(),
  "Store and unpacked IDs must be distinct",
);
writeFileSync("store-extension-id.txt", id + "\n");
console.log(
  "ID магазина обновлён. Пересоберите Rust, MSI и ZIP, затем повторите тесты.",
);
