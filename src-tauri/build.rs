fn main() {
    #[cfg(target_os = "macos")]
    {
        println!("cargo:rerun-if-changed=src/window_preview.m");
        cc::Build::new()
            .file("src/window_preview.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("window_preview");
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,ScreenCaptureKit");
    }
    tauri_build::build()
}
