import { test } from "node:test";
import assert from "node:assert/strict";
import { probeExtension, limit } from "../src/browser";
test("Пропуск проверки при отказе в разрешении", async () => {
  assert.equal(await probeExtension("gov", false), "unknown");
});
test("Зависший запрос ограничен по времени", async () => {
  assert.equal(await limit(new Promise(() => {}), 10, "unknown"), "unknown");
});
