import { resolveProfile, type Op } from "./profiles";
import {
  components,
  diagnose,
  labels,
  operations,
  report,
  type Input,
} from "./doctor";
import { inspect, limit } from "./browser";
import { nativeCheck } from "./native";
import { icon, seal } from "./symbols";

const byId = (id: string) => document.getElementById(id)!;
const result = byId("result"),
  actions = byId("actions"),
  moduleBox = byId("module"),
  checks = byId("checks") as HTMLDetailsElement;
const op = byId("op") as HTMLSelectElement,
  start = byId("start") as HTMLButtonElement,
  copy = byId("copy") as HTMLButtonElement,
  repeat = byId("repeat") as HTMLButtonElement;
const intro = byId("intro"),
  running = byId("running"),
  footer = document.querySelector("footer")!,
  meter = document.querySelector("progress")!;
let input: Input | undefined;
let copying = 0;
function el<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  text = "",
  className = "",
) {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function link(url: string, label = "Инструкция на сайте поставщика") {
  const a = el("a", label);
  a.href = url;
  a.target = "_blank";
  a.rel = "noreferrer noopener";
  return a;
}
function guidance(items: string[], url?: string) {
  const box = el("div", "", "guidance");
  if (items.length) {
    const list = el("ol");
    for (const step of items) list.append(el("li", step));
    box.append(list);
  }
  if (url) {
    const reference = link(url, "Официальная инструкция");
    reference.append(icon("external"));
    box.append(reference);
  }
  return box;
}
function notify(message = "") {
  byId("notice").hidden = !message;
  byId("notice").textContent = message;
}
function grant(name: "management" | "nativeMessaging", text: string) {
  const button = el("button", text, "link");
  button.onclick = async () => {
    try {
      if (await chrome.permissions.request({ permissions: [name] })) {
        if (button.isConnected) await run();
        return;
      }
    } catch {
      /* Permission can also be blocked by policy. */
    }
    notify("Доступ не предоставлен. Остальные проверки доступны.");
  };
  return button;
}
function render(i: Input) {
  const { checks: rows, main, headline, limited, problems } = diagnose(i);
  const { keys, needsHost } = components(i.profile, i.op);
  const state = problems ? "bad" : main ? "warn" : limited ? "unknown" : "ok";
  result.className = state;
  const time = byId("time");
  time.setAttribute("datetime", i.time.toISOString());
  time.textContent = i.time.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const body = el("div", "", "diagnosis");
  body.append(seal(state), el("h2", main?.title ?? headline));
  if (main)
    body.append(el("p", main.detail.replace(/^Сообщение сайта\. /, "")));
  else
    body.append(
      el(
        "p",
        !i.browser.page
          ? "Откройте сайт с ошибкой и запустите проверку на нём."
          : limited
            ? "Пока ошибок нет. Часть проверок недоступна. Подробности в результатах ниже."
            : "Если ошибка повторится, передайте отчёт в поддержку площадки.",
      ),
    );
  result.replaceChildren(body);
  byId("counter").textContent = String(rows.length);
  checks.querySelector(".outcome")?.remove();
  if (main) {
    const fix = el("details", "", "fix");
    fix.append(
      el("summary", "Как исправить"),
      guidance(main.actions, main.source),
    );
    result.append(fix);
  }
  if (keys.length && !i.browser.management) {
    const prompt = el("div", "", "grant");
    const allow = grant("management", "Проверить расширения");
    allow.prepend(icon("puzzle"));
    prompt.append(
      allow,
      el(
        "small",
        "Браузер запросит доступ к управлению. Настройки расширений не изменятся.",
      ),
    );
    actions.append(prompt);
  }
  const list = byId("list");
  list.replaceChildren();
  for (const row of rows) {
    const box = el("div", "", "row " + row.status);
    const label = el("small", labels[row.status], "label");
    label.prepend(icon(row.status));
    box.append(el("strong", row.title), label, el("p", row.detail));
    if (row.actions.length || row.source) {
      const help = el("details", "", "help");
      help.append(
        el("summary", row.actions.length ? "Как исправить" : "Подробнее"),
        guidance(row.actions, row.source),
      );
      box.append(help);
    }
    list.append(box);
  }
  if (main) byId("counter").after(el("span", headline, "outcome " + state));
  checks.hidden = false;
  if (
    needsHost &&
    typeof i.host === "string" &&
    i.browser.os.startsWith("Windows")
  ) {
    const box = el("aside");
    const version = chrome.runtime.getManifest().version;
    const install = link(
      `https://github.com/Muredsa/ecp-doctor/releases/download/v${version}/EcpDoctorSetup.msi`,
      "Установить модуль",
    );
    install.className = "link";
    install.prepend(icon("download"));
    install.title =
      "Скачать установщик Windows x64 из GitHub Releases. Запустите его самостоятельно.";
    install.onclick = () =>
      notify(
        "Запустите скачанный MSI. После установки начните проверку и разрешите доступ к модулю.",
      );
    box.append(
      el(
        "p",
        i.host === "unavailable"
          ? "Модуль не ответил. Проверьте установку и повторите диагностику."
          : i.host === "denied"
            ? "Бесплатный модуль проверяет КриптоПро, сертификаты и USB-носители. Если он уже установлен, разрешите доступ."
            : "Для проверки КриптоПро, сертификатов и USB-носителей установите бесплатный диагностический модуль.",
      ),
    );
    const buttons = el("div", "", "choices");
    buttons.append(install);
    if (i.host === "denied")
      buttons.append(grant("nativeMessaging", "Разрешить доступ"));
    box.prepend(buttons);
    moduleBox.append(box);
  }
}
function clearResult() {
  input = undefined;
  clearTimeout(copying);
  copy.querySelector("span")!.textContent = "Скопировать отчёт";
  repeat.disabled = copy.disabled = true;
  footer.hidden = result.hidden = true;
  result.replaceChildren();
  notify();
  checks.hidden = true;
  checks.open = false;
  actions.replaceChildren();
  moduleBox.replaceChildren();
  byId("time").textContent = "";
  byId("time").removeAttribute("datetime");
}

function showSite(tab: chrome.tabs.Tab | undefined) {
  const profile = resolveProfile(tab?.url ?? "");
  byId("site").replaceChildren(
    profile.id === "general"
      ? document.createTextNode(profile.name)
      : link(profile.source, profile.name),
  );
  return profile;
}

async function activeTab() {
  const tabs = await limit(
    chrome.tabs.query({ active: true, currentWindow: true }),
    1500,
    null,
  );
  if (!tabs?.[0]) throw new Error("No active tab");
  return tabs[0];
}

function advance(message: string) {
  meter.value++;
  byId("stage").textContent = message;
  byId("count").textContent = meter.value + " из " + meter.max;
}

async function run() {
  if (op.disabled) return;
  clearResult();
  start.disabled = op.disabled = true;
  intro.hidden = true;
  meter.removeAttribute("value");
  byId("count").textContent = "";
  byId("stage").textContent = "Определяем сайт…";
  running.hidden = false;
  const began = performance.now();
  try {
    const tab = await activeTab();
    const profile = showSite(tab);
    const operation = op.value as Op;
    const { keys, needsHost } = components(profile, operation);
    // Count settled work, including skipped/unavailable checks. Both sources
    // run concurrently, so the remaining step depends on which finishes first.
    meter.max = needsHost ? 4 : 3;
    meter.value = 0;
    let browserPending = true,
      hostPending = needsHost;
    function update() {
      advance(
        browserPending
          ? hostPending
            ? "Проверяем браузер и доступ к модулю Windows…"
            : "Проверяем браузер и страницу…"
          : hostPending
            ? "Ждём ответа модуля Windows…"
            : "Сверяем вкладку и готовим отчёт…",
      );
    }
    update();
    const [browser, host] = await Promise.all([
      limit(inspect(tab, keys), 3500, null).finally(() => {
        browserPending = false;
        update();
      }),
      needsHost
        ? limit(nativeCheck(), 7500, "unavailable").finally(() => {
            hostPending = false;
            update();
          })
        : ("denied" as const),
    ]);
    if (!browser) throw new Error();
    // Avoid a flash of the progress screen on very fast local runs.
    const remaining = 350 - (performance.now() - began);
    if (remaining > 0)
      await new Promise((resolve) => setTimeout(resolve, remaining));
    const current = await activeTab();
    if (current.id !== tab.id || current.url !== tab.url) throw new Error();
    const data: Input = {
      time: new Date(),
      profile,
      op: operation,
      browser,
      host,
    };
    render(data);
    advance("Проверка завершена");
    input = data;
    copy.disabled = false;
  } catch {
    result.className = "warn";
    result.replaceChildren(
      seal("warn"),
      el(
        "p",
        "Не удалось завершить проверку. Дождитесь загрузки сайта и повторите попытку.",
      ),
    );
  } finally {
    running.hidden = true;
    result.hidden = footer.hidden = false;
    repeat.disabled = op.disabled = false;
  }
}
for (const [key, text] of Object.entries(operations))
  op.add(new Option(text, key));
op.value = "sign";
intro.querySelector(".diagnosis")!.prepend(seal("search"));
running.querySelector(".diagnosis")!.prepend(seal("loading"));
op.onchange = () => {
  if (op.disabled) return;
  clearResult();
  intro.hidden = start.disabled = false;
};
start.onclick = repeat.onclick = run;
copy.onclick = async () => {
  if (!input) return;
  try {
    await navigator.clipboard.writeText(report(input));
    clearTimeout(copying);
    copy.querySelector("span")!.textContent = "Скопировано";
    copying = window.setTimeout(
      () => (copy.querySelector("span")!.textContent = "Скопировать отчёт"),
      2200,
    );
  } catch {
    notify("Нет доступа к буферу обмена. Выделите и скопируйте отчёт вручную.");
    if (input) {
      const field = el("textarea", report(input));
      field.readOnly = true;
      byId("notice").append(field);
      field.select();
    }
  }
};
start.disabled = false;
// The preview only reads the tab's site. Never inspect its content on open.
void activeTab()
  .then((tab) => {
    if (!intro.hidden) showSite(tab);
  })
  .catch(() => {
    /* The Start button can retry when the tab is available. */
  });
