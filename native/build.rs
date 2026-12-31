use std::{env, fmt::Write, fs, path::Path};

/// The arcana icons are not in the game database; front/scripts/build-data.mjs writes them.
fn arcana_icons() {
    let dir = Path::new("../front/public/icons/arcana");
    println!("cargo:rerun-if-changed={}", dir.display());
    let mut code = String::from("pub const ARCANA: &[(i32, &[u8])] = &[\n");
    for f in fs::read_dir(dir).into_iter().flatten().flatten() {
        let id = f.file_name().to_string_lossy().strip_prefix("icon_arcana_").and_then(|n| n.strip_suffix(".png")?.parse::<i32>().ok());
        if let (Some(id), Ok(path)) = (id, f.path().canonicalize()) {
            let _ = writeln!(code, "({id}, include_bytes!({path:?})),");
        }
    }
    code.push_str("];\n");
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("arcana.rs"), code).unwrap();
}

/// What Task Manager and the taskbar show; tools/build-icons.ps1 makes the icon.
fn exe_resource() {
    let icon = "../assets/out/mogugi.ico";
    println!("cargo:rerun-if-changed={icon}");
    let mut r = winresource::WindowsResource::new();
    r.set("ProductName", "mogugi").set("FileDescription", "mogugi");
    if Path::new(icon).exists() {
        r.set_icon(icon);
    }
    r.compile().expect("the Windows SDK has rc.exe");
}

fn main() {
    // The Slint compiler recurses deeply; a debug build overflows the default stack.
    std::thread::Builder::new().stack_size(64 << 20).spawn(run).expect("start a thread").join().expect("build script");
}

fn run() {
    arcana_icons();
    exe_resource();
    let config = slint_build::CompilerConfiguration::new().with_style("fluent-dark".into());
    slint_build::compile_with_config("ui/app.slint", config).expect("the UI compiles");
}
