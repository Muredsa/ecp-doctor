// These functions are serialized by chrome.scripting. Keep their dependencies local.
export function scan(patterns: [string, string][]) {
  const rules = patterns.map(([id, source]) => ({
    id,
    re: new RegExp(source, "i"),
  }));
  const ids = new Set<string>();
  const containers = document.querySelectorAll(
    '[role="alert"],[role="alertdialog"],[aria-live="assertive"],.alert-danger,.alert-error,.error,.error-message,.error-text,.notification-error,.toast-error,.ant-message-error,.ant-notification-notice-error,.mat-error,.p-error,[data-testid="error"],[class*="errorMessage"],[class*="error-message"]',
  );
  const excluded =
    '[hidden],[inert],[aria-hidden="true"],input,textarea,select,option,[contenteditable],[role="textbox"],[role="document"],iframe,object,embed,script,style,code,pre,noscript,template,article,[data-document]';
  let budget = 1000,
    truncated = false;
  for (const box of containers) {
    if (--budget < 0) break;
    if (box.closest(excluded) || !box.getClientRects().length) continue;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let message = "";
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      if (message.length >= 600) {
        truncated = true;
        break;
      }
      if (--budget < 0) break;
      const el = t.parentElement;
      if (!el || el.closest(excluded)) continue;
      let visible = true;
      let depth = 0;
      for (let a: Element | null = el; a; a = a.parentElement) {
        if (++depth > 100) {
          truncated = true;
          visible = false;
          break;
        }
        const s = getComputedStyle(a);
        if (
          s.visibility !== "visible" ||
          s.display === "none" ||
          s.opacity === "0"
        ) {
          visible = false;
          break;
        }
      }
      if (visible) {
        const remaining = 600 - message.length;
        if ((t as Text).length > remaining) truncated = true;
        message += " " + (t as Text).substringData(0, remaining);
      }
    }
    message = message.replace(/\s+/g, " ");
    for (const { id, re } of rules) if (re.test(message)) ids.add(id);
  }
  return {
    ids: Array.from(ids),
    secure: isSecureContext,
    truncated: truncated || budget < 0,
  };
}

export async function detectCades() {
  // Never call page callbacks or pass page data to the native host.
  try {
    const api = Object.getOwnPropertyDescriptor(window, "cadesplugin")?.value;
    if (!api) return "unknown";
    const result = await Promise.race([
      Promise.prototype.then.call(
        api,
        () => "ready",
        () => "rejected",
      ),
      new Promise((resolve) => setTimeout(() => resolve("unknown"), 800)),
    ]);
    return result === "ready"
      ? "ready"
      : result === "rejected"
        ? "rejected"
        : "unknown";
  } catch {
    return "unknown";
  }
}

export function browserInfo(ua: string, brands: string[] = []) {
  const chromium = /\bChromium[ -]GOST\b/i.test(ua)
    ? "Chromium-Gost"
    : brands.includes("Google Chrome")
      ? "Google Chrome"
      : "Chromium";
  for (const [name, rx] of [
    ["Яндекс Браузер", /YaBrowser\/([\d.]+)/],
    ["Microsoft Edge", /Edg\/([\d.]+)/],
    [chromium, /Chrome\/([\d.]+)/],
  ] as const) {
    const version = ua.match(rx)?.[1];
    if (version) return { name, version };
  }
  return { name: "Браузер не определён", version: "" };
}
