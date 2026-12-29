use serde::{Deserialize, Serialize};
use std::{
    io::{self, Read, Write},
    process::ExitCode,
    time::Duration,
};

mod cards;
mod certificates;
mod software;
#[cfg(test)]
mod tests;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    v: u8,
    op: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Response {
    v: u8,
    #[serde(flatten)]
    products: software::Products,
    provider: Option<bool>,
    gov_registered: Option<bool>,
    legacy_registered: Option<bool>,
    readers: Option<u32>,
    cards: Option<u32>,
    certs: Option<certificates::Summary>,
}

fn allowed_caller() -> bool {
    let ids = [
        include_str!("../../extension-id.txt").trim(),
        include_str!("../../store-extension-id.txt").trim(),
    ];
    let mut args = std::env::args_os().skip(1);
    let Some(origin) = args.next() else {
        return false;
    };
    let Some(id) = origin
        .to_str()
        .and_then(|s| s.strip_prefix("chrome-extension://"))
        .and_then(|s| s.strip_suffix('/'))
    else {
        return false;
    };
    if id.len() != 32 || !id.bytes().all(|b| (b'a'..=b'p').contains(&b)) || !ids.contains(&id) {
        return false;
    }
    if let Some(arg) = args.next() {
        let Some(handle) = arg
            .to_str()
            .and_then(|s| s.strip_prefix("--parent-window="))
        else {
            return false;
        };
        if !handle.bytes().all(|b| b.is_ascii_digit()) || handle.parse::<usize>().is_err() {
            return false;
        }
    }
    args.next().is_none()
}

fn read_request(mut input: impl Read) -> Option<()> {
    let mut header = [0; 4];
    input.read_exact(&mut header).ok()?;
    let length = u32::from_le_bytes(header) as usize;
    let mut buffer = [0; 256];
    let data = buffer.get_mut(..length)?;
    input.read_exact(data).ok()?;
    // Serde also accepts a struct encoded as a sequence. Only accept an object.
    if !data.trim_ascii_start().starts_with(b"{") {
        return None;
    }
    let request: Request = serde_json::from_slice(data).ok()?;
    (request.v == 1 && request.op == "diagnose").then_some(())
}

fn respond(mut output: impl Write) -> Option<()> {
    let (readers, cards) = cards::inspect();
    let response = Response {
        v: 1,
        products: software::inspect(),
        provider: software::provider_registered(),
        // The registration for IFCPlugin does not prove registration of Госплагин.
        gov_registered: None,
        legacy_registered: software::legacy_registered(),
        readers,
        cards,
        certs: certificates::inspect(),
    };
    let bytes = serde_json::to_vec(&response).ok()?;
    if bytes.len() > 4096 {
        return None;
    }
    output.write_all(&(bytes.len() as u32).to_le_bytes()).ok()?;
    output.write_all(&bytes).ok()?;
    output.flush().ok()
}

fn main() -> ExitCode {
    if !allowed_caller() {
        return ExitCode::from(2);
    }
    // The entire process is disposable, including blocked pipe and Win32 calls.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(6));
        std::process::exit(3);
    });
    if read_request(io::stdin().lock()).is_none() {
        return ExitCode::from(2);
    }
    if respond(io::stdout().lock()).is_some() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
