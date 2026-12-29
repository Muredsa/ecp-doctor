import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("release/store", { recursive: true });
const logo = readFileSync("art/mark.svg", "utf8")
  .trim()
  .replace(/^<svg[^>]*>|<\/svg>$/g, "");
function png(name, width, height, body) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' +
    width +
    '" height="' +
    height +
    '" font-family="Segoe UI" fill="#152b4b"><rect width="100%" height="100%" fill="white"/>' +
    body +
    "</svg>";
  writeFileSync(
    "release/store/" + name + ".png",
    new Resvg(svg).render().asPng(),
  );
}
function brand(x, y, scale) {
  return (
    '<g transform="translate(' +
    x +
    " " +
    y +
    ") scale(" +
    scale +
    ')">' +
    logo +
    '<text x="81" y="47" font-size="41" letter-spacing="-1.5" font-weight="700">ЭЦП Доктор</text></g>'
  );
}
png(
  "small",
  440,
  280,
  brand(35, 40, 1.08) +
    '<text x="36" y="174" font-size="28" font-weight="600">Диагностика электронной</text><text x="36" y="210" font-size="28" font-weight="600">подписи в браузере</text><rect x="36" y="237" width="65" height="5" rx="2.5" fill="#195ae3"/>',
);
png(
  "marquee",
  1400,
  560,
  brand(315, 125, 2.25) +
    '<text x="700" y="367" font-size="49" text-anchor="middle" font-weight="600">Почему не работает электронная подпись?</text><text x="700" y="441" font-size="36" text-anchor="middle" fill="#195ae3">Проверка и инструкции прямо на сайте</text>',
);
for (const [file, line1, line2, sub1, sub2] of [
  [
    "site",
    "Что мешает",
    "подписать документ?",
    "Откройте расширение на странице ошибки.",
    "В разделе «Как исправить» собраны шаги.",
  ],
  [
    "popup",
    "Проверки",
    "на вашем устройстве",
    "Вы сами решаете, когда проверить",
    "расширения и подключить модуль Windows.",
  ],
]) {
  const shot = readFileSync(".test-output/" + file + ".png");
  const w = shot.readUInt32BE(16),
    h = shot.readUInt32BE(20);
  const size = Math.min(1.2, 728 / h);
  const y = (800 - h * size) / 2;
  png(
    "screenshot-" + file,
    1280,
    800,
    brand(70, 138, 1.12) +
      '<text x="70" y="340" font-size="54" font-weight="700" letter-spacing="-1.5">' +
      line1 +
      '</text><text x="70" y="408" font-size="54" font-weight="700" letter-spacing="-1.5">' +
      line2 +
      "</text>" +
      '<text x="72" y="515" font-size="26" fill="#425876">' +
      sub1 +
      '</text><text x="72" y="559" font-size="26" fill="#425876">' +
      sub2 +
      "</text>" +
      '<rect x="696" width="584" height="800" fill="#ecf3ff"/><image x="748" y="' +
      y +
      '" width="' +
      w * size +
      '" height="' +
      h * size +
      '" xlink:href="data:image/png;base64,' +
      shot.toString("base64") +
      '"/>',
  );
}
