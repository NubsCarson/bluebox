use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use url::Url;

pub const DEFAULT_SERVER_URL: &str = "https://app.blueboxphone.com";
const SETTINGS_FILENAME: &str = "settings.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    #[serde(default = "default_server_url")]
    pub server_url: String,
    #[serde(default = "default_true")]
    pub auto_connect: bool,
    #[serde(default = "default_true")]
    pub notifications_enabled: bool,
    #[serde(default)]
    pub minimize_to_tray: bool,
}

fn default_server_url() -> String {
    DEFAULT_SERVER_URL.to_string()
}

fn default_true() -> bool {
    true
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            server_url: DEFAULT_SERVER_URL.to_string(),
            auto_connect: true,
            notifications_enabled: true,
            minimize_to_tray: false,
        }
    }
}

impl DesktopSettings {
    pub fn phone_url(&self) -> String {
        format!("{}/phone", self.server_url)
    }

    pub fn health_url(&self) -> String {
        format!("{}/v1/health", self.server_url)
    }

    pub fn account_url(&self) -> String {
        format!("{}/account", self.server_url)
    }

    pub fn validated(mut self) -> Result<Self, String> {
        self.server_url = normalize_server_url(&self.server_url)?;
        Ok(self)
    }
}

/// Validates and normalizes a Bluebox Cloud server URL down to its canonical origin.
///
/// Security rules:
/// - Remote servers MUST use `https://`.
/// - Plain `http://` is permitted ONLY for local loopback (`localhost`, `127.0.0.1`, `[::1]`).
/// - Embedded username/password credentials, queries, fragments, and non-root paths are rejected.
pub fn normalize_server_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Server URL cannot be empty.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| {
        "Enter a full server URL starting with https:// (for example https://app.blueboxphone.com)."
            .to_string()
    })?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Server URL must not include embedded credentials.".to_string());
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "Server URL must include a valid host name.".to_string())?;
    let host_lower = host.to_ascii_lowercase();

    match parsed.scheme() {
        "https" => {}
        "http" => {
            let is_loopback =
                host_lower == "localhost" || host_lower == "127.0.0.1" || host_lower == "[::1]";
            if !is_loopback {
                return Err(
                    "Remote Bluebox servers must use https:// (http:// is allowed only for localhost / 127.0.0.1)."
                        .to_string(),
                );
            }
        }
        other => {
            return Err(format!(
                "Unsupported URL scheme '{other}://'. Use https:// (or http://localhost for local development)."
            ));
        }
    }

    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Server URL should be an origin only (no query string or fragment).".to_string());
    }

    let path = parsed.path();
    if !path.is_empty() && path != "/" && path != "/phone" && path != "/phone/" {
        return Err(
            "Enter the Bluebox server origin (for example https://app.blueboxphone.com)."
                .to_string(),
        );
    }

    let mut origin = format!("{}://{}", parsed.scheme(), host_lower);
    if let Some(port) = parsed.port() {
        origin.push(':');
        origin.push_str(&port.to_string());
    }
    Ok(origin)
}

pub fn settings_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SETTINGS_FILENAME)
}

pub fn load_settings_from_dir(config_dir: &Path) -> DesktopSettings {
    let path = settings_file_path(config_dir);
    let Ok(raw) = fs::read_to_string(&path) else {
        return DesktopSettings::default();
    };
    let Ok(parsed) = serde_json::from_str::<DesktopSettings>(&raw) else {
        return DesktopSettings::default();
    };
    parsed.validated().unwrap_or_default()
}

pub fn save_settings_to_dir(
    config_dir: &Path,
    settings: DesktopSettings,
) -> Result<DesktopSettings, String> {
    let clean = settings.validated()?;
    fs::create_dir_all(config_dir)
        .map_err(|err| format!("Failed to create settings directory: {err}"))?;
    let path = settings_file_path(config_dir);
    let json = serde_json::to_string_pretty(&clean)
        .map_err(|err| format!("Failed to encode settings: {err}"))?;
    fs::write(&path, format!("{json}\n"))
        .map_err(|err| format!("Failed to write settings file: {err}"))?;
    Ok(clean)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        std::env::temp_dir().join(format!("bluebox-desktop-{label}-{nanos}"))
    }

    #[test]
    fn normalizes_valid_https_and_loopback_urls() {
        assert_eq!(
            normalize_server_url("https://app.blueboxphone.com/").unwrap(),
            "https://app.blueboxphone.com"
        );
        assert_eq!(
            normalize_server_url("  https://APP.BlueboxPhone.com/phone  ").unwrap(),
            "https://app.blueboxphone.com"
        );
        assert_eq!(
            normalize_server_url("https://staging.blueboxphone.com:8443/").unwrap(),
            "https://staging.blueboxphone.com:8443"
        );
        assert_eq!(
            normalize_server_url("http://127.0.0.1:4290").unwrap(),
            "http://127.0.0.1:4290"
        );
        assert_eq!(
            normalize_server_url("http://localhost:5173/").unwrap(),
            "http://localhost:5173"
        );
    }

    #[test]
    fn rejects_insecure_or_malformed_server_urls() {
        assert!(normalize_server_url("").is_err());
        assert!(normalize_server_url("http://app.blueboxphone.com").is_err());
        assert!(normalize_server_url("javascript:alert(1)").is_err());
        assert!(normalize_server_url("file:///etc/passwd").is_err());
        assert!(normalize_server_url("https://user:pass@app.blueboxphone.com").is_err());
        assert!(normalize_server_url("https://app.blueboxphone.com?foo=bar").is_err());
        assert!(normalize_server_url("https://app.blueboxphone.com/unexpected/path").is_err());
    }

    #[test]
    fn saves_and_loads_settings_round_trip() {
        let dir = unique_temp_dir("settings-roundtrip");
        let saved = save_settings_to_dir(
            &dir,
            DesktopSettings {
                server_url: "https://staging.blueboxphone.com/".to_string(),
                auto_connect: false,
                notifications_enabled: true,
                minimize_to_tray: true,
            },
        )
        .expect("save should succeed");
        assert_eq!(saved.server_url, "https://staging.blueboxphone.com");
        assert_eq!(saved.phone_url(), "https://staging.blueboxphone.com/phone");
        assert_eq!(
            saved.health_url(),
            "https://staging.blueboxphone.com/v1/health"
        );

        let loaded = load_settings_from_dir(&dir);
        assert_eq!(loaded, saved);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_settings_file_falls_back_to_defaults() {
        let dir = unique_temp_dir("settings-corrupt");
        fs::create_dir_all(&dir).unwrap();
        fs::write(settings_file_path(&dir), "{ not valid json").unwrap();

        let loaded = load_settings_from_dir(&dir);
        assert_eq!(loaded, DesktopSettings::default());

        let _ = fs::remove_dir_all(&dir);
    }
}
