import { browserInfo, scan, detectCades } from "./page";
import { errors, cryptoHelp, tokenHelp } from "./errors";

export const products = {
  onec: {
    name: "Расширение 1С",
    id: "pbhelknnhilelbnhfpcjlcabhmfangik",
    url: "https://1cfresh.com/articles/browsers",
  },
  kontur: {
    name: "Контур.Расширение",
    id: "momffihklfhkoakghidmkdocdkbfmoac",
    url: "https://support.kontur.ru/ca/38800-ustanovka_kontur_plagin",
  },
  crypto: {
    name: "КриптоПро · CAdES",
    id: "pfhgbfnnjiafkhfdkmpiflachepdcjod",
    url: cryptoHelp,
  },
  gov: {
    name: "Госплагин",
    id: "jabjbhgjaidecageckilhonbggakppme",
    url: "https://www.gosuslugi.ru/landing/gosplugin",
  },
  legacy: {
    name: "IFCPlugin",
    id: "pbefkdcndngodfeigfdgiodgnmbgcfha",
    url: "https://ds-plugin.gosuslugi.ru/plugin/upload/Index.spr",
  },
  rutoken: {
    name: "Адаптер Рутокен Плагин",
    id: "ohedcglhbbfdgaogjhcclacoccbagkjg",
    url: tokenHelp,
  },
};
export type Product = keyof typeof products;
export type Extension =
  "unknown" | "missing" | { enabled: boolean; version: string };
export type PageState = ReturnType<typeof scan> | null;
export type BrowserState = {
  name: string;
  version: string;
  os: string;
  online: boolean;
  management: boolean;
  extensions: Partial<Record<Product, Extension>>;
  page: PageState;
  cades: "ready" | "rejected" | "unknown";
};
export async function limit<T>(
  work: Promise<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
export async function probeExtension(
  key: Product,
  allowed: boolean,
): Promise<Extension> {
  if (!allowed) return "unknown";
  try {
    const { enabled, version } = await chrome.management.get(products[key].id);
    return { enabled, version };
  } catch (e) {
    return e instanceof Error &&
      /Failed to find extension with id|No extension with id|Extension not found/i.test(
        e.message,
      )
      ? "missing"
      : "unknown";
  }
}

export async function permission(name: "management" | "nativeMessaging") {
  try {
    return await chrome.permissions.contains({ permissions: [name] });
  } catch {
    return false;
  }
}

async function identify() {
  const ua = (
    navigator as Navigator & {
      userAgentData?: {
        brands: { brand: string }[];
        getHighEntropyValues: (
          hints: string[],
        ) => Promise<{
          platformVersion?: string;
          fullVersionList?: { brand: string; version: string }[];
        }>;
      };
    }
  ).userAgentData;
  const info = browserInfo(
    navigator.userAgent,
    ua?.brands.map((b) => b.brand),
  );
  let os = navigator.userAgent.includes("Windows") ? "Windows" : "Другая ОС";
  if (ua) {
    const data = await limit(
      ua.getHighEntropyValues(["platformVersion", "fullVersionList"]),
      500,
      null,
    );
    const major = parseInt(data?.platformVersion || "", 10);
    if (os === "Windows" && major > 0)
      os = major >= 13 ? "Windows 11 или новее" : "Windows 10";
    const brand = info.name === "Chromium-Gost" ? "Chromium" : info.name;
    const version = data?.fullVersionList?.find(
      (b) => b.brand === brand,
    )?.version;
    if (version && /^\d+(\.\d+){1,4}$/.test(version)) info.version = version;
  }
  return { ...info, os };
}

export async function inspect(
  tab: chrome.tabs.Tab | undefined,
  keys: Product[],
): Promise<BrowserState> {
  const management = await permission("management");
  const extensions: BrowserState["extensions"] = {};
  const target =
    tab?.id != null && /^https?:\/\//.test(tab.url ?? "")
      ? { tabId: tab.id }
      : null;
  const patterns = errors.map(
    (e) => [e.id, e.pattern.source] as [string, string],
  );
  const [browser, page, cades] = await Promise.all([
    identify(),
    target
      ? limit(
          chrome.scripting
            .executeScript({ target, func: scan, args: [patterns] })
            .then((r) => r[0]?.result ?? null),
          1800,
          null,
        )
      : null,
    target && keys.includes("crypto")
      ? limit(
          chrome.scripting
            .executeScript({ target, world: "MAIN", func: detectCades })
            .then((r) => r[0]?.result),
          1300,
          undefined,
        )
      : undefined,
    Promise.all(
      keys.map(async (key) => {
        extensions[key] = await limit(
          probeExtension(key, management),
          1400,
          "unknown",
        );
      }),
    ),
  ]);
  return {
    ...browser,
    online: navigator.onLine,
    management,
    extensions,
    page,
    cades: cades === "ready" || cades === "rejected" ? cades : "unknown",
  };
}
