import { chromium } from "playwright-core";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import assert from "node:assert/strict";
const dir = join(homedir(), ".agent-browser", "browsers");
const executablePath =
  process.env.CHROME_PATH ||
  join(
    dir,
    readdirSync(dir).find((x) => x.startsWith("chrome-")),
    "chrome.exe",
  );
const browser = await chromium.launch({
  executablePath,
  chromiumSandbox: true,
});
const out = "release/store";
mkdirSync(out, { recursive: true });
const src = join(".test-output", process.env.BROWSER_LABEL || ".");
function data(path, type = "image/png") {
  return "data:" + type + ";base64," + readFileSync(path).toString("base64");
}
const logo = data("art/mark.svg", "image/svg+xml");
const brand =
  '<div class="brand"><img alt="" src="' + logo + '">ЭЦП Доктор</div>';
const paper =
  '<svg class="paper" viewBox="-500 -500 1000 1000">' +
  [172, 147]
    .map((x, k) =>
      Array.from(
        { length: 90 },
        (_, i) =>
          '<ellipse cx="' +
          x +
          '" rx="' +
          (298 - 7 * k) +
          '" ry="' +
          (205 - 26 * k) +
          '" transform="rotate(' +
          i * 4 +
          ')"/>',
      ).join(""),
    )
    .join("") +
  "</svg>";
const fonts = ["latin", "cyrillic"]
  .map(
    (lang) =>
      '@font-face{font-family:Golos; font-weight:400 900;src:url("' +
      data(
        "docs/site/golos-text-" + lang + "-wght-normal.woff2",
        "font/woff2",
      ) +
      '");' +
      (lang === "cyrillic" ? "unicode-range: U+0400-04FF;" : "") +
      "}",
  )
  .join("");
const css =
  fonts +
  `
 body{margin:0;overflow:hidden;font-family:Golos,sans-serif;color:#192133;background:#f1f5ff}
 main{position:relative;width:100vw;height:100vh;overflow:hidden;display:flex;align-items:center}
 .brand{display:flex;align-items:center;gap:.44em;font-size:34px;letter-spacing:-.04em;font-weight:680}
 .brand img{width:1.5em;height:1.5em}
 .paper{position:absolute;stroke:#6893ed;stroke-width:.95;fill:none;width:810px;right:-60px;opacity:.72}
 article{position:relative;margin-left:72px;width:545px}
 h1{font-size:59px;line-height:1.04;letter-spacing:-.04em;font-weight:660;margin:64px 0 36px}
 b{font-weight:inherit;color:#194fd3}
 p{font-size:26px;line-height:1.38;color:#41506b;letter-spacing:-.016em;margin:0;max-width:458px;text-wrap:pretty}
 .shot{position:absolute;left:935px;transform:translateX(-50%);border-radius:17px;box-shadow:0 18px 45px -7px #1436793d,0 4px 10px #122b5f17}
 .promo{justify-content:center;background:#184bd2;color:white;}
 .promo .paper{position:absolute;width:80vw;opacity:.68;stroke:#90b8ff;right:-59vw}
 .promo .paper:first-child{left:-59vw}
 .promo .brand{font-size:7vw;z-index:1}
 .promo .brand img{background:white;padding:.075em;border-radius:.44em}
 .small .brand{flex-direction:column;font-size:43px;gap:12px}
 .small .brand img{width:90px;height:90px;padding:4px;border-radius:25px}
 .small .paper{width:123vw;right:-104vw}
 .small .paper:first-child{left:-104vw}
`;
async function render(file, w, h, body, style = "") {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(
    '<!doctype html><html lang="ru"><meta charset="utf-8"><style>' +
      css +
      '</style><main class="' +
      style +
      '">' +
      body +
      "</main></html>",
  );
  await page.evaluate(() => document.fonts.ready);
  assert(
    await page.evaluate(() =>
      Array.from(document.images).every((x) => x.naturalWidth > 0),
    ),
  );
  const bytes = await page.screenshot();
  assert.equal(bytes[25], 2, "Chrome Web Store requires RGB without alpha");
  writeFileSync(out + "/" + file + ".png", bytes);
  await page.close();
}
try {
  for (const [file, heading, copy, width] of [
    [
      "site",
      "Почему сайт<br>не видит<br><b>сертификат?</b>",
      "Откройте ЭЦП Доктор на странице с ошибкой. Он объяснит, что могло помешать подписанию.",
      484,
    ],
    [
      "start",
      "Вы решаете,<br><b>когда начать</b>",
      "Выберите, на каком шаге возникла ошибка. Например, при входе на сайт или подписании документа.",
      516,
    ],
    [
      "progress",
      "Видно, как идёт<br><b>проверка</b>",
      "Счётчик показывает пройденные этапы. Если модуль Windows пока не ответил, вы увидите это в окне.",
      516,
    ],
    [
      "instructions",
      "Что делать<br><b>дальше?</b>",
      "Откройте «Как исправить», выполните подсказки и повторите проверку.",
      395,
    ],
    [
      "popup",
      "Проверка<br><b>компьютера</b>",
      "Подключите модуль Windows для проверки сертификатов, КриптоПро и считывателей.",
      480,
    ],
  ]) {
    const image = data(join(src, file + ".png"));
    await render(
      "screenshot-" + file,
      1280,
      800,
      paper +
        "<article>" +
        brand +
        "<h1>" +
        heading +
        "</h1><p>" +
        copy +
        '</p></article><img class="shot" src="' +
        image +
        '" width="' +
        width +
        '">',
    );
  }
  await render("small", 440, 280, paper + brand + paper, "promo small");
  await render("marquee", 1400, 560, paper + brand + paper, "promo");
} finally {
  await browser.close();
}
