//! Standalone Windows process used only by the lifecycle test.
use std::{env, fs, process, thread, time::Duration};

fn main() {
    let args: Vec<_> = env::args().skip(1).collect();
    if args == ["run", "--help"] {
        fs::write("ps5-help.txt", []).unwrap();
        println!("Options:");
        if !cfg!(stock_runtime) {
            println!("      --preset <PRESET>\n          Graphics preset\n\n          [possible values: ps5-pro]");
        }
        println!("      --console <CONSOLE>  [possible values: series-x, series-s]\n  -h, --help");
        return;
    }
    if args.first().is_some_and(|s| s == "nv-profile") {
        return;
    }
    if args.first().is_some_and(|s| s == "child") {
        println!("synthetic child {}", process::id());
        fs::write("child.pid", process::id().to_string()).unwrap();
        loop {
            eprintln!("synthetic child tick");
            thread::sleep(Duration::from_millis(100));
        }
    }
    fs::write("root.pid", process::id().to_string()).unwrap();
    println!("synthetic root {}", process::id());
    if args.first().is_some_and(|s| s == "run") {
        fs::write("args.txt", args.join("\n")).unwrap();
        fs::write("data-path.txt", env::var("LARP_DATA_DIR").unwrap()).unwrap();
        let _child = process::Command::new(env::current_exe().unwrap())
            .arg("child")
            .spawn()
            .unwrap();
    }
    while !std::path::Path::new("root-exit").exists() {
        thread::sleep(Duration::from_millis(50));
    }
}
