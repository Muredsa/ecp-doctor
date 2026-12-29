import { chromium } from "playwright-core";
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const live = process.argv.includes("--live");
const url = live
  ? "https://muredsa.github.io/ecp-doctor/"
  : pathToFileURL(resolve("docs/index.html")).href;
const dir = join(homedir(), ".agent-browser", "browsers");
const executablePath =
  process.env.CHROME_PATH ||
  join(
    dir,
    readdirSync(dir).find((name) => name.startsWith("chrome-")),
    "chrome.exe",
  );
const browser = await chromium.launch({
  executablePath,
  chromiumSandbox: true,
});
const errors = [];
const release =
  "https://github.com/Muredsa/ecp-doctor/releases/download/v1.0.1/";
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  assert(
    await page.evaluate(
      () =>
        [...document.images].every((i) => i.naturalWidth > 0) &&
        [...document.fonts].some((f) => f.status === "loaded"),
    ),
  );
  for (const href of await page
    .locator('a[href^="#"]')
    .evaluateAll((list) => list.map((a) => a.hash)))
    assert.equal(await page.locator(href).count(), 1, href);
  mkdirSync(".test-output/pages", { recursive: true });
  for (const width of [
    1440, 1280, 1101, 1024, 941, 940, 820, 768, 761, 760, 600, 540, 496, 390,
    360, 320,
  ]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflow " + width,
    );
    const spacing = await page.evaluate(() => {
      const bounds = (selector) =>
        document.querySelector(selector).getBoundingClientRect();
      const box = bounds("figure");
      const radius = document.querySelector(".seal").clientWidth * 0.47;
      const gap =
        innerWidth <= 760
          ? box.y + box.height / 2 - radius - bounds(".how").bottom
          : box.x +
            box.width / 2 -
            radius -
            Math.max(
              bounds(".pitch p").right,
              bounds(".downloads div:nth-child(2)").right,
            );
      const [zip, msi] = [...document.querySelectorAll(".downloads a")].map(
        (a) => a.offsetHeight,
      );
      return { gap, zip, msi };
    });
    assert(spacing.gap >= 16, "ornament spacing at " + width);
    assert.equal(spacing.zip, spacing.msi, "button height at " + width);
    if ([1440, 390, 820, 600, 940].includes(width))
      await page.screenshot({
        path: ".test-output/pages/" + width + ".png",
        fullPage: true,
        animations: "disabled",
      });
  }
  await page.setViewportSize({ width: 1366, height: 800 });
  for (const [label, value] of [
    ["Edge", "edge"],
    ["Яндекс", "browser"],
    ["Chromium-Gost", "chrome"],
    ["Chrome", "chrome"],
  ]) {
    await page.getByText(label, { exact: true }).first().click();
    assert.equal(
      await page.locator("#address").inputValue(),
      value + "://extensions",
    );
  }
  await page.locator("#copy").click();
  await page.waitForFunction(
    () => document.querySelector("#notice").textContent.length > 0,
  );
  await page.locator("summary").first().click();
  assert.equal(await page.locator("details[open]").count(), 1);
  const checksums = live
    ? await page.request.get(release + "SHA256SUMS.txt")
    : null;
  if (live) assert.equal(checksums.status(), 200);
  for (const file of ["ecp-doctor-1.0.1.zip", "EcpDoctorSetup.msi"]) {
    const links = page.locator('a[href$="/' + file + '"]');
    assert((await links.count()) > 0, file);
    for (const link of await links.all())
      assert.equal(await link.getAttribute("href"), release + file);
    if (live) {
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        links.first().click(),
      ]);
      assert.equal(dl.suggestedFilename(), file);
      const digest = createHash("sha256")
        .update(readFileSync(await dl.path()))
        .digest("hex");
      assert((await checksums.text()).includes(digest + "  " + file));
      console.log(file, digest);
    }
  }
  assert.deepEqual(errors, []);
  console.log("Pages checks passed", url);
} finally {
  await browser.close();
}
