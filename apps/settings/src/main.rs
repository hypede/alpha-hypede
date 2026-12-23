//! «Настройки» HypeDE

mod account;
mod app;
mod apps;
mod bluetooth;
mod bus;
mod dconf;
mod displays;
mod files;
mod gsettingsobject;
mod network;
mod process;
mod qt;
mod sound;
mod storage;
mod system;
mod themes;
mod values;
mod vpn;

fn main() {
    std::process::exit(app::run());
}
