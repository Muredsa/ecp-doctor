import { test } from "node:test";
import assert from "node:assert/strict";
import { errors } from "../src/errors";
import { scan, browserInfo } from "../src/page";
import { chromium } from "playwright-core";
import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(), ".agent-browser", "browsers");
const exe =
  process.env.CHROME_PATH ||
  join(
    dir,
    readdirSync(dir).find((x) => x.startsWith("chrome-"))!,
    "chrome.exe",
  );
const samples: Record<string, string> = {
  "Не найдены сертификаты": "missing",
  "Сертификаты не найдены": "missing",
  "Не установлен плагин": "plugin",
  "Плагин недоступен": "plugin",
  "Не найден закрытый ключ": "key",
  "Не удалось подписать документ": "sign",
  "Не удалось проверить сертификат": "verify",
  "Неизвестный криптопровайдер": "provider",
  "Истекло время ожидания загрузки плагина": "timeout",
  "Не удалось построить цепочку сертификатов": "chain",
  "cadesplugin is not defined": "cades",
  "Ошибка HRESULT 0x800B0109": "root",
  "0x800B010A": "chain",
  "0x80090016": "keyset",
  "0x800B0101": "time",
  "HRESULT 0x80090019": "provider",
  "0x80092013": "revocation",
  "IFCPlugin не обнаружен": "ifc",
};
test("Сканер возвращает только известные коды из видимых уведомлений", async () => {
  const b = await chromium.launch({
    executablePath: exe,
    chromiumSandbox: true,
  });
  try {
    const p = await b.newPage();
    const read = () =>
      p.evaluate(
        scan,
        errors.map((e) => [e.id, e.pattern.source] as [string, string]),
      );
    for (const [s, id] of Object.entries(samples)) {
      await p.setContent(
        '<div role="alert"><strong>' + s + "</strong> Иванов 777777</div>",
      );
      assert.deepEqual((await read()).ids, [id], s);
    }
    await p.setContent(
      '<div class="error" hidden>Не установлен плагин</div><article>Не найдены сертификаты</article><div role="alert"><input value="0x800B0101"><textarea>0x800B010A</textarea><span contenteditable>Не найден закрытый ключ</span></div><div role="alert" style="opacity:0">Плагин недоступен</div><div role="alert">Неизвестный текст</div>',
    );
    assert.deepEqual((await read()).ids, []);
    await p.setContent(
      '<div class="error-message">Ошибка при подписании: 0x800B010A</div><div role="alert">0x800B010A</div>',
    );
    assert.deepEqual((await read()).ids, ["chain"]);
    await p.setContent(
      '<div role="alert">' + "а".repeat(601) + " Плагин недоступен</div>",
    );
    assert.equal((await read()).truncated, true);
  } finally {
    await b.close();
  }
});
test("Определение браузера без предположения о ГОСТ", () => {
  assert.equal(
    browserInfo("Chrome/123.0.0.0 YaBrowser/25.4.1.1").name,
    "Яндекс Браузер",
  );
  assert.equal(
    browserInfo("Chrome/123.0.0.0 Edg/124.4").name,
    "Microsoft Edge",
  );
  assert.equal(browserInfo("Chrome/123.0.0.0").name, "Chromium");
  assert.equal(
    browserInfo(
      "Windows NT 10.0; Win64; x64; Chromium GOST) HeadlessChrome/152.0.0.0",
    ).name,
    "Chromium-Gost",
  );
  assert.equal(
    browserInfo("Chrome/123.0.0.0", ["Google Chrome"]).name,
    "Google Chrome",
  );
});
