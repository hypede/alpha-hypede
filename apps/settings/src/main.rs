//! «Настройки» HypeDE

mod account;
mod app;
mod files;
mod gsettingsobject;
mod qt;
mod sound;
mod values;

fn main() {
    std::process::exit(app::run());
}
