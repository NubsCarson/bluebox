use serde::{Deserialize, Serialize};
use std::env;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

const CLI_PROBE_TIMEOUT_SECS: u64 = 4;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliDetectionResult {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub supports_cloud_calls: bool,
    pub cloud_key_present: bool,
    pub platform: String,
    pub sample_cloud_command: String,
    pub install_hint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliCloudStatusResult {
    pub ok: bool,
    pub cli_path: Option<String>,
    pub summary: String,
    pub output: Option<String>,
}

pub fn candidate_binary_names() -> Vec<&'static str> {
    if cfg!(target_os = "windows") {
        vec!["bluebox.exe", "bluebox.cmd", "bluebox.bat", "bluebox"]
    } else {
        vec!["bluebox"]
    }
}

pub fn search_directories() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path_os) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&path_os));
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = env::var("APPDATA") {
            dirs.push(PathBuf::from(&appdata).join("npm"));
        }
        if let Ok(local_appdata) = env::var("LOCALAPPDATA") {
            dirs.push(PathBuf::from(&local_appdata).join("pnpm"));
            dirs.push(PathBuf::from(&local_appdata).join("Programs").join("bluebox"));
        }
        if let Ok(profile) = env::var("USERPROFILE") {
            dirs.push(PathBuf::from(&profile).join(".local").join("bin"));
            dirs.push(PathBuf::from(&profile).join(".bluebox").join("bin"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = env::var("HOME") {
            dirs.push(PathBuf::from(&home).join(".local").join("bin"));
            dirs.push(PathBuf::from(&home).join(".bluebox").join("bin"));
            dirs.push(PathBuf::from(&home).join(".npm-global").join("bin"));
            dirs.push(
                PathBuf::from(&home)
                    .join(".local")
                    .join("share")
                    .join("pnpm"),
            );
        }
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
    }

    dirs
}

fn is_usable_executable(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = path.metadata() {
            return (meta.permissions().mode() & 0o111) != 0;
        }
        false
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn find_executable_in_dirs(dirs: &[PathBuf], names: &[&str]) -> Option<PathBuf> {
    for dir in dirs {
        if dir.as_os_str().is_empty() {
            continue;
        }
        for name in names {
            let candidate = dir.join(name);
            if is_usable_executable(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Checks only for existence of a local Bluebox CLI hosted key file without reading any secret content.
pub fn has_local_cloud_key() -> bool {
    let mut candidates = Vec::new();
    if let Ok(dir) = env::var("BLUEBOX_DATA_DIR") {
        candidates.push(PathBuf::from(dir).join("cloud-key.json"));
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = env::var("APPDATA") {
            candidates.push(PathBuf::from(&appdata).join("bluebox").join("cloud-key.json"));
        }
        if let Ok(profile) = env::var("USERPROFILE") {
            candidates.push(PathBuf::from(&profile).join(".bluebox").join("cloud-key.json"));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(home) = env::var("HOME") {
            candidates.push(PathBuf::from(&home).join(".bluebox").join("cloud-key.json"));
            candidates.push(
                PathBuf::from(&home)
                    .join(".local")
                    .join("share")
                    .join("bluebox")
                    .join("cloud-key.json"),
            );
        }
    }
    candidates.iter().any(|p| p.is_file())
}

pub fn platform_install_hint() -> String {
    if cfg!(target_os = "windows") {
        "Install Node 26+ and run `npm install -g @blueboxphone/cli` (or install from https://blueboxphone.com/get), then run `bluebox key add` to enable `bluebox call live --cloud`.".to_string()
    } else {
        "Install with `curl -fsSL https://blueboxphone.com/install.sh | sh`, then run `bluebox key add` to place Cloud Phone calls from your terminal with `--cloud`.".to_string()
    }
}

pub fn format_cloud_call_command(to: &str, objective: &str) -> String {
    let clean_to: String = to
        .chars()
        .filter(|c| !c.is_control() && *c != '"' && *c != '`')
        .collect();
    let clean_obj: String = objective
        .chars()
        .filter(|c| !c.is_control() && *c != '"' && *c != '`')
        .collect();
    format!(
        "bluebox call live --cloud --to \"{}\" --objective \"{}\"",
        clean_to.trim(),
        clean_obj.trim()
    )
}

async fn run_cli_capture(binary: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new(binary);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        // Prevent flashing console window when probing bluebox.cmd / bluebox.exe on Windows.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = tokio::time::timeout(Duration::from_secs(CLI_PROBE_TIMEOUT_SECS), cmd.output())
        .await
        .ok()?
        .ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !stdout.is_empty() {
        Some(stdout)
    } else if !stderr.is_empty() {
        Some(stderr)
    } else {
        None
    }
}

fn parse_first_line(raw: Option<String>) -> Option<String> {
    raw.and_then(|text| {
        text.lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(|line| line.chars().take(120).collect())
    })
}

/// Scrubs any `bbx_key_...` style API key tokens if a CLI ever echoed one.
pub fn redact_sensitive_tokens(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(idx) = rest.find("bbx_key_") {
        result.push_str(&rest[..idx]);
        result.push_str("bbx_key_[REDACTED]");
        let after = &rest[idx + "bbx_key_".len()..];
        let skip = after
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'-')
            .count();
        rest = &after[skip..];
    }
    result.push_str(rest);
    result
}

pub async fn detect_bluebox_cli() -> CliDetectionResult {
    let dirs = search_directories();
    let names = candidate_binary_names();
    let found_path = find_executable_in_dirs(&dirs, &names);
    let cloud_key_present = has_local_cloud_key();
    let sample_cloud_command =
        format_cloud_call_command("+14155550199", "Ask if they have a table for 4 Friday at 7");

    let Some(binary) = found_path else {
        return CliDetectionResult {
            found: false,
            path: None,
            version: None,
            supports_cloud_calls: false,
            cloud_key_present,
            platform: env::consts::OS.to_string(),
            sample_cloud_command,
            install_hint: platform_install_hint(),
        };
    };

    let version_raw = run_cli_capture(&binary, &["--version"]).await;
    let call_help = run_cli_capture(&binary, &["call", "--help"])
        .await
        .unwrap_or_default();
    let supports_cloud_calls = call_help.contains("--cloud");

    CliDetectionResult {
        found: true,
        path: Some(binary.display().to_string()),
        version: parse_first_line(version_raw),
        supports_cloud_calls,
        cloud_key_present,
        platform: env::consts::OS.to_string(),
        sample_cloud_command,
        install_hint: platform_install_hint(),
    }
}

pub async fn check_cli_cloud_status() -> CliCloudStatusResult {
    let dirs = search_directories();
    let names = candidate_binary_names();
    let Some(binary) = find_executable_in_dirs(&dirs, &names) else {
        return CliCloudStatusResult {
            ok: false,
            cli_path: None,
            summary: "Bluebox CLI was not found on PATH.".to_string(),
            output: None,
        };
    };

    match run_cli_capture(&binary, &["key", "status"]).await {
        Some(out) => {
            let safe = redact_sensitive_tokens(&out);
            let first = safe
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("CLI responded.")
                .to_string();
            CliCloudStatusResult {
                ok: !safe.to_ascii_lowercase().contains("not signed in"),
                cli_path: Some(binary.display().to_string()),
                summary: first,
                output: Some(safe.chars().take(600).collect()),
            }
        }
        None => CliCloudStatusResult {
            ok: false,
            cli_path: Some(binary.display().to_string()),
            summary: "Bluebox CLI timed out or returned no output for `key status`.".to_string(),
            output: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        std::env::temp_dir().join(format!("bluebox-cli-test-{label}-{nanos}"))
    }

    #[test]
    fn formats_cloud_call_command_safely() {
        let cmd = format_cloud_call_command("+14155550199\n", "Ask \"hours\" `now`");
        assert_eq!(
            cmd,
            "bluebox call live --cloud --to \"+14155550199\" --objective \"Ask hours now\""
        );
    }

    #[test]
    fn redacts_api_keys_from_cli_output() {
        let raw = "Key bbx_key_abc123XYZ_998877 is active on app.blueboxphone.com";
        let safe = redact_sensitive_tokens(raw);
        assert_eq!(
            safe,
            "Key bbx_key_[REDACTED] is active on app.blueboxphone.com"
        );
    }

    #[test]
    fn returns_none_for_empty_or_missing_dirs() {
        let dir = unique_temp_dir("missing-cli");
        let names = candidate_binary_names();
        assert!(!names.is_empty());
        assert_eq!(find_executable_in_dirs(&[dir], &names), None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn finds_and_probes_fake_cli_executable() {
        use std::os::unix::fs::PermissionsExt;

        let dir = unique_temp_dir("fake-cli");
        fs::create_dir_all(&dir).unwrap();
        let bin = dir.join("bluebox");
        fs::write(
            &bin,
            "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then echo 'bluebox 0.1.1'; exit 0; fi\nif [ \"$1\" = \"call\" ]; then echo 'Usage: bluebox call live --cloud --to <num>'; exit 0; fi\n",
        )
        .unwrap();
        let mut perms = fs::metadata(&bin).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin, perms).unwrap();

        let found = find_executable_in_dirs(&[dir.clone()], &["bluebox"]).expect("found");
        assert_eq!(found, bin);

        let ver = parse_first_line(run_cli_capture(&found, &["--version"]).await);
        assert_eq!(ver.as_deref(), Some("bluebox 0.1.1"));

        let help = run_cli_capture(&found, &["call", "--help"]).await.unwrap();
        assert!(help.contains("--cloud"));

        let _ = fs::remove_dir_all(&dir);
    }
}
