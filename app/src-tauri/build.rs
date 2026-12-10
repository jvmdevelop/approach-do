fn main() {
    println!("cargo:rerun-if-env-changed=MYDOC_GATEWAY_URL");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        println!("cargo:rerun-if-changed=gen/apple/gateway.url");
        if let Ok(url) = std::fs::read_to_string("gen/apple/gateway.url") {
            println!("cargo:rustc-env=MYDOC_GATEWAY_URL={}", url.trim());
        }
    }
    tauri_build::build()
}
