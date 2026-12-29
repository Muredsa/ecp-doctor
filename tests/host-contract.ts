import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { validate } from "../src/native";
import { diagnose, report, type Input } from "../src/doctor";
import { profiles } from "../src/profiles";

const ids = ["extension-id.txt", "store-extension-id.txt"].map((file) =>
  readFileSync(file, "utf8").trim(),
);
assert.notEqual(ids[0], ids[1]);
const request = Buffer.from(JSON.stringify({ v: 1, op: "diagnose" }));
const header = Buffer.alloc(4);
header.writeUInt32LE(request.length);
function requestDiagnosis(id: string) {
  return spawnSync(
    "native/target/release/ecp-doctor.exe",
    ["chrome-extension://" + id + "/", "--parent-window=0"],
    {
      input: Buffer.concat([header, request]),
      timeout: 8000,
      maxBuffer: 4100,
      windowsHide: true,
    },
  );
}
const denied = requestDiagnosis("a".repeat(32));
assert.equal(denied.status, 2);
assert.equal(denied.stdout.length, 0);
assert.equal(denied.stderr.length, 0);
for (const id of ids) {
  const processResult = requestDiagnosis(id);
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
  "Local and store host responses validated for all signing profiles. Foreign ID rejected. No host data logged.",
);
