use serde::Serialize;
use std::ptr::{null, null_mut};
use windows_sys::{
    Win32::{
        Foundation::{CRYPT_E_NOT_FOUND, ERROR_SUCCESS, FILETIME, GetLastError},
        Security::Cryptography::*,
        System::SystemInformation::GetSystemTimeAsFileTime,
    },
    core::w,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub total: u32,
    pub valid: u32,
    pub expired: u32,
    pub future: u32,
    pub soon: u32,
    pub bound: Option<u32>,
    pub signing: Option<u32>,
    pub trusted: Option<u32>,
    pub partial: Option<u32>,
    pub untrusted_root: Option<u32>,
    pub candidates: Option<u32>,
}

#[derive(Debug, PartialEq)]
pub enum Validity {
    Expired,
    Future,
    Soon,
    Valid,
}

pub fn validity(start: u64, end: u64, now: u64) -> Validity {
    const THIRTY_DAYS: u64 = 30 * 86400 * 10_000_000;
    if end < now {
        Validity::Expired
    } else if start > now {
        Validity::Future
    } else if end - now <= THIRTY_DAYS {
        Validity::Soon
    } else {
        Validity::Valid
    }
}

fn ticks(time: FILETIME) -> u64 {
    u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime)
}

fn tally(count: &mut Option<u32>, test: Option<bool>) {
    *count = count.zip(test).map(|(n, matched)| n + u32::from(matched));
}

impl Summary {
    pub fn empty() -> Self {
        Self {
            total: 0,
            valid: 0,
            expired: 0,
            future: 0,
            soon: 0,
            bound: Some(0),
            signing: Some(0),
            trusted: Some(0),
            partial: Some(0),
            untrusted_root: Some(0),
            candidates: Some(0),
        }
    }

    pub fn add(
        &mut self,
        status: Validity,
        bound: Option<bool>,
        signing: Option<bool>,
        chain: Option<u32>,
    ) {
        self.total += 1;
        match status {
            Validity::Expired => {
                self.expired += 1;
                return;
            }
            Validity::Future => {
                self.future += 1;
                return;
            }
            Validity::Soon => self.soon += 1,
            Validity::Valid => (),
        }
        self.valid += 1;
        let trusted = chain.map(|c| c == 0);
        tally(&mut self.bound, bound);
        tally(&mut self.signing, signing);
        tally(&mut self.trusted, trusted);
        tally(
            &mut self.partial,
            chain.map(|c| c & CERT_TRUST_IS_PARTIAL_CHAIN != 0),
        );
        tally(
            &mut self.untrusted_root,
            chain.map(|c| c & CERT_TRUST_IS_UNTRUSTED_ROOT != 0),
        );
        let candidate = bound
            .zip(signing)
            .zip(trusted)
            .map(|((a, b), c)| a && b && c);
        tally(&mut self.candidates, candidate);
    }
}

// Only ask for the size of the provider metadata. Never read the container name.
fn binding(cert: &CERT_CONTEXT) -> Option<bool> {
    let mut size = 0;
    // SAFETY: context is owned by the store enumerator, no output buffer.
    if unsafe {
        CertGetCertificateContextProperty(cert, CERT_KEY_PROV_INFO_PROP_ID, null_mut(), &mut size)
    } != 0
    {
        Some(size > 0)
    } else {
        (unsafe { GetLastError() } == CRYPT_E_NOT_FOUND as u32).then_some(false)
    }
}

fn signing_usage(cert: &CERT_CONTEXT) -> Option<bool> {
    let mut usage = 0;
    // SAFETY: the info pointer is valid until the next enumeration call.
    if unsafe { CertGetIntendedKeyUsage(cert.dwCertEncodingType, cert.pCertInfo, &mut usage, 1) }
        != 0
    {
        Some(
            u32::from(usage) & (CERT_DIGITAL_SIGNATURE_KEY_USAGE | CERT_NON_REPUDIATION_KEY_USAGE)
                != 0,
        )
    } else {
        // No Key Usage extension means this field imposes no usage restriction.
        (unsafe { GetLastError() } == ERROR_SUCCESS).then_some(true)
    }
}

fn offline_chain(cert: &CERT_CONTEXT, now: &FILETIME) -> Option<u32> {
    let params = CERT_CHAIN_PARA {
        cbSize: size_of::<CERT_CHAIN_PARA>() as u32,
        ..Default::default()
    };
    let flags = CERT_CHAIN_CACHE_ONLY_URL_RETRIEVAL
        | CERT_CHAIN_DISABLE_AUTH_ROOT_AUTO_UPDATE
        | CERT_CHAIN_DISABLE_AIA;
    let mut chain = null_mut();
    // SAFETY: the default current-user engine borrows the context and returns a chain
    // owned by this function. No revocation requests, network retrieval or root update.
    unsafe {
        if CertGetCertificateChain(
            null_mut(),
            cert,
            now,
            null_mut(),
            &params,
            flags,
            null(),
            &mut chain,
        ) == 0
            || chain.is_null()
        {
            return None;
        }
        let status = (*chain).TrustStatus.dwErrorStatus;
        CertFreeCertificateChain(chain);
        Some(status)
    }
}

pub fn inspect() -> Option<Summary> {
    let flags =
        CERT_STORE_READONLY_FLAG | CERT_STORE_OPEN_EXISTING_FLAG | CERT_SYSTEM_STORE_CURRENT_USER;
    // SAFETY: the provider expects a NUL-terminated UTF-16 store name.
    let store = unsafe { CertOpenStore(CERT_STORE_PROV_SYSTEM_W, 0, 0, flags, w!("MY").cast()) };
    if store.is_null() {
        return None;
    }
    let mut now = FILETIME::default();
    unsafe {
        GetSystemTimeAsFileTime(&mut now);
    }
    let mut counts = Summary::empty();
    let mut current = null_mut();
    let result = loop {
        // SAFETY: each call releases the previous context (also on exhaustion).
        current = unsafe { CertEnumCertificatesInStore(store, current) };
        if current.is_null() {
            break (unsafe { GetLastError() } == CRYPT_E_NOT_FOUND as u32).then_some(counts);
        }
        // SAFETY: the enumerator owns the certificate and its decoded info for this iteration.
        let cert = unsafe { &*current };
        if cert.pCertInfo.is_null() || counts.total >= 1_000_000 {
            unsafe {
                CertFreeCertificateContext(current);
            }
            break None;
        }
        let info = unsafe { &*cert.pCertInfo };
        let state = validity(ticks(info.NotBefore), ticks(info.NotAfter), ticks(now));
        if matches!(state, Validity::Soon | Validity::Valid) {
            counts.add(
                state,
                binding(cert),
                signing_usage(cert),
                offline_chain(cert, &now),
            );
        } else {
            counts.add(state, None, None, None);
        }
    };
    unsafe {
        CertCloseStore(store, 0);
    }
    result
}
