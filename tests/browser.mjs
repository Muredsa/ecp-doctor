import { chromium } from "playwright-core";
import { tmpdir, homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const dir = join(homedir(), ".agent-browser", "browsers");
const executablePath =
  process.env.CHROME_PATH ||
  join(
    dir,
    readdirSync(dir).find((x) => x.startsWith("chrome-")),
    "chrome.exe",
  );
const id = readFileSync("extension-id.txt", "utf8").trim();
const url = "chrome-extension://" + id + "/index.html";
const hash = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const root = mkdtempSync(join(tmpdir(), "ecp-browser-"));
const out = resolve(".test-output", process.env.BROWSER_LABEL || ".");
mkdirSync(out, { recursive: true });

async function verify(fixture) {
  // Testing copy gets domain-specific grants to simulate clicking the toolbar in headless Chrome.
  const ext = fixture ? join(root, "fixture") : resolve("dist");
  if (fixture) {
    cpSync("dist", ext, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(ext, "manifest.json")));
    manifest.host_permissions = [
      "https://www.gosuslugi.ru/*",
      "https://markirovka.crpt.ru/*",
    ];
    manifest.permissions.push(...manifest.optional_permissions);
    delete manifest.optional_permissions;
    writeFileSync(join(ext, "manifest.json"), JSON.stringify(manifest));
  }
  const ctx = await chromium.launchPersistentContext(
    join(root, fixture ? "p2" : "p1"),
    {
      executablePath,
      headless: true,
      viewport: null,
      acceptDownloads: true,
      chromiumSandbox: true,
      args: [
        "--window-size=1280,900",
        "--disable-extensions-except=" + ext,
        "--load-extension=" + ext,
        "--disable-background-networking",
      ],
    },
  );
  const errors = [];
  try {
    const p = ctx.pages()[0] || (await ctx.newPage());
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    p.setDefaultTimeout(7000);
    await p.goto(url);
    const ready = async () => {
      try {
        await p.locator("#copy:enabled").waitFor({ timeout: 11000 });
      } catch (e) {
        console.log(
          p.url(),
          errors,
          await p.evaluate(() => document.body?.innerText),
        );
        throw e;
      }
    };
    const start = p.getByRole("button", { name: "Начать проверку" });
    const idle = async () => {
      assert.ok(
        await start.isVisible(),
        "Opening or choosing an operation must wait for Start",
      );
      assert.ok(await p.locator("#copy").isHidden());
      assert.ok(await p.locator("#checks").isHidden());
      assert.ok(await p.locator("progress").isHidden());
    };
    await idle();
    console.log(
      "runtime",
      await p.evaluate(() => [
        navigator.userAgentData?.brands?.map((b) => b.brand),
        navigator.userAgent,
      ]),
    );
    async function screenshot(file) {
      await p.evaluate(() => document.fonts.ready);
      await p.mouse.move(1, 1);
      const dims = await p.evaluate(() => ({
        width: document.body.offsetWidth,
        height: document.body.offsetHeight,
        scroll: document.body.scrollWidth,
      }));
      assert.equal(dims.width, dims.scroll);
      if (file === "site" || file === "popup") assert.ok(dims.height <= 600);
      console.log(file, dims);
      await p.locator("body").screenshot({ path: join(out, file + ".png") });
    }
    if (!fixture) {
      // Tab screenshots alone bypass Chromium's intrinsic toolbar popup sizing.
      const blank = await ctx.newPage();
      await blank.bringToFront();
      await p.evaluate(() => chrome.action.openPopup());
      await p.waitForFunction(() => {
        const [popup] = chrome.extension.getViews({ type: "popup" });
        return popup?.document.querySelector("#start:enabled") != null;
      });
      const popup = await p.evaluate(async () => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        const doc = view.document;
        await doc.fonts.ready;
        return {
          width: view.innerWidth,
          content: doc.body.scrollWidth,
          titleHeight: doc.querySelector("h1").offsetHeight,
        };
      });
      console.log("Toolbar popup", popup);
      assert.equal(popup.content, 404, "Popup must request its design width");
      assert.ok(popup.content <= popup.width);
      assert.ok(popup.titleHeight <= 28, "Brand must fit on one line");
      await p.evaluate(() => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        view.document.querySelector("#start").click();
      });
      await p.waitForFunction(() => {
        const [view] = chrome.extension.getViews({ type: "popup" });
        return (
          view?.document.querySelector("#copy:enabled") &&
          view.document.body.offsetWidth === 404
        );
      });
      await blank.close();
      await p.bringToFront();
      await screenshot("start");
      await p.setViewportSize({ width: 340, height: 600 });
      await screenshot("start-narrow");
      await p.setViewportSize({ width: 404, height: 600 });
      // Hold the optional channel open while the browser check finishes.
      await p.evaluate(() => {
        const original = chrome.permissions.contains;
        window.nativeCalls = 0;
        chrome.permissions.contains = (arg) => {
          if (!arg.permissions.includes("nativeMessaging"))
            return original(arg);
          window.nativeCalls++;
          return new Promise((resolve) => {
            window.finishNative = () => {
              chrome.permissions.contains = original;
              resolve(false);
            };
          });
        };
      });
      await p.locator("#op").selectOption("login");
      await idle();
      await p.locator("#op").selectOption("sign");
      await idle();
      assert.equal(await p.evaluate(() => window.nativeCalls), 0);
      await start.click();
      await p.waitForFunction(
        () => document.querySelector("progress")?.value === 2,
      );
      assert.ok(await p.locator("#op").isDisabled());
      assert.ok(await p.locator("#copy").isHidden());
      assert.match(await p.locator("#stage").innerText(), /модул/i);
      await screenshot("progress");
      await p.evaluate(() => document.getElementById("start").click());
      assert.equal(await p.evaluate(() => window.nativeCalls), 1);
      await p.evaluate(() => window.finishNative());
      await ready();
      assert.ok(await p.locator("progress").isHidden());
      await screenshot("popup");
      assert.ok(await p.locator("header time[datetime]").count());
      assert.equal(
        await p.locator("#module button").innerText(),
        "Разрешить доступ",
      );
      assert.match(await p.locator("#module p").innerText(), /уже установлен/i);
      const rowSize = await p
        .locator("#checks > summary")
        .evaluate((el) => getComputedStyle(el).fontSize);
      assert.equal(rowSize, "14px");
      assert.ok(
        await p.evaluate(() =>
          document.fonts.check("14px Golos", "Результаты"),
        ),
      );
      await p.setViewportSize({ width: 340, height: 600 });
      await screenshot("narrow");
      await p.setViewportSize({ width: 400, height: 600 });
      const grants = await p.evaluate(() => chrome.permissions.getAll());
      assert.deepEqual(grants.origins, []);
      assert.ok(!grants.permissions.includes("management"));
      await p.locator("#checks > summary").click();
      await p.getByText("Доступ к странице", { exact: true }).waitFor();
      await p.locator("#repeat").click();
      await ready();
      assert.equal(await p.locator("#checks").getAttribute("open"), null);
      await p.locator("#op").selectOption("select");
      await idle();
      await start.click();
      await ready();
      await p.locator("#copy").click();
      await p.getByText("Скопировано", { exact: true }).waitFor();
      const version = JSON.parse(
        readFileSync("dist/manifest.json", "utf8"),
      ).version;
      const installer =
        "https://github.com/Muredsa/ecp-doctor/releases/download/v" +
        version +
        "/EcpDoctorSetup.msi";
      const installLink = p.getByRole("link", { name: "Установить модуль" });
      assert.equal(await installLink.getAttribute("href"), installer);
      assert.equal(
        await installLink.getAttribute("rel"),
        "noreferrer noopener",
      );
      assert.ok(!readdirSync("dist").some((name) => /\.msi$/i.test(name)));
      if (process.env.LIVE_RELEASE !== "1") {
        await ctx.route(installer, (route) => {
          assert.equal(route.request().headers().referer, undefined);
          return route.fulfill({
            path: "release/EcpDoctorSetup.msi",
            contentType: "application/octet-stream",
            headers: {
              "Content-Disposition": "attachment; filename=EcpDoctorSetup.msi",
            },
          });
        });
      }
      const download = p.waitForEvent("download", { timeout: 30000 });
      await installLink.click();
      const d = await download;
      assert.equal(d.suggestedFilename(), "EcpDoctorSetup.msi");
      assert.equal(hash(await d.path()), hash("release/EcpDoctorSetup.msi"));
      await p.evaluate(() => {
        const query = chrome.tabs.query;
        chrome.tabs.query = async () => {
          chrome.tabs.query = query;
          throw new Error("Test tab unavailable");
        };
      });
      await p.locator("#repeat").click();
      await p.locator("#result.warn").waitFor();
      assert.ok(await p.locator("#copy").isDisabled());
      assert.ok(await p.locator("progress").isHidden());
      await p.locator("#repeat").click();
      await ready();
      console.log("Release UI, clipboard, retry, operation and MSI OK");
    } else {
      // The missing-host scenario must not depend on the machine running CI
      // or capture details from an installed module in fixture screenshots.
      await p.evaluate(() => {
        chrome.runtime.sendNativeMessage = async () => {
          throw new Error("Specified native messaging host not found");
        };
      });
      const site = await ctx.newPage();
      let html =
        '<div role="alert">Не найдены сертификаты. СекретныйТекст</div><input value="СекретныйТекст">';
      await site.route("**/*", (route) =>
        route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
      );
      await site.goto("https://www.gosuslugi.ru/?id=СекретныйТекст");
      await site.bringToFront();
      await p.evaluate(() => document.getElementById("start").click());
      await ready();
      await p.bringToFront();
      await screenshot("site");
      assert.match(
        await p.locator("#result h2").innerText(),
        /Сайт не нашёл сертификаты/,
      );
      const body = await p.locator("body").innerText();
      assert.ok(body.includes("Госуслуги"), body);
      assert.ok(!body.includes("СекретныйТекст"));
      await p.locator(".fix summary").evaluate((e) => e.click());
      assert.ok(await p.locator(".fix ol").isVisible());
      await screenshot("instructions");
      await p.locator(".fix summary").click();
      await p.locator("#checks > summary").evaluate((e) => e.click());
      await screenshot("checks");
      const all = await p.locator("body").innerText();
      assert.match(all, /Сайт не нашёл сертификаты/);
      const missing = /Госплагин · не найдено по ID/.test(all);
      assert.match(all, /не нашёл регистрацию модуля|Нет корректного ответа/);
      html =
        '<script>window.cadesplugin=Promise.resolve()</script><div role="alert" hidden>Не установлен плагин</div>';
      await site.goto("https://markirovka.crpt.ru/");
      await site.bringToFront();
      await p.evaluate(() => document.getElementById("repeat").click());
      await ready();
      await p.bringToFront();
      await p.locator("#checks > summary").evaluate((e) => e.click());
      const second = await p.locator("body").innerText();
      assert.match(second, /готовности API/);
      assert.doesNotMatch(
        second,
        /Сайт не нашёл сертификаты|Сайт не видит плагин/,
      );
      assert.ok(missing, "Expected a confirmed missing extension ID");
      await site.bringToFront();
      await p.evaluate(() => {
        const s = document.querySelector("#op");
        s.value = "send";
        s.dispatchEvent(new Event("change"));
        document.getElementById("start").click();
      });
      await ready();
      await p.bringToFront();
      assert.match(
        await p.locator("#result h2").innerText(),
        /Проблем не обнаружено/,
      );
      await screenshot("success");
      await ctx.setOffline(true);
      await site.bringToFront();
      await p.evaluate(() => document.getElementById("repeat").click());
      await ready();
      await p.bringToFront();
      assert.ok(await p.locator("#result.warn").count());
      await screenshot("warning");
      console.log(
        "Isolated domain access, Chrome management, native host unavailable, page scan and CAdES signal OK",
      );
    }
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}
try {
  if (!process.env.FIXTURE_ONLY) await verify(false);
  await verify(true);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
