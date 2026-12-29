use super::*;
use windows_sys::Win32::Security::{Credentials::*, Cryptography::*};

#[test]
fn exact_product_names_and_safe_versions() {
    let mut products = software::Products::default();
    products.observe("КриптоПро CSP SDK", Some("11.2"));
    products.observe("Адаптер Рутокен Плагин", Some("11.2"));
    products.observe("Расширение Госплагин", Some("11.2"));
    assert!(products.csp.is_none() && products.rutoken.is_none() && products.gov.is_none());
    products.observe("КриптоПро CSP", Some("5.0.13003"));
    products.observe("Драйверы Рутокен", Some("5.2.1.0"));
    products.observe("КриптоПро ЭЦП Browser plug-in", Some("2.0.15400"));
    products.observe(
        "Плагин пользователя систем электронного правительства (версия 3.1.1.0) x64",
        Some("3.1.1.0"),
    );
    products.observe("Госплагин", Some("version 2.5"));
    products.observe("Рутокен Плагин", None);
    assert_eq!(products.csp.as_deref(), Some("5.0.13003"));
    assert_eq!(products.cades.as_deref(), Some("2.0.15400"));
    assert_eq!(products.legacy.as_deref(), Some("3.1.1.0"));
    assert_eq!(products.gov.as_deref(), Some("present"));
    assert_eq!(products.drivers.as_deref(), Some("5.2.1.0"));
    assert_eq!(products.rutoken.as_deref(), Some("present"));
    products.observe("КриптоПро CSP", Some("5.0.13840"));
    assert_eq!(products.csp.as_deref(), Some("present"));
}

#[test]
fn gosplugin_is_distinct_from_old_ifc_installer() {
    let mut products = software::Products::default();
    products.observe("GosUslugiPlugin", Some("1.3.43.1"));
    assert_eq!(products.gov.as_deref(), Some("1.3.43.1"));
    assert!(products.legacy.is_none());
}

#[test]
fn only_matching_providers_count() {
    assert!(software::is_provider(
        "Crypto-Pro GOST R 34.10-2012 Strong Cryptographic Service Provider"
    ));
    assert!(!software::is_provider(
        "Unrelated Cryptographic Service Provider"
    ));
}

#[test]
fn reader_count_distinguishes_no_cards_and_unknown() {
    let names = [65, 0, 66, 0, 0];
    let states = cards::readers(&names).unwrap();
    assert_eq!(states.len(), 2);
    assert!(cards::readers(&[65, 0, 66]).is_none());
    assert_eq!(
        cards::present(&[SCARD_STATE_EMPTY, SCARD_STATE_PRESENT | SCARD_STATE_INUSE]),
        Some(1)
    );
    assert_eq!(cards::present(&[SCARD_STATE_EMPTY]), Some(0));
    assert_eq!(
        cards::present(&[SCARD_STATE_UNKNOWN, SCARD_STATE_PRESENT]),
        None
    );
    assert_eq!(cards::present(&[SCARD_STATE_UNAVAILABLE]), None);
}

#[test]
fn certificate_dates_use_inclusive_bounds() {
    use certificates::{Validity::*, validity};
    const DAY: u64 = 86400 * 10_000_000;
    assert_eq!(validity(10, 20, 9), Future);
    assert_eq!(validity(10, 20, 21), Expired);
    assert_eq!(validity(10, 20, 20), Soon);
    assert_eq!(validity(10, 30 * DAY + 10, 10), Soon);
    assert_eq!(validity(10, 30 * DAY + 11, 10), Valid);
}

#[test]
fn counts_require_one_certificate_with_all_properties() {
    use certificates::{Summary, Validity::*};
    let mut counts = Summary::empty();
    assert_eq!(counts.total, 0);
    counts.add(Expired, None, None, None);
    counts.add(Future, None, None, None);
    counts.add(Valid, Some(true), Some(false), Some(0));
    counts.add(Soon, Some(false), Some(true), Some(0));
    counts.add(
        Valid,
        Some(true),
        Some(true),
        Some(CERT_TRUST_IS_PARTIAL_CHAIN),
    );
    counts.add(
        Valid,
        Some(true),
        Some(true),
        Some(CERT_TRUST_IS_UNTRUSTED_ROOT),
    );
    assert_eq!(
        (
            counts.total,
            counts.valid,
            counts.soon,
            counts.expired,
            counts.future
        ),
        (6, 4, 1, 1, 1)
    );
    assert_eq!(
        (counts.bound, counts.signing, counts.trusted),
        (Some(3), Some(3), Some(2))
    );
    assert_eq!((counts.partial, counts.untrusted_root), (Some(1), Some(1)));
    assert_eq!(counts.candidates, Some(0));
    counts.add(Valid, Some(true), Some(true), Some(0));
    assert_eq!(counts.candidates, Some(1));
    counts.add(Valid, Some(true), Some(true), None);
    assert_eq!(counts.candidates, None);
    assert_eq!(counts.trusted, None);
    assert_eq!(counts.bound, Some(5));
}
