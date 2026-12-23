//! «Настройки» HypeDE

mod account;
mod app;
mod apps;
mod dconf;
mod files;
mod gsettingsobject;
mod process;
mod qt;
mod sound;
mod storage;
mod system;
mod themes;
mod values;

fn main() {
    std::process::exit(app::run());
}
