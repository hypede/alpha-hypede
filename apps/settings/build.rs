//! Сборка «Настроек»: QML, перевод и то, что ещё осталось на C++.

use std::{env, fs, path::PathBuf, process::Command};

use cxx_qt_build::{CxxQtBuilder, QResource, QResources, QmlFile, QmlModule};
use qt_build_utils::QResourceFile;

/// Модули, уже переписанные на Rust.
const RUST: &[&str] = &["account", "gsettingsobject", "sound"];

/// Классы на C++, которые ещё не переписаны, и мост к модулям KDE.
const CPP: &[&str] = &[
    "app", "mainwindow", "kcmhost", "system", "displays", "network", "bluetooth",
];

const KDE: &[&str] = &["KCMUtils", "KCMUtilsCore", "KColorScheme", "KConfig", "KConfigCore", "KCoreAddons"];

fn main() {
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let prefix = env::var("PREFIX").unwrap_or_else(|_| "/usr".into());
    println!("cargo::rerun-if-env-changed=PREFIX");
    println!("cargo::rustc-env=HYPEDE_DATADIR={prefix}/share/hypede");

    let mut qml: Vec<_> = fs::read_dir("qml").unwrap().map(|e| e.unwrap().path()).collect();
    qml.sort();
    let files = qml.iter().filter(|p| p.extension().is_some_and(|e| e == "qml")).map(|path| {
        let singleton = path.ends_with("Theme.qml") || path.ends_with("Catalog.qml");
        QmlFile::from(path).singleton(singleton)
    });

    let translations = ["ru", "uk", "de"].map(|lang| {
        let ts = format!("translations/hypede-settings_{lang}.ts");
        let name = format!("hypede-settings_{lang}.qm");
        println!("cargo::rerun-if-changed={ts}");
        let status = Command::new("/usr/lib/qt6/bin/lrelease").args(["-silent", &ts, "-qm"]).arg(out.join(&name)).status();
        assert!(status.is_ok_and(|s| s.success()), "lrelease: {ts}");
        QResourceFile::new(out.join(&name)).alias(name)
    });

    let gio = Command::new("pkg-config").args(["--cflags-only-I", "gio-2.0"]).output().expect("pkg-config");
    let gio: Vec<_> = String::from_utf8(gio.stdout).unwrap().split_whitespace().map(|f| f[2..].to_owned()).collect();

    let mut builder = CxxQtBuilder::new_qml_module(QmlModule::new("HypeSettings").version(1, 0).qml_files(files))
        .files(RUST.iter().chain(&["app", "qt", "values"]).map(|m| format!("src/{m}.rs")))
        .cpp_files(CPP.iter().flat_map(|c| [format!("src/{c}.h"), format!("src/{c}.cpp")]))
        .qrc_resources(["qml/SearchEngine.js"])
        .qrc_resources(QResources::new().resource(QResource::new().prefix("/i18n").files(translations)));
    for module in ["Gui", "Widgets", "Quick", "QuickWidgets", "QuickControls2", "DBus"] {
        builder = builder.qt_module(module);
    }
    let builder = unsafe {
        builder.cc_builder(move |cc| {
            cc.std("c++20").include("src").includes(&gio).include("/usr/include/KF6");
            cc.includes(KDE.iter().map(|k| format!("/usr/include/KF6/{k}")));
            cc.define("QT_NO_KEYWORDS", None);
            for (name, value) in [
                ("HYPEDE_VERSION", env!("CARGO_PKG_VERSION").to_owned()),
                ("HYPEDE_DATADIR", format!("{prefix}/share/hypede")),
                ("HYPEDE_LIBEXECDIR", format!("{prefix}/lib/hypede")),
            ] {
                cc.define(name, format!("\"{value}\"").as_str());
            }
        })
    };
    builder.build();

    for lib in ["KF6KCMUtils", "KF6KCMUtilsCore", "KF6ColorScheme", "KF6ConfigCore", "KF6CoreAddons", "gio-2.0", "gobject-2.0", "glib-2.0"] {
        println!("cargo::rustc-link-lib={lib}");
    }
}
