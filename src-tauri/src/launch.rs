use std::path::Path;

pub const GAME_EXE: &str = "game_scarlett_master.exe";
pub const RUNTIME_EXE: &str = "bin\\larp.exe";

pub fn command_display(game: &Path, runtime: &Path) -> Option<String> {
    let game_exe = game.join(GAME_EXE);
    let runtime_exe = runtime.join(RUNTIME_EXE);
    if !game_exe.is_file() || !runtime_exe.is_file() {
        return None;
    }

    // Use the upstream Series S, automatic texture budget, and skip intro defaults.
    Some(format!(
        "& {} run {} --execute --console series-s -- -skipToIIS",
        powershell_path(&runtime_exe),
        powershell_path(&game_exe),
    ))
}

fn powershell_path(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "''"))
}
