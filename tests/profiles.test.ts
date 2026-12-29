import assert from "node:assert/strict";
import test from "node:test";
import { profiles, resolveProfile } from "../src/profiles";

test("Определяет площадку по домену, отличает кабинеты и учитывает псевдонимы", () => {
  for (const [host, id] of Object.entries({
    "esia.gosuslugi.ru": "gosuslugi",
    "lkip.nalog.ru": "fns-ip",
    "LKIP2.nalog.ru.": "fns-ip",
    "lkul.nalog.ru": "fns-ul",
    "markirovka.crpt.ru": "markirovka",
    "честныйзнак.рф": "markirovka",
    "zakupki.gov.ru": "eis",
    "lk-new.sfr.gov.ru": "sfr",
    "lk.rosreestr.ru": "rosreestr",
    "rosreestr.gov.ru": "rosreestr",
    "fgis.fsa.gov.ru": "fsa",
    "srd.fsa.gov.ru": "fsa",
    "diadoc.kontur.ru": "diadoc",
    "www.diadoc.ru": "diadoc",
    "online.saby.ru": "saby",
    "online.sbis.ru": "saby",
    "1cfresh.com": "fresh",
  })) {
    const profile = resolveProfile(
      "https://" + host + ":443/path?token=TEST-SECRET",
    );
    assert.equal(profile.id, id, host);
    assert.ok(!JSON.stringify(profile).includes("TEST-SECRET"));
  }
});

test("Не принимает подмены и не приписывает неизвестному сайту обязательное ПО", () => {
  for (const url of [
    "",
    "bad address",
    "chrome://gosuslugi.ru",
    "file://gosuslugi.ru/doc",
    "https://gosuslugi.ru.attacker.example",
    "https://notgosuslugi.ru",
    "https://gosuslugi.ru@attacker.example",
    "https://example.org/?ref=lkul.nalog.ru",
    "https://www.nalog.gov.ru",
    "https://kontur.ru",
    "https://www.example.org",
  ]) {
    const p = resolveProfile(url);
    assert.equal(p.id, "general", url);
    for (const rule of Object.values(p.rules)) {
      assert.deepEqual(rule.required, []);
      assert.deepEqual(
        new Set(rule.optional),
        new Set(["crypto", "csp", "cert", "token"]),
      );
    }
  }
});

test("Профили однозначны и отделяют отправку готового документа от создания подписи", () => {
  for (const p of profiles) {
    for (const host of p.hosts)
      assert.equal(resolveProfile("https://" + host).id, p.id);
    assert.equal(new URL(p.source).protocol, "https:");
    assert.deepEqual(p.rules.send.required, [], p.name);
    assert.ok(
      [...p.rules.select.required, ...p.rules.select.optional].includes("cert"),
      p.name,
    );
    for (const rule of Object.values(p.rules)) {
      assert.ok(rule.note.trim());
      const components = [...rule.required, ...rule.optional];
      assert.equal(components.length, new Set(components).size, p.name);
    }
  }
});

test("Госплагин и прежний плагин Госуслуг различаются", () => {
  const { login, sign } = resolveProfile("https://www.gosuslugi.ru").rules;
  assert.ok(login.required.includes("gov"));
  assert.ok(sign.required.includes("gov"));
  assert.ok(login.optional.includes("legacy"));
  assert.ok(!sign.required.includes("legacy"));
});

test("У ФНС есть режим Рутокен PKCS#11, у СФР для ЕФС-1 доступен ViPNet", () => {
  for (const host of ["lkip2.nalog.ru", "lkul.nalog.ru"]) {
    const { login } = resolveProfile("https://" + host).rules;
    assert.ok(login.optional.includes("rutoken"));
    assert.ok(login.optional.includes("crypto"));
    assert.ok(login.optional.includes("csp"));
    // Сертификат PKCS#11 может быть недоступен в хранилище Windows.
    assert.ok(login.optional.includes("cert"));
  }
  const sfr = resolveProfile("https://lk-new.sfr.gov.ru").rules;
  assert.ok(sfr.sign.optional.includes("crypto"));
  assert.deepEqual(sfr.login.required, []);
});

test("Локальная подпись требует расширение именно выбранной площадки", () => {
  const rules = (host: string) => resolveProfile("https://" + host).rules;
  assert.ok(rules("markirovka.crpt.ru").sign.required.includes("crypto"));
  assert.ok(rules("fgis.fsa.gov.ru").sign.required.includes("crypto"));
  assert.ok(rules("fgis.fsa.gov.ru").sign.optional.includes("csp"));
  assert.deepEqual(rules("fgis.fsa.gov.ru").login.required, []);
  assert.ok(rules("diadoc.kontur.ru").login.required.includes("kontur"));
  assert.ok(!rules("diadoc.kontur.ru").sign.required.includes("crypto"));
  assert.ok(rules("1cfresh.com").sign.required.includes("onec"));
  assert.ok(rules("1cfresh.com").sign.required.includes("crypto"));
  assert.deepEqual(rules("1cfresh.com").login.required, []);
  assert.ok(!rules("online.saby.ru").sign.required.includes("crypto"));
});
