//! One private input/output buffer per WASM instance. No filesystem, WASI or host imports.
use std::{cell::RefCell, path::Path};
use serde_json::Value;
thread_local! { static BUFFER: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())}; }

#[no_mangle]
pub extern "C" fn reserve_input(size: u32) -> u32 {
    if !(1..=2_097_152).contains(&size) { return 0; }
    BUFFER.with_borrow_mut(|buf| {
        buf.resize(size as usize, 0);
        buf.as_mut_ptr() as u32
    })
}

// JS copies bytes first. No external pointer is accepted, even for malformed requests.
#[no_mangle]
pub extern "C" fn process_input() -> u32 {
    BUFFER.with_borrow_mut(|buf| {
        let Ok(q) = serde_json::from_slice::<Value>(buf) else {return 0};
        if !matches!(q["op"].as_str(),Some("ping"|"guard"|"dedupe"|"ats"|"analyze"|"skills"|"rules"|"profile"|"score"|"tailor"|"readiness")) {return 0;}
        let result = super::handle(&q, Path::new(""));
        buf.clear();
        if serde_json::to_writer(&mut *buf, &result).is_err() {return 0;}
        buf.len() as u32
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> u32 {
    BUFFER.with_borrow(|buf| buf.as_ptr() as u32)
}
