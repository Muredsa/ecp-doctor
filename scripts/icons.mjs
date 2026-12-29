import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
const icon = readFileSync("art/mark.svg", "utf8");
for (const n of [16, 32, 48, 128]) {
  writeFileSync(
    "public/icon" + n + ".png",
    new Resvg(icon, { fitTo: { mode: "width", value: n } }).render().asPng(),
  );
}
