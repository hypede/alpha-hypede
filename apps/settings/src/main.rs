//! «Настройки» HypeDE

mod bluetooth;
mod bus;
mod displays;
mod network;
mod sound;
mod values;
mod vpn;

use std::ffi::{CString, c_char, c_int};

unsafe extern "C" {
    fn hypede_settings_main(argc: c_int, argv: *mut *mut c_char) -> c_int;
}

fn main() {
    let mut argv: Vec<_> = std::env::args_os().map(|a| CString::new(a.into_encoded_bytes()).unwrap().into_raw()).collect();
    let argc = argv.len() as c_int;
    argv.push(std::ptr::null_mut());
    std::process::exit(unsafe { hypede_settings_main(argc, argv.as_mut_ptr()) });
}
