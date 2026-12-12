const COMMANDS: &[&str] = &["load", "save", "reset"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
