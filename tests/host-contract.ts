import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { validate } from "../src/native";
import { diagnose, report, type Input } from "../src/doctor";
import { profiles } from "../src/profiles";

const id = readFileSync("extension-id.txt", "utf8").trim();
const request = Buffer.from(JSON.stringify({ v: 1, op: "diagnose" }));
const header = Buffer.alloc(4);
header.writeUInt32LE(request.length);
for (let iteration = 0; iteration < 2; iteration++) {
  const processResult = spawnSync(
    "native/target/release/ecp-doctor.exe",
    ["chrome-extension://" + id + "/", "--parent-window=0"],
    {
      input: Buffer.concat([header, request]),
      timeout: 8000,
      maxBuffer: 4100,
      windowsHide: true,
    },
  );
  assert.equal(processResult.status, 0);
  const frame = processResult.stdout;
  assert.equal(frame.length - 4, frame.readUInt32LE());
  const host = validate(JSON.parse(frame.subarray(4).toString("utf8")));
  assert.ok(host, "Invalid native message");
  for (const profile of profiles) {
    const input: Input = {
      profile,
      op: "sign",
      time: new Date(),
      host,
      browser: {
        name: "Chromium",
        version: "",
        os: "Windows",
        page: null,
        cades: "unknown",
        management: false,
        extensions: {},
        online: true,
      },
    };
    assert.ok(
      diagnose(input).checks.some((c) => c.id === "host" && c.status === "ok"),
    );
    assert.doesNotMatch(
      report(input),
      /https?:|[A-Z]:[\\/]|undefined|\bnull\b/i,
    );
  }
}
console.log(
  "Two live Windows host responses validated for all signing profiles. No host data logged.",
);
