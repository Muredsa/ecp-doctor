use serde::Serialize;
use std::ptr::{null, null_mut};
use windows_sys::{
    Win32::{
        Foundation::{ERROR_FILE_NOT_FOUND, ERROR_NO_MORE_ITEMS, ERROR_SUCCESS, GetLastError},
        Security::Cryptography::CryptEnumProvidersW,
        System::Registry::*,
    },
    core::w,
};

#[derive(Default, Serialize)]
pub struct Products {
    pub csp: Option<String>,
    pub cades: Option<String>,
    pub gov: Option<String>,
    pub legacy: Option<String>,
    pub rutoken: Option<String>,
    pub drivers: Option<String>,
}

fn numeric_version(value: &str) -> bool {
    (2..=4).contains(&value.split('.').count())
        && value
            .split('.')
            .all(|p| (1..=5).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit()))
}

fn ifc(name: &str) -> bool {
    let name = name
        .strip_suffix(" x64")
        .or_else(|| name.strip_suffix(" x86"))
        .unwrap_or(name);
    name.strip_prefix("плагин пользователя систем электронного правительства (версия ")
        .and_then(|s| s.strip_suffix(')'))
        .is_some_and(numeric_version)
}

impl Products {
    fn matching_product(&mut self, name: &str) -> Option<&mut Option<String>> {
        match name.trim().to_lowercase().as_str() {
            "криптопро csp" => Some(&mut self.csp),
            "криптопро эцп browser plug-in" => Some(&mut self.cades),
            "госплагин" | "gosuslugiplugin" => Some(&mut self.gov),
            s if ifc(s) => Some(&mut self.legacy),
            "рутокен плагин" | "rutoken plugin" => Some(&mut self.rutoken),
            "драйверы рутокен" => Some(&mut self.drivers),
            _ => None,
        }
    }

    pub fn observe(&mut self, name: &str, version: Option<&str>) {
        let Some(slot) = self.matching_product(name) else {
            return;
        };
        let value = version.filter(|s| numeric_version(s)).unwrap_or("present");
        // Bundles may register both a bootstrapper and MSI with zero-padded parts.
        if let Some(previous) = slot {
            if previous
                .split('.')
                .map(|s| s.trim_start_matches('0'))
                .ne(value.split('.').map(|s| s.trim_start_matches('0')))
            {
                *previous = "present".into();
            }
        } else {
            *slot = Some(value.to_owned());
        }
    }
}

fn text(key: HKEY, subkey: &[u16], name: *const u16) -> Option<String> {
    let mut buffer = [0u16; 256];
    let mut size = size_of_val(&buffer) as u32;
    // SAFETY: fixed string constants, terminated subkey, size in bytes.
    let status = unsafe {
        RegGetValueW(
            key,
            subkey.as_ptr(),
            name,
            RRF_RT_REG_SZ,
            null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let n = buffer.iter().position(|&c| c == 0)?;
    String::from_utf16(&buffer[..n]).ok()
}

pub fn inspect() -> Products {
    let mut products = Products::default();
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        for view in [KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
            let mut key = null_mut();
            // SAFETY: fixed read-only branch. key is closed once after enumeration.
            let status = unsafe {
                RegOpenKeyExW(
                    hive,
                    w!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"),
                    0,
                    KEY_ENUMERATE_SUB_KEYS | KEY_QUERY_VALUE | view,
                    &mut key,
                )
            };
            if status != ERROR_SUCCESS {
                continue;
            }
            for index in 0..8192 {
                let mut subkey = [0u16; 256];
                let mut len = subkey.len() as u32;
                // SAFETY: RegEnumKeyExW writes up to len UTF-16 units including NUL.
                let status = unsafe {
                    RegEnumKeyExW(
                        key,
                        index,
                        subkey.as_mut_ptr(),
                        &mut len,
                        null(),
                        null_mut(),
                        null_mut(),
                        null_mut(),
                    )
                };
                if status != ERROR_SUCCESS {
                    break;
                }
                if let Some(name) = text(key, &subkey, w!("DisplayName"))
                    && products.matching_product(&name).is_some()
                {
                    let version = text(key, &subkey, w!("DisplayVersion"));
                    products.observe(&name, version.as_deref());
                }
            }
            unsafe {
                RegCloseKey(key);
            }
        }
    }
    products
}

pub fn legacy_registered() -> Option<bool> {
    let mut complete = true;
    for hive in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        for view in [RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY] {
            let mut size = 0;
            // SAFETY: check the size/type of the default value only. No path is used.
            let status = unsafe {
                RegGetValueW(
                    hive,
                    w!("SOFTWARE\\Google\\Chrome\\NativeMessagingHosts\\ru.rtlabs.ifcplugin"),
                    null(),
                    view | RRF_RT_REG_SZ,
                    null_mut(),
                    null_mut(),
                    &mut size,
                )
            };
            match status {
                ERROR_SUCCESS if size > 2 => return Some(true),
                ERROR_SUCCESS | ERROR_FILE_NOT_FOUND => (),
                _ => complete = false,
            }
        }
    }
    complete.then_some(false)
}

pub fn is_provider(name: &str) -> bool {
    matches!(
        name,
        "Crypto-Pro GOST R 34.10-2001 Cryptographic Service Provider"
            | "Crypto-Pro GOST R 34.10-2012 Cryptographic Service Provider"
            | "Crypto-Pro GOST R 34.10-2012 Strong Cryptographic Service Provider"
    )
}

pub fn provider_registered() -> Option<bool> {
    for index in 0..1024 {
        let mut name = [0u16; 512];
        let mut size = size_of_val(&name) as u32;
        let mut kind = 0;
        // SAFETY: name is writable for size bytes. No provider is opened.
        if unsafe { CryptEnumProvidersW(index, null(), 0, &mut kind, name.as_mut_ptr(), &mut size) }
            == 0
        {
            return (unsafe { GetLastError() } == ERROR_NO_MORE_ITEMS).then_some(false);
        }
        let n = name.iter().position(|&c| c == 0)?;
        if is_provider(&String::from_utf16(&name[..n]).ok()?) {
            return Some(true);
        }
    }
    None
}
