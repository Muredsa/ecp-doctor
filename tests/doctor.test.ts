import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose, report, type Input } from "../src/doctor";
import { validate, type Host } from "../src/native";
import { resolveProfile } from "../src/profiles";

const certs = {
  total: 1,
  valid: 1,
  expired: 0,
  future: 0,
  soon: 0,
  bound: 1,
  signing: 1,
  trusted: 1,
  partial: 0,
  untrustedRoot: 0,
  candidates: 1,
};
const host: Host = {
  v: 1,
  csp: "5.0",
  cades: "2.0",
  gov: null,
  legacy: null,
  rutoken: null,
  drivers: null,
  govRegistered: null,
  legacyRegistered: null,
  provider: true,
  readers: 1,
  cards: 1,
  certs,
};
const rule = {
  required: ["crypto", "csp", "cert"] as const,
  optional: ["token"] as const,
  note: "Сценарий проверки",
};
const rules = {
  required: [...rule.required],
  optional: [...rule.optional],
  note: rule.note,
};
function fixture(): Input {
  return {
    time: new Date(),
    profile: {
      name: "Площадка",
      id: "test",
      hosts: [],
      source: "https://example.org",
      rules: {
        login: rules,
        select: rules,
        sign: rules,
        send: { required: [], optional: [], note: "" },
      },
    },
    op: "sign",
    host: structuredClone(host),
    browser: {
      os: "Windows 11",
      name: "Google Chrome",
      version: "123.0",
      online: true,
      management: true,
      cades: "ready",
      page: { ids: [], secure: true, truncated: false },
      extensions: { crypto: { enabled: true, version: "1.0" } },
    },
  };
}
function withHost(p: Partial<Host>) {
  return { ...fixture(), host: { ...host, ...p } };
}
const status = (i: Input, id: string) =>
  diagnose(i).checks.find((c) => c.id === id)?.status;
test("Исправный набор и отправка уже подписанного документа", () => {
  const i = fixture();
  assert.equal(diagnose(i).headline, "Проблем не обнаружено");
  i.op = "send";
  i.host = "missing";
  assert.equal(status(i, "host"), "skip");
});
test("Непроверенная обязательная часть не получает зелёный итог", () => {
  for (const p of [
    { certs: { ...certs, bound: null, candidates: null } },
    { cades: null },
    { provider: null },
  ]) {
    assert.equal(diagnose(withHost(p)).limited, true);
  }
  const i = fixture();
  i.browser.cades = "unknown";
  assert.equal(diagnose(i).limited, true);
});
test("Предупреждения не скрывают явную ошибку сайта", () => {
  const i = fixture();
  i.browser.cades = "rejected";
  i.browser.page!.ids = ["plugin"];
  assert.match(report(i), /Сайт не видит плагин/);
  const f = withHost({ certs: { ...certs, valid: 0, expired: 1 } });
  f.profile.rules.sign = { required: [], optional: ["cert"], note: "" };
  f.browser.page!.ids = ["missing"];
  assert.match(report(f), /Сайт не нашёл сертификаты/);
});
test("Чистая система и только CSP. Основной шаг — проверка расширения", () => {
  for (const csp of [null, "5.0"]) {
    const i = withHost({
      csp,
      provider: !!csp,
      cades: null,
      certs: {
        ...certs,
        total: 0,
        valid: 0,
        bound: 0,
        signing: 0,
        trusted: 0,
        candidates: 0,
      },
    });
    i.browser.extensions.crypto = "missing";
    i.browser.cades = "unknown";
    assert.equal(diagnose(i).main?.id, "crypto");
    assert.equal(status(i, "bridge"), undefined);
  }
});
test("Только расширение, нет сведений о программе, нет ложного диагноза", () => {
  const i = withHost({ csp: null, cades: null, provider: false });
  i.browser.cades = "unknown";
  assert.equal(status(i, "cades"), "unknown");
  assert.doesNotMatch(report(i), /не установлен локальный/i);
});
test("Нет разрешения, модуль отсутствует, недоступен или ответил с ошибкой", () => {
  for (const h of ["denied", "missing", "unavailable"] as const) {
    const i = fixture();
    i.host = h;
    i.browser.management = false;
    i.browser.extensions = {};
    assert.equal(status(i, "host"), "unknown");
    assert.equal(status(i, "crypto"), "unknown");
    assert.equal(status(i, "cert"), undefined);
  }
});
test("Отключенное расширение исключает каскад жалоб и сбрасывается при повторе", () => {
  const i = fixture();
  i.browser.cades = "rejected";
  i.browser.extensions.crypto = { enabled: false, version: "1.0" };
  i.browser.page!.ids = ["plugin", "sign", "timeout"];
  const d = diagnose(i);
  assert.equal(d.main?.id, "crypto");
  assert.equal(d.problems, 1);
  assert.match(d.main!.actions.join(" "), /Включите/);
  assert.equal(diagnose(fixture()).problems, 0);
});
test("Госплагин отсутствует в браузере, IFCPlugin не подставляется вместо него", () => {
  const i = fixture();
  i.profile.rules.sign = { required: ["gov"], optional: [], note: "" };
  i.browser.extensions = {
    gov: "missing",
    legacy: { enabled: true, version: "1" },
  };
  assert.equal(diagnose(i).main?.id, "gov");
  i.browser.name = "Microsoft Edge";
  assert.equal(diagnose(i).problems, 0);
  assert.equal(diagnose(i).limited, true);
});
test("Явное требование прежнего IFCPlugin имеет приоритет на Госуслугах", () => {
  const i = fixture();
  i.profile = resolveProfile("https://www.gosuslugi.ru");
  i.browser.extensions = {
    gov: "missing",
    legacy: { enabled: false, version: "1.0" },
  };
  i.browser.page!.ids = ["ifc"];
  const d = diagnose(i);
  assert.equal(d.main?.id, "legacy");
  assert.equal(d.problems, 1);
  assert.notEqual(status(i, "gov"), "bad");
});
test("Рутокен не подключён — предупреждение, только если требуется", () => {
  const i = withHost({ cards: 0 });
  assert.equal(status(i, "token"), "unknown");
  i.profile.rules.sign = { required: ["token"], optional: [], note: "" };
  assert.equal(status(i, "token"), "warn");
});
test("Нет сертификатов, истечение, приближение срока, ключ и цепочка", () => {
  for (const [patch, id, level] of [
    [{ total: 0, valid: 0 }, "cert", "bad"],
    [{ valid: 0, expired: 1 }, "date", "bad"],
    [{ soon: 1 }, "soon", "warn"],
    [{ bound: 0, candidates: 0 }, "key", "bad"],
    [{ trusted: 0, partial: 1, candidates: 0 }, "chain", "warn"],
    [{ signing: 0, candidates: 0 }, "usage", "bad"],
  ] as const) {
    const i = withHost({ certs: { ...certs, ...patch } });
    assert.equal(status(i, id), level, id);
    assert.ok(diagnose(i).main!.actions.length);
  }
});
test("Старый сертификат не мешает рабочему. Совместимость не выводится из раздельных счётчиков", () => {
  assert.equal(
    diagnose(withHost({ certs: { ...certs, total: 2, expired: 1 } })).problems,
    0,
  );
  assert.equal(
    status(
      withHost({ certs: { ...certs, total: 2, valid: 2, candidates: 0 } }),
      "candidate",
    ),
    "warn",
  );
});
test("Страница, неизвестная ошибка, недоступная вкладка, отсутствие сети и несколько проблем", () => {
  const i = fixture();
  i.browser.page!.ids = ["unknown", "Иван Иванов https://test.ru/?inn=123"];
  assert.doesNotMatch(report(i), /Иван|inn|test.ru/);
  i.browser.page!.ids = ["key", "chain", "sign"];
  assert.equal(diagnose(i).problems, 2);
  i.browser.page = null;
  i.browser.online = false;
  assert.equal(status(i, "page"), "unknown");
  assert.equal(status(i, "network"), "warn");
});
test("Схема ответа не принимает поля с данными, плохие версии и несогласованные счётчики", () => {
  assert.deepEqual(validate(host), host);
  for (const invalid of [
    { ...host, name: "Иванов" },
    { ...host, csp: "C:/users/name" },
    { ...host, cards: -1 },
    { ...host, certs: { ...certs, bound: 3 } },
    { ...host, certs: { ...certs, subject: "Иванов" } },
    { ...host, certs: { ...certs, expired: 1 } },
    null,
  ])
    assert.equal(validate(invalid), null);
});
