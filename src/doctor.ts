import { products, type Product, type BrowserState } from "./browser";
import { cryptoHelp, errors, steps, tokenHelp } from "./errors";
import type { Host, NativeResult } from "./native";
import type { Profile, Op, Component } from "./profiles";

export const labels = {
  ok: "Исправно",
  bad: "Обнаружена проблема",
  warn: "Предупреждение",
  unknown: "Не удалось проверить",
  skip: "Не требуется для данного сайта",
};
export const operations = {
  login: "Вход с ЭП",
  select: "Выбор сертификата",
  sign: "Подписание",
  send: "Отправка",
};
export type Input = {
  profile: Profile;
  op: Op;
  time: Date;
  browser: BrowserState;
  host: NativeResult;
};
type Status = keyof typeof labels;
type Check = {
  id: string;
  status: Status;
  title: string;
  detail: string;
  actions: string[];
  source?: string;
};
export function components(profile: Profile, op: Op) {
  const rule = profile.rules[op];
  const all = new Set<Component>([...rule.required, ...rule.optional]);
  const keys = (Object.keys(products) as Product[]).filter((k) => all.has(k));
  const needsHost = Array.from(all).some((k) => k !== "onec" && k !== "kontur");
  return {
    rule,
    keys,
    needsHost,
    all,
    required: (k: Component) => rule.required.includes(k),
  };
}
const retry = "Вернитесь на страницу и нажмите «Проверить повторно».";
const checkSoftware = [
  "Откройте «Параметры» Windows → «Приложения».",
  "Сверьте установленную версию с инструкцией площадки. При необходимости установите компонент с сайта поставщика и перезапустите браузер.",
];
const hostSteps = [
  "Если модуль ещё не установлен, запустите установщик ЭЦП Доктора для Windows.",
  "После установки разрешите подключение к модулю в окне расширения.",
  retry,
];
const heading = (n: number) => {
  if (n === 1) return "Обнаружена проблема";
  const many = n % 100 >= 11 && n % 100 <= 14;
  if (!many && n % 10 === 1) return "Обнаружена " + n + " проблема";
  return (
    "Обнаружено " +
    n +
    (!many && [2, 3, 4].includes(n % 10) ? " проблемы" : " проблем")
  );
};

export function diagnose({ profile, op, browser: b, host }: Input) {
  const checks: Check[] = [];
  function add(
    id: string,
    status: Status,
    title: string,
    detail: string,
    actions: string[] = [],
    source?: string,
  ) {
    checks.push({ id, status, title, detail, actions, source });
  }
  const {
    rule,
    keys,
    needsHost,
    all,
    required: defaultRequired,
  } = components(profile, op);
  const native = typeof host === "object" ? host : null;
  const signals = errors.filter(
    (e) =>
      b.page?.ids.includes(e.id) &&
      (e.sites.includes("*") || e.sites.includes(profile.id)),
  );
  const legacyMode =
    profile.id === "gosuslugi" &&
    all.has("legacy") &&
    signals.some((e) => e.id === "ifc");
  const required = (k: Component) =>
    legacyMode && (k === "gov" || k === "legacy")
      ? k === "legacy"
      : defaultRequired(k);
  const seen = new Set<string>();
  const browserName = [b.name, b.version].filter(Boolean).join(" ");
  add("browser", b.version ? "ok" : "unknown", browserName, b.os);
  if (!b.online)
    add(
      "network",
      "warn",
      "Браузер сообщает об отсутствии сети",
      "Локальные проверки доступны.",
      ["Проверьте подключение к интернету.", retry],
    );
  add(
    "page",
    !b.page || b.page.truncated ? "unknown" : "ok",
    "Доступ к странице",
    !b.page
      ? "Откройте сайт в обычной вкладке и нажмите на значок расширения."
      : b.page.truncated
        ? "Проверена часть уведомлений."
        : "Проверены видимые блоки ошибок.",
  );
  if (b.page && !b.page.secure)
    add(
      "secure",
      "warn",
      "Страница вне безопасного контекста",
      "Некоторые функции могут быть недоступны.",
      [
        "Проверьте адрес площадки. Откройте её официальный сайт по HTTPS. Не вводите данные на странице с предупреждением браузера.",
      ],
    );
  const isFNS = profile.id.startsWith("fns-") && op === "login";
  const warnBrowser =
    (isFNS &&
      !["Яндекс Браузер", "Chromium", "Chromium-Gost"].includes(b.name)) ||
    (profile.id === "fsa" &&
      !["Яндекс Браузер", "Google Chrome"].includes(b.name));
  add(
    "compat",
    warnBrowser ? "warn" : profile.id === "general" ? "skip" : "unknown",
    "Совместимость с площадкой",
    legacyMode
      ? "В сообщении указан прежний IFCPlugin. Проверяем его отдельно от Госплагина."
      : isFNS
        ? "Для входа через программный криптопровайдер проверьте поддержку ГОСТ TLS."
        : rule.note,
    warnBrowser
      ? [
          "Откройте требования площадки к выбранному способу работы.",
          isFNS
            ? "Если нужен ГОСТ TLS, используйте настроенный Яндекс Браузер или Chromium-Gost."
            : "Сверьте список браузеров и обновите поддерживаемый браузер.",
        ]
      : [],
    profile.source,
  );
  const menu =
    b.name === "Яндекс Браузер"
      ? "Откройте меню Яндекс Браузера → «Расширения» или «Дополнения»."
      : b.name === "Microsoft Edge"
        ? "Откройте меню Edge → «Расширения» → «Управление расширениями»."
        : "Откройте меню браузера → «Расширения» → «Управление расширениями».";
  const blocked = new Set<Product>();
  for (const key of keys) {
    const p = products[key],
      ext = b.extensions[key] ?? "unknown";
    const necessary = required(key);
    const title = "Расширение «" + p.name + "»";
    if (ext === "unknown") {
      add(
        key,
        "unknown",
        title,
        b.management
          ? "Браузер не сообщил состояние."
          : "Нужно разрешение на проверку расширений.",
      );
      continue;
    }
    if (ext === "missing" || !ext.enabled) {
      const missing = ext === "missing";
      const bad =
        necessary &&
        (!missing || b.name === "Google Chrome") &&
        !(key === "crypto" && b.cades === "ready" && missing);
      if (bad) {
        blocked.add(key);
        seen.add("plugin");
      }
      add(
        key,
        bad ? "bad" : "unknown",
        p.name + (missing ? " · не найдено по ID" : " · выключено"),
        missing
          ? "Версия из Chrome Web Store не обнаружена. У других магазинов могут быть свои ID."
          : "Версия " +
              ext.version +
              (necessary ? "" : " · альтернативный способ"),
        [
          menu,
          missing
            ? "Сверьте наличие расширения «" +
              p.name +
              "». Если площадка требует его и оно отсутствует, используйте инструкцию поставщика."
            : "Включите расширение «" +
              p.name +
              "», если используете его на этой площадке.",
          "Проверьте доступ расширения к сайту. Перезапустите браузер.",
          retry,
        ],
        p.url,
      );
    } else add(key, "ok", title, "Включено · " + ext.version);
  }
  if (all.has("crypto") && !blocked.has("crypto")) {
    const failed = b.cades === "rejected";
    add(
      "bridge",
      failed ? "warn" : b.cades === "ready" ? "ok" : "unknown",
      "Интерфейс CAdES на странице",
      failed
        ? "Страница сообщает об ошибке загрузки."
        : b.cades === "ready"
          ? "Страница сообщает о готовности API. Это не проверка подписи."
          : "Страница не сообщила о готовности. Плагин может загружаться позже.",
      failed ? steps.plugin : [],
      cryptoHelp,
    );
  }
  if (!needsHost)
    add(
      "host",
      "skip",
      "Диагностический модуль",
      "Для этой операции нет обязательных локальных проверок.",
    );
  else if (!native)
    add(
      "host",
      "unknown",
      "Диагностический модуль",
      host === "denied"
        ? "Требуется разрешение на подключение."
        : host === "missing"
          ? "Браузер не нашёл регистрацию модуля."
          : "Нет корректного ответа. Проверьте установку, разрешения и версию модуля.",
      hostSteps,
    );
  else {
    add("host", "ok", "Диагностический модуль", "Получен ответ Windows.");
    function program(
      key: keyof Pick<
        Host,
        "csp" | "cades" | "rutoken" | "drivers" | "legacy" | "gov"
      >,
      title: string,
      url: string,
    ) {
      const v = native![key];
      add(
        key === "gov" || key === "legacy" || key === "rutoken"
          ? key + "Local"
          : key,
        v ? "ok" : "unknown",
        title,
        v
          ? v === "present"
            ? "Найдена запись установки."
            : "Версия " + v
          : "Нет отдельной записи об установке. Компонент может входить в комплект другого ПО.",
        v ? [] : checkSoftware,
        url,
      );
    }
    if (all.has("csp")) {
      program("csp", "КриптоПро CSP", cryptoHelp);
      const unavailable = native.provider === false && required("csp");
      add(
        "provider",
        native.provider ? "ok" : unavailable ? "warn" : "unknown",
        "Регистрация провайдера КриптоПро",
        native.provider
          ? "Провайдер зарегистрирован в Windows."
          : native.provider === false
            ? "Нет в списке провайдеров Windows."
            : "Список провайдеров недоступен.",
        unavailable ? checkSoftware : [],
        cryptoHelp,
      );
    }
    if (all.has("crypto") && !blocked.has("crypto"))
      program("cades", "КриптоПро Browser Plug-in", cryptoHelp);
    for (const k of ["gov", "legacy", "rutoken"] as const) {
      if (!all.has(k) || blocked.has(k)) continue;
      program(
        k,
        k === "rutoken" ? "Рутокен Плагин" : products[k].name + " для Windows",
        products[k].url,
      );
      if (k !== "rutoken") {
        const reg = native[k === "gov" ? "govRegistered" : "legacyRegistered"];
        add(
          k + "Reg",
          reg
            ? "ok"
            : reg === false && required(k) && native[k]
              ? "warn"
              : "unknown",
          "Регистрация " + products[k].name,
          reg
            ? "Найдена запись для Chrome. Запуск не проверялся."
            : reg === false
              ? "Запись для Chrome не найдена."
              : "Нет подтверждённых данных.",
          reg === false ? checkSoftware : [],
          products[k].url,
        );
      }
    }
    if (all.has("cert")) {
      const c = native.certs;
      const failure = required("cert") ? "bad" : "warn";
      if (!c)
        add(
          "cert",
          "unknown",
          "Личные сертификаты",
          "Хранилище Windows недоступно.",
          steps.cert,
        );
      else if (!c.total) {
        if (required("cert")) seen.add("cert");
        add(
          "cert",
          required("cert") ? "bad" : "unknown",
          "Нет личных сертификатов",
          "В хранилище текущего пользователя Windows сертификатов нет.",
          steps.cert,
        );
      } else {
        add(
          "cert",
          "ok",
          "Личные сертификаты",
          "Найдено в Windows: " + c.total,
        );
        const times =
          "Действуют по сроку: " +
          c.valid +
          " · истекли: " +
          c.expired +
          " · ещё не действуют: " +
          c.future;
        add(
          "date",
          c.valid ? "ok" : failure,
          c.valid ? "Срок действия" : "Нет действующих по сроку сертификатов",
          times,
          c.valid
            ? []
            : [
                "Сверьте дату, время и часовой пояс Windows.",
                "Если срок истёк, запросите новый сертификат у вашего удостоверяющего центра.",
              ],
        );
        if (!c.valid && required("cert")) seen.add("cert");
        else {
          if (c.soon)
            add(
              "soon",
              "warn",
              "Срок истекает в течение 30 дней",
              "Таких сертификатов: " + c.soon,
              [
                "Уточните, какой сертификат вы используете. Заранее обратитесь за его перевыпуском.",
              ],
            );
          const stats = (n: number | null) =>
            n === null
              ? "Недостаточно сведений."
              : n + " из " + c.valid + " действующих по сроку.";
          if (c.bound === 0 && required("cert")) seen.add("key");
          add(
            "key",
            c.bound === 0 ? failure : c.bound === null ? "unknown" : "ok",
            c.bound === 0
              ? "Нет привязки к закрытому ключу"
              : "Привязка к ключу",
            stats(c.bound) + " Доступ к ключу не проверялся.",
            c.bound === 0 ? steps.key : [],
          );
          add(
            "usage",
            c.signing === 0 ? failure : c.signing === null ? "unknown" : "ok",
            c.signing === 0
              ? "Назначение не допускает подпись"
              : "Подпись по Key Usage",
            stats(c.signing),
            c.signing === 0 ? steps.cert : [],
          );
          add(
            "chain",
            c.trusted === 0 ? "warn" : c.trusted === null ? "unknown" : "ok",
            c.trusted === 0
              ? "Проверьте цепочку доверия"
              : "Доверие Windows без сети",
            stats(c.trusted) +
              " Неполных цепочек: " +
              (c.partial ?? "—") +
              ". Без доверия к корню: " +
              (c.untrustedRoot ?? "—") +
              ". Отзыв не проверялся.",
            c.trusted === 0 ? steps.chain : [],
          );
          if (c.candidates === 0 && c.trusted && c.signing && c.bound)
            add(
              "candidate",
              "warn",
              "Проверки пройдены разными сертификатами",
              "Нет сертификата, прошедшего все локальные проверки.",
              steps.cert,
            );
          if (c.candidates)
            add(
              "candidate",
              "ok",
              "Совпадение признаков",
              stats(c.candidates) +
                " Пригодность для площадки не гарантирована.",
            );
        }
      }
    }
    if (all.has("token") || all.has("rutoken")) {
      program("drivers", "Драйверы Рутокен", tokenHelp);
      const present = !!native.cards;
      add(
        "token",
        present
          ? "ok"
          : required("token") && native.cards === 0
            ? "warn"
            : "unknown",
        present
          ? "Смарт-карта обнаружена"
          : native.cards === 0
            ? "Смарт-карта не обнаружена"
            : "Считыватели Windows",
        "Считывателей: " +
          (native.readers ?? "—") +
          " · карт: " +
          (native.cards ?? "—") +
          ". Модель не определяется.",
        present
          ? []
          : [
              "Если ключ на носителе, подключите его напрямую к другому USB-порту.",
              "Проверьте устройство и драйвер в программе поставщика.",
            ],
        tokenHelp,
      );
    }
  }
  for (const signal of signals) {
    if (
      seen.has(signal.group) ||
      (signal.group === "sign" && (seen.size || signals.length > 1))
    )
      continue;
    add(
      "site-" + signal.id,
      "bad",
      signal.title,
      "Сообщение сайта. " + signal.cause,
      signal.actions,
      signal.source,
    );
    seen.add(signal.group);
  }
  if (!signals.length && b.page)
    add(
      "signals",
      b.page.truncated ? "unknown" : "ok",
      "Сообщения сайта",
      "Известных ошибок в проверенных блоках нет.",
    );
  const problems = checks.filter((c) => c.status === "bad").length;
  const main =
    checks.find((c) => c.status === "bad") ??
    checks.find((c) => c.status === "warn");
  const critical = new Set<string>(Array.from(all).filter(required));
  if (required("cert"))
    for (const k of ["key", "usage", "chain"]) critical.add(k);
  if (required("crypto")) {
    critical.add("bridge");
    critical.add("cades");
  }
  if (required("csp")) critical.add("provider");
  for (const k of ["gov", "legacy", "rutoken"] as const)
    if (required(k)) critical.add(k + "Local");
  const limited =
    !b.page ||
    b.page.truncated ||
    checks.some((c) => c.status === "unknown" && critical.has(c.id)) ||
    keys.some((k) => !b.extensions[k] || b.extensions[k] === "unknown") ||
    (needsHost && (!native || (all.has("cert") && !native.certs)));
  const headline = problems
    ? heading(problems)
    : main
      ? "Есть предупреждение"
      : limited
        ? "Проверка неполная"
        : "Проблем не обнаружено";
  return { checks, main, headline, problems, limited };
}

export function report(i: Input) {
  const d = diagnose(i);
  const rows = [
    "ЭЦП Доктор",
    "Дата проверки: " + i.time.toLocaleString("ru-RU"),
    "Площадка: " + i.profile.name,
    "Операция: " + operations[i.op],
    d.headline,
  ];
  for (const c of d.checks)
    if (c.status !== "skip")
      rows.push(c.title + " — " + labels[c.status] + ". " + c.detail);
  const actions = d.checks
    .filter((c) => c.status === "bad" || c.status === "warn")
    .map((c) => c.actions.slice(0, 2).join(" "))
    .filter(Boolean);
  if (actions.length)
    rows.push("Рекомендации:", ...new Set(actions.map((a) => "• " + a)));
  return rows.join("\n");
}
