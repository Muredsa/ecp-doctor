use std::{
    io::Write,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

fn origin() -> String {
    format!(
        "chrome-extension://{}/",
        include_str!("../../extension-id.txt").trim()
    )
}

const REQUEST: &[u8] = br#"{"v":1,"op":"diagnose"}"#;
const STORE_ORIGIN: &str = "chrome-extension://ekidijlodbhbgbihaahkgnchnmodhifa/";

fn frame(body: &[u8]) -> Vec<u8> {
    let mut bytes = (body.len() as u32).to_le_bytes().to_vec();
    bytes.extend_from_slice(body);
    bytes
}

fn exchange(args: &[&str], bytes: &[u8], keep_open: bool) -> std::process::Output {
    let mut process = Command::new(env!("CARGO_BIN_EXE_ecp-doctor"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = process.stdin.take().unwrap();
    if let Err(e) = stdin.write_all(bytes) {
        assert_eq!(e.kind(), std::io::ErrorKind::BrokenPipe);
    }
    if !keep_open {
        drop(stdin);
    }
    let start = Instant::now();
    while process.try_wait().unwrap().is_none() {
        if start.elapsed() > Duration::from_secs(8) {
            process.kill().unwrap();
            panic!("host hung");
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    process.wait_with_output().unwrap()
}

#[test]
fn aggregate_response_for_both_release_origins() {
    for caller in [origin().as_str(), STORE_ORIGIN] {
        assert_diagnosis(caller);
    }
}

fn assert_diagnosis(caller: &str) {
    let result = exchange(&[caller, "--parent-window=0"], &frame(REQUEST), true);
    assert!(result.status.success());
    assert!(result.stderr.is_empty());
    let bytes = &result.stdout;
    assert!((5..=4100).contains(&bytes.len()));
    assert_eq!(
        u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize,
        bytes.len() - 4
    );
    let response: serde_json::Value = serde_json::from_slice(&bytes[4..]).unwrap();
    assert_eq!(response["v"], 1);
    let map = response.as_object().unwrap();
    assert_eq!(map.len(), 13);
    for name in ["csp", "cades", "gov", "legacy", "rutoken", "drivers"] {
        let value = map.get(name).unwrap();
        if !value.is_null() {
            let text = value.as_str().unwrap();
            assert!(
                text == "present"
                    || (text.len() <= 32
                        && text.split('.').all(
                            |part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())
                        ))
            );
        }
    }
    for name in ["provider", "govRegistered", "legacyRegistered"] {
        let value = map.get(name).unwrap();
        assert!(value.is_null() || value.is_boolean());
    }
    for name in ["readers", "cards"] {
        let value = map.get(name).unwrap();
        assert!(value.is_null() || value.is_u64());
    }
    if !map.get("certs").unwrap().is_null() {
        let c = map["certs"].as_object().unwrap();
        assert_eq!(c.len(), 11);
        for name in [
            "total",
            "valid",
            "expired",
            "future",
            "soon",
            "bound",
            "signing",
            "trusted",
            "partial",
            "untrustedRoot",
            "candidates",
        ] {
            let number = c.get(name).unwrap();
            assert!(number.is_null() || number.is_u64());
        }
        let count = |name: &str| c[name].as_u64().unwrap();
        assert_eq!(
            count("total"),
            count("valid") + count("expired") + count("future")
        );
        assert!(count("soon") <= count("valid"));
    }
}

#[test]
fn rejects_other_origins_and_unexpected_arguments() {
    for args in [
        vec![],
        vec!["https://example.com/"],
        vec!["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/"],
        vec![STORE_ORIGIN.trim_end_matches('/')],
        vec![&format!("{STORE_ORIGIN}bad")],
        vec![&STORE_ORIGIN.to_ascii_uppercase()],
        vec![STORE_ORIGIN, &origin()],
        vec![&format!("{}bad", origin())],
        vec![&origin(), "--parent-window=-1"],
        vec![&origin(), "--parent-window=0", "extra"],
    ] {
        let output = exchange(&args, &frame(REQUEST), false);
        assert!(!output.status.success());
        assert!(output.stdout.is_empty() && output.stderr.is_empty());
    }
}

#[test]
fn rejects_frames_with_extra_fields_duplicate_keys_wrong_types_or_size() {
    for bytes in [
        vec![],
        vec![0; 4],
        vec![0xff; 4],
        vec![4, 0, 0, 0, 48],
        frame(&[0xff]),
        frame(&[b' '; 257]),
        frame(br#"{"v":1,"op":"run"}"#),
        frame(br#"{"v":1,"op":"diagnose","path":"foo"}"#),
        frame(br#"{"v":1,"v":1,"op":"diagnose"}"#),
        frame(br#"{"v":"1","op":"diagnose"}"#),
        frame(br#"{"v":2,"op":"diagnose"}"#),
        frame(br#"{"v":1,"op":"diagnose"}{}"#),
        frame(br#"[1,"diagnose"]"#),
    ] {
        let output = exchange(&[&origin()], &bytes, false);
        assert!(!output.status.success());
        assert!(output.stdout.is_empty() && output.stderr.is_empty());
    }
}

#[test]
fn watchdog_stops_stalled_input() {
    let result = exchange(&[&origin()], &[20, 0, 0, 0], true);
    assert_eq!(result.status.code(), Some(3));
    assert!(result.stdout.is_empty() && result.stderr.is_empty());
}
