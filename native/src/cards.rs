use std::ptr::{null, null_mut};
use windows_sys::Win32::{Foundation::SCARD_E_NO_READERS_AVAILABLE, Security::Credentials::*};

pub fn readers(names: &[u16]) -> Option<Vec<&[u16]>> {
    let mut rest = names;
    let mut result = Vec::new();
    while *rest.first()? != 0 {
        let length = rest.iter().position(|&c| c == 0)? + 1;
        result.push(&rest[..length]);
        rest = &rest[length..];
    }
    Some(result)
}

pub fn present(events: &[u32]) -> Option<u32> {
    let mut n = 0;
    for event in events {
        if event & (SCARD_STATE_UNKNOWN | SCARD_STATE_UNAVAILABLE | SCARD_STATE_IGNORE) != 0 {
            return None;
        }
        match event & (SCARD_STATE_PRESENT | SCARD_STATE_EMPTY) {
            SCARD_STATE_PRESENT => n += 1,
            SCARD_STATE_EMPTY => (),
            _ => return None,
        }
    }
    Some(n)
}

fn scan(context: usize) -> Option<(u32, Option<u32>)> {
    let mut length = 0;
    // SAFETY: valid user context; the first call requests only the required size.
    match unsafe { SCardListReadersW(context, null(), null_mut(), &mut length) } {
        SCARD_E_NO_READERS_AVAILABLE => return Some((0, Some(0))),
        0 if (2..=65_536).contains(&length) => (),
        _ => return None,
    }
    let mut names = vec![0u16; length as usize];
    // SAFETY: length is in UTF-16 code units. A hot unplug may invalidate the list.
    if unsafe { SCardListReadersW(context, null(), names.as_mut_ptr(), &mut length) } != 0 {
        return None;
    }
    let list = readers(names.get(..length as usize)?)?;
    if list.is_empty() {
        return Some((0, Some(0)));
    }
    let mut states: Vec<_> = list
        .iter()
        .map(|name| SCARD_READERSTATEW {
            szReader: name.as_ptr(),
            dwCurrentState: SCARD_STATE_UNAWARE,
            ..Default::default()
        })
        .collect();
    let count = states.len() as u32;
    // SAFETY: all names remain alive, NUL-terminated, for the synchronous call.
    // Zero timeout is a snapshot. Never establish a connection to a card.
    if unsafe { SCardGetStatusChangeW(context, 0, states.as_mut_ptr(), count) } != 0 {
        return Some((count, None));
    }
    let events: Vec<_> = states.iter().map(|s| s.dwEventState).collect();
    Some((count, present(&events)))
}

pub fn inspect() -> (Option<u32>, Option<u32>) {
    let mut context = 0;
    // SAFETY: no reserved parameters. Release only an established context.
    if unsafe { SCardEstablishContext(SCARD_SCOPE_USER, null(), null(), &mut context) } != 0 {
        return (None, None);
    }
    let snapshot = scan(context);
    unsafe {
        SCardReleaseContext(context);
    }
    snapshot.map_or((None, None), |(readers, cards)| (Some(readers), cards))
}
