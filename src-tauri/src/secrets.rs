//! API keys, stored in the operating system's credential store
//! (macOS Keychain, Windows Credential Manager, Linux Secret Service).

use keyring::{Entry, Error};

const SERVICE: &str = "com.readysnapprint.desktop";

/// Only these names may be read or written from the webview.
const ALLOWED: [&str; 2] = ["gemini_api_key", "openai_api_key"];

fn entry(name: &str) -> Result<Entry, String> {
    if !ALLOWED.contains(&name) {
        return Err(format!("Unknown secret: {name}"));
    }
    Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_secret(name: String) -> Result<Option<String>, String> {
    blocking(move || match entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    })
    .await
}

#[tauri::command]
pub async fn set_secret(name: String, value: String) -> Result<(), String> {
    blocking(move || entry(&name)?.set_password(&value).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn delete_secret(name: String) -> Result<(), String> {
    blocking(move || match entry(&name)?.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unknown_secret_names() {
        assert!(entry("something_else").is_err());
    }
}
