use std::{env, fs};

const IOS_GATEWAY_FILE: &str = "gen/apple/gateway.url";

fn main() {
    println!("cargo:rerun-if-env-changed=MYDOC_GATEWAY_URL");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        embed_ios_gateway();
    }
    tauri_build::build()
}

fn embed_ios_gateway() {
    println!("cargo:rerun-if-changed={IOS_GATEWAY_FILE}");
    if let Ok(url) = fs::read_to_string(IOS_GATEWAY_FILE) {
        println!("cargo:rustc-env=MYDOC_GATEWAY_URL={}", url.trim());
    }
}
