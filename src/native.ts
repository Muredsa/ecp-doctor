import { limit, permission } from "./browser";

const programs = [
  "csp",
  "cades",
  "gov",
  "legacy",
  "rutoken",
  "drivers",
] as const;
const flags = ["provider", "govRegistered", "legacyRegistered"] as const;
const counts = ["total", "valid", "expired", "future", "soon"] as const;
const checks = [
  "bound",
  "signing",
  "trusted",
  "partial",
  "untrustedRoot",
  "candidates",
] as const;
export type Certificates = Record<(typeof counts)[number], number> &
  Record<(typeof checks)[number], number | null>;
export type Host = {
  v: 1;
  readers: number | null;
  cards: number | null;
  certs: Certificates | null;
} & Record<(typeof programs)[number], string | null> &
  Record<(typeof flags)[number], boolean | null>;
export type NativeResult = Host | "missing" | "unavailable" | "denied";
function hasKeys(x: unknown, keys: string[]): x is Record<string, unknown> {
  return (
    !!x &&
    typeof x === "object" &&
    !Array.isArray(x) &&
    Object.keys(x).length === keys.length &&
    keys.every((k) => Object.hasOwn(x, k))
  );
}
const count = (x: unknown): x is number =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= 1000000;
export function validate(x: unknown): Host | null {
  if (
    !hasKeys(x, ["v", "readers", "cards", "certs", ...programs, ...flags]) ||
    x.v !== 1
  )
    return null;
  for (const k of programs) {
    const s = x[k];
    if (
      s !== null &&
      s !== "present" &&
      !(typeof s === "string" && /^\d{1,5}(\.\d{1,5}){1,3}$/.test(s))
    )
      return null;
  }
  for (const k of flags)
    if (x[k] !== null && typeof x[k] !== "boolean") return null;
  if (
    (x.cards !== null && !count(x.cards)) ||
    (x.readers !== null && !count(x.readers))
  )
    return null;
  if (count(x.cards) && count(x.readers) && x.cards > x.readers) return null;
  const c = x.certs;
  if (c !== null) {
    if (
      !hasKeys(c, [...counts, ...checks]) ||
      !counts.every((k) => count(c[k]))
    )
      return null;
    const v = c as Certificates;
    if (v.valid + v.expired + v.future !== v.total || v.soon > v.valid)
      return null;
    for (const k of checks) {
      const n = c[k];
      if (n !== null && (!count(n) || n > v.valid)) return null;
    }
    if (
      v.candidates !== null &&
      v.candidates >
        Math.min(v.signing ?? v.valid, v.bound ?? v.valid, v.trusted ?? v.valid)
    )
      return null;
  }
  return x as Host;
}
export async function nativeCheck(): Promise<NativeResult> {
  if (!(await permission("nativeMessaging"))) return "denied";
  try {
    const response = await limit(
      chrome.runtime
        .sendNativeMessage("ru.ecp_doctor.host", { v: 1, op: "diagnose" })
        .catch((err: unknown) =>
          err instanceof Error &&
          /specified native messaging host not found/i.test(err.message)
            ? "missing"
            : null,
        ),
      7000,
      null,
    );
    return response === "missing"
      ? "missing"
      : (validate(response) ?? "unavailable");
  } catch {
    return "unavailable";
  }
}
