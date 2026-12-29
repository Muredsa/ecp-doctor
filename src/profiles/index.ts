export type Op = "login" | "select" | "sign" | "send";
export type Component =
  | "crypto"
  | "gov"
  | "legacy"
  | "rutoken"
  | "csp"
  | "cert"
  | "token"
  | "kontur"
  | "onec";
export type Rule = {
  required: Component[];
  optional: Component[];
  note: string;
};
export type Profile = {
  id: string;
  name: string;
  hosts: string[];
  source: string;
  rules: Record<Op, Rule>;
};

// Certificates refer to local signing only. A token or a particular CSP depends on the key.
function local(
  note: string,
  extensions: Component[] = [],
  alternatives: Component[] = [],
): Rule {
  return {
    required: [...extensions, "cert"],
    optional: [...alternatives, "csp", "token"],
    note,
  };
}

function info(note: string, optional: Component[] = []): Rule {
  return { required: [], optional, note };
}

function esia(): Rule {
  return info(
    "При входе через Госуслуги проверьте ЭП на странице ЕСИА. Для входа по паролю местная подпись не нужна.",
  );
}

function send(): Rule {
  return info(
    "Проверьте статус отправки в кабинете. Если сайт просит подписать документ, выберите «Подписание».",
  );
}

function tax(note: string): Rule {
  // PKCS#11 can expose the signing certificate directly, outside the Windows store.
  return info(note, ["crypto", "rutoken", "cert", "csp", "token"]);
}

export const profiles: Profile[] = [
  {
    id: "gosuslugi",
    name: "Госуслуги",
    hosts: ["gosuslugi.ru"],
    source: "https://www.gosuslugi.ru/landing/gosplugin",
    rules: {
      login: local(
        "Проверьте Госплагин и разрешите вход по ЭП в настройках безопасности Госуслуг.",
        ["gov"],
        ["legacy"],
      ),
      select: local(
        "Проверьте Госплагин. Прежний плагин нужен только в отдельных сервисах.",
        ["gov"],
        ["legacy"],
      ),
      sign: local(
        "Для подписи на компьютере проверьте Госплагин. Подписание в «Госключе» проверяют на телефоне.",
        ["gov"],
        ["legacy"],
      ),
      send: send(),
    },
  },
  {
    id: "fns-ip",
    name: "ФНС · Личный кабинет ИП",
    hosts: ["lkip.nalog.ru", "lkip2.nalog.ru"],
    source: "https://dev.rutoken.ru/pages/viewpage.action?pageId=109412614",
    rules: {
      login: tax(
        "Для входа по ЭП пройдите проверку условий подключения ИП. Выберите свой тип ключа.",
      ),
      select: tax(
        "Для ключа КриптоПро проверьте CSP и плагин. Для Рутокен PKCS#11 проверьте Плагин и Коннект.",
      ),
      sign: tax(
        "Выберите сертификат ИП или уполномоченного представителя и проверьте его полномочия.",
      ),
      send: send(),
    },
  },
  {
    id: "fns-ul",
    name: "ФНС · Личный кабинет ЮЛ",
    hosts: ["lkul.nalog.ru"],
    source: "https://dev.rutoken.ru/pages/viewpage.action?pageId=196673630",
    rules: {
      login: tax(
        "В диагностике ФНС выберите программный криптопровайдер или Рутокен PKCS#11 по формату ключа.",
      ),
      select: tax(
        "Убедитесь, что сертификат подходит для входа от имени организации. Для PKCS#11 проверьте Рутокен Плагин и Коннект.",
      ),
      sign: tax(
        "Проверьте сертификат подписанта и его полномочия в кабинете организации.",
      ),
      send: send(),
    },
  },
  {
    id: "markirovka",
    name: "Честный ЗНАК",
    hosts: ["markirovka.crpt.ru", "xn--80ajghhoc2aj1c8b.xn--p1ai"],
    source:
      "https://markirovka.ru/knowledge/tovarnye-gruppy/obschie-voprosy-gis/ustanovka-i-aktivatsiya-plagina-kriptopro-v-raznykh-brauzerakh-gis",
    rules: {
      login: local(
        "Для входа по УКЭП проверьте плагин КриптоПро и его расширение.",
        ["crypto"],
      ),
      select: local("Выберите действующую УКЭП участника оборота.", ["crypto"]),
      sign: local(
        "Проверьте плагин КриптоПро и право подписи от имени участника.",
        ["crypto"],
      ),
      send: send(),
    },
  },
  {
    id: "eis",
    name: "ЕИС Закупки",
    hosts: ["zakupki.gov.ru"],
    source:
      "https://zakupki.gov.ru/epz/main/public/document/view.html?sectionId=1607",
    rules: {
      login: info(
        "Проверьте настройки рабочего места ЕИС для своего кабинета. При переходе на Госуслуги запустите проверку там.",
        ["cert", "csp", "token", "crypto"],
      ),
      select: local(
        "Проверьте выбор сертификата в настройщике рабочего места ЕИС.",
        [],
        ["crypto"],
      ),
      sign: local(
        "Проверьте права подписанта и настройки рабочего места для вашего кабинета ЕИС.",
        [],
        ["crypto"],
      ),
      send: send(),
    },
  },
  {
    id: "sfr",
    name: "СФР · Кабинет страхователя",
    hosts: ["sfr.gov.ru"],
    source:
      "https://sfr.gov.ru/files/branches/tatarstan/Strahovateli_2025/Instruktsiya_po_LK_Strahovatelyav_GIS_ETSP.pdf#page=4",
    rules: {
      login: esia(),
      select: local(
        "Для ЕФС-1 проверьте выбранное средство подписи и сертификат страхователя.",
        [],
        ["crypto"],
      ),
      sign: local(
        "Для ЕФС-1 используйте КриптоПро с плагином или ViPNet с WebUnit. Проверьте роль в ЕСИА.",
        [],
        ["crypto"],
      ),
      send: send(),
    },
  },
  {
    id: "rosreestr",
    name: "Росреестр",
    hosts: ["rosreestr.gov.ru", "rosreestr.ru"],
    source: "https://rosreestr.gov.ru/eservices/support/",
    rules: {
      login: esia(),
      select: local(
        "Проверьте, какой способ подписи доступен для заявления. Здесь проверяются локальные сертификаты.",
        [],
        ["crypto"],
      ),
      sign: local(
        "Сверьте требования к подписи в форме заявления. Подпись в «Госключе» проверяют на телефоне.",
        [],
        ["crypto"],
      ),
      send: send(),
    },
  },
  {
    id: "fsa",
    name: "ФГИС Росаккредитации",
    hosts: ["fsa.gov.ru"],
    source: "https://support.fsa.gov.ru/ru/connection_to_fgis/general.html",
    rules: {
      login: esia(),
      select: local(
        "Для выбора сертификата проверьте плагин КриптоПро и свой криптопровайдер.",
        ["crypto"],
      ),
      sign: local(
        "Если вкладка подписания не открылась, проверьте разрешение на всплывающие окна для ФГИС.",
        ["crypto"],
      ),
      send: send(),
    },
  },
  {
    id: "diadoc",
    name: "Контур.Диадок",
    hosts: ["diadoc.kontur.ru", "diadoc.ru"],
    source: "https://kontur.ru/diadoc/how/vxod-v-sistemu-edo-diadok",
    rules: {
      login: local(
        "Для входа по сертификату нужны Контур.Расширение и Контур.Плагин.",
        ["kontur"],
      ),
      select: local(
        "Проверьте сертификат на компьютере или носителе и запустите диагностику Контура.",
        ["kontur"],
      ),
      sign: local(
        "Проверьте Контур.Плагин и право подписи в ящике организации.",
        ["kontur"],
      ),
      send: send(),
    },
  },
  {
    id: "saby",
    name: "СБИС / Saby",
    hosts: ["saby.ru", "sbis.ru"],
    source: "https://saby.ru/help/ep/additionally/signing_options",
    rules: {
      login: local(
        "Для входа по ЭП запустите мастер настройки рабочего места Saby.",
      ),
      select: local(
        "Проверьте, доступен ли сертификат на компьютере с Saby Plugin.",
      ),
      sign: local(
        "Для ключа на компьютере проверьте Saby Plugin. Мобильную подпись проверяют в приложении.",
      ),
      send: info(
        "При отправке Saby может автоматически подписать документ. В этом случае проверьте также подписание.",
        ["cert", "csp", "token"],
      ),
    },
  },
  {
    id: "fresh",
    name: "1С:Фреш",
    hosts: ["1cfresh.com"],
    source: "https://1cfresh.com/articles/faq_work",
    rules: {
      login: info("Для обычного входа в сервис локальная подпись не нужна."),
      select: local(
        "Для ключа на этом ПК откройте в 1С настройки электронной подписи и шифрования.",
        ["onec", "crypto"],
      ),
      sign: local(
        "Для локального ключа нужны расширение 1С и плагин КриптоПро. Для ключа в программе эти проверки не применяются.",
        ["onec", "crypto"],
      ),
      send: send(),
    },
  },
];

function genericRule(): Rule {
  return info(
    "Требования сайта неизвестны. Проверяем только доступные сведения об электронной подписи.",
    ["crypto", "csp", "cert", "token"],
  );
}

const general: Profile = {
  id: "general",
  name: "Общая диагностика",
  hosts: [],
  source: "https://www.cryptopro.ru/products/cades/plugin",
  rules: {
    login: genericRule(),
    select: genericRule(),
    sign: genericRule(),
    send: genericRule(),
  },
};

export function resolveProfile(url: string): Profile {
  let page: URL;
  try {
    page = new URL(url);
  } catch {
    return general;
  }
  if (page.protocol !== "https:" && page.protocol !== "http:") return general;
  const host = page.hostname.replace(/\.$/, "");
  return (
    profiles.find((p) =>
      p.hosts.some((domain) => host === domain || host.endsWith("." + domain)),
    ) ?? general
  );
}
