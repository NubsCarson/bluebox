use serde::{Deserialize, Serialize};
use url::Url;

pub const DEEP_LINK_SCHEME: &str = "blueboxphone";
const MAX_PARAM_LEN: usize = 240;
const MAX_CALL_ID_LEN: usize = 128;
const FORBIDDEN_CREDENTIAL_PARAMS: &[&str] = &[
    "key",
    "apikey",
    "api_key",
    "token",
    "secret",
    "session",
    "cookie",
    "password",
    "auth",
    "code",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DeepLinkAction {
    OpenPhone,
    NewCall {
        to: Option<String>,
        objective: Option<String>,
        voice: Option<String>,
    },
    ViewCall {
        call_id: String,
    },
    OpenSettings,
    OpenCli,
    OpenAccount,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedDeepLink {
    pub raw: String,
    pub action: DeepLinkAction,
}

fn clean_param(value: &str) -> Option<String> {
    let cleaned: String = value
        .chars()
        .filter(|ch| !ch.is_control())
        .take(MAX_PARAM_LEN)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn is_valid_call_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_CALL_ID_LEN
        && id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
}

/// Parses a `blueboxphone://` deep link into a validated action.
///
/// Supported routes:
/// - `blueboxphone://` | `blueboxphone://phone` | `blueboxphone://open`
/// - `blueboxphone://new-call` | `blueboxphone://call?to=...&objective=...&voice=...`
/// - `blueboxphone://call/<call_id>`
/// - `blueboxphone://settings`
/// - `blueboxphone://cli`
/// - `blueboxphone://account`
pub fn parse_deep_link(raw: &str) -> Result<ParsedDeepLink, String> {
    let trimmed = raw.trim();
    let lower_raw = trimmed.to_ascii_lowercase();
    if lower_raw.contains("..") || lower_raw.contains("%2e%2e") {
        return Err("Deep link path cannot contain '..'.".to_string());
    }

    let parsed =
        Url::parse(trimmed).map_err(|err| format!("Invalid blueboxphone:// deep link: {err}"))?;

    if parsed.scheme() != DEEP_LINK_SCHEME {
        return Err(format!(
            "Unsupported deep-link scheme '{}://' (expected '{DEEP_LINK_SCHEME}://').",
            parsed.scheme()
        ));
    }

    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let path_segments: Vec<&str> = parsed
        .path_segments()
        .map(|segments| segments.filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();

    let mut to = None;
    let mut objective = None;
    let mut voice = None;
    for (k, v) in parsed.query_pairs() {
        let key_lower = k.to_ascii_lowercase();
        let val_lower = v.to_ascii_lowercase();
        if FORBIDDEN_CREDENTIAL_PARAMS.contains(&key_lower.as_str())
            || val_lower.contains("bbx_key_")
        {
            return Err(
                "Credential, session, or account-switching parameters are not allowed in blueboxphone:// deep links."
                    .to_string(),
            );
        }
        match key_lower.as_str() {
            "to" | "number" => to = clean_param(&v),
            "objective" | "task" => objective = clean_param(&v),
            "voice" => voice = clean_param(&v),
            _ => {}
        }
    }

    let action = match host.as_str() {
        "" | "phone" | "open" => DeepLinkAction::OpenPhone,
        "new-call" | "dial" => DeepLinkAction::NewCall {
            to,
            objective,
            voice,
        },
        "call" => {
            if path_segments.len() > 1 {
                return Err("Deep link path has unexpected extra segments.".to_string());
            }
            if let Some(first) = path_segments.first() {
                if !is_valid_call_id(first) {
                    return Err(format!("Invalid call ID '{first}' in deep link."));
                }
                DeepLinkAction::ViewCall {
                    call_id: (*first).to_string(),
                }
            } else {
                DeepLinkAction::NewCall {
                    to,
                    objective,
                    voice,
                }
            }
        }
        "settings" => DeepLinkAction::OpenSettings,
        "cli" => DeepLinkAction::OpenCli,
        "account" => DeepLinkAction::OpenAccount,
        other => {
            return Err(format!("Unknown blueboxphone:// action '{other}'."));
        }
    };

    Ok(ParsedDeepLink {
        raw: trimmed.to_string(),
        action,
    })
}

/// Maps a remote-capable deep-link action into a validated target URL under `server_url`.
/// Returns `None` for local shell actions (`OpenSettings`, `OpenCli`).
pub fn build_remote_url(server_url: &str, action: &DeepLinkAction) -> Result<Option<Url>, String> {
    let base = Url::parse(server_url)
        .map_err(|err| format!("Invalid configured server URL '{server_url}': {err}"))?;

    match action {
        DeepLinkAction::OpenPhone => base
            .join("/phone")
            .map(Some)
            .map_err(|err| format!("Failed to construct /phone URL: {err}")),
        DeepLinkAction::NewCall {
            to,
            objective,
            voice,
        } => {
            let mut url = base
                .join("/phone")
                .map_err(|err| format!("Failed to construct /phone URL: {err}"))?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs.append_pair("action", "new-call");
                if let Some(ref dest) = to {
                    pairs.append_pair("to", dest);
                }
                if let Some(ref obj) = objective {
                    pairs.append_pair("objective", obj);
                }
                if let Some(ref v) = voice {
                    pairs.append_pair("voice", v);
                }
            }
            Ok(Some(url))
        }
        DeepLinkAction::ViewCall { call_id } => {
            let mut url = base
                .join("/phone")
                .map_err(|err| format!("Failed to construct /phone URL: {err}"))?;
            url.query_pairs_mut().append_pair("call", call_id);
            Ok(Some(url))
        }
        DeepLinkAction::OpenAccount => base
            .join("/account")
            .map(Some)
            .map_err(|err| format!("Failed to construct /account URL: {err}")),
        DeepLinkAction::OpenSettings | DeepLinkAction::OpenCli => Ok(None),
    }
}

/// Extracts the first `blueboxphone://` deep-link argument passed to the process (used by single-instance).
pub fn extract_deep_link_from_args(args: &[String]) -> Option<String> {
    args.iter()
        .find(|arg| {
            arg.trim()
                .to_ascii_lowercase()
                .starts_with("blueboxphone://")
        })
        .map(|arg| arg.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_open_phone_and_settings_and_cli_links() {
        assert_eq!(
            parse_deep_link("blueboxphone://phone").unwrap().action,
            DeepLinkAction::OpenPhone
        );
        assert_eq!(
            parse_deep_link("blueboxphone://open").unwrap().action,
            DeepLinkAction::OpenPhone
        );
        assert_eq!(
            parse_deep_link("blueboxphone://settings").unwrap().action,
            DeepLinkAction::OpenSettings
        );
        assert_eq!(
            parse_deep_link("blueboxphone://cli").unwrap().action,
            DeepLinkAction::OpenCli
        );
        assert_eq!(
            parse_deep_link("blueboxphone://account").unwrap().action,
            DeepLinkAction::OpenAccount
        );
    }

    #[test]
    fn parses_call_composer_and_encodes_query_safely() {
        let parsed = parse_deep_link(
            "blueboxphone://call?to=%2B14155550199&objective=Book%20dinner%20at%207&voice=ready_skylar",
        )
        .unwrap();
        assert_eq!(
            parsed.action,
            DeepLinkAction::NewCall {
                to: Some("+14155550199".to_string()),
                objective: Some("Book dinner at 7".to_string()),
                voice: Some("ready_skylar".to_string()),
            }
        );

        let target = build_remote_url("https://app.blueboxphone.com", &parsed.action)
            .unwrap()
            .expect("should build remote URL");
        assert_eq!(target.origin().ascii_serialization(), "https://app.blueboxphone.com");
        assert_eq!(target.path(), "/phone");
        let params: Vec<(String, String)> = target
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert!(params.contains(&("action".to_string(), "new-call".to_string())));
        assert!(params.contains(&("to".to_string(), "+14155550199".to_string())));
        assert!(params.contains(&("objective".to_string(), "Book dinner at 7".to_string())));
        assert!(params.contains(&("voice".to_string(), "ready_skylar".to_string())));
    }

    #[test]
    fn parses_existing_call_id_and_rejects_bad_links() {
        let view = parse_deep_link("blueboxphone://call/cc_abc123-9").unwrap();
        assert_eq!(
            view.action,
            DeepLinkAction::ViewCall {
                call_id: "cc_abc123-9".to_string()
            }
        );
        let url = build_remote_url("https://app.blueboxphone.com", &view.action)
            .unwrap()
            .unwrap();
        assert_eq!(url.as_str(), "https://app.blueboxphone.com/phone?call=cc_abc123-9");

        assert!(parse_deep_link("https://app.blueboxphone.com/phone").is_err());
        assert!(parse_deep_link("blueboxphone://call/bad$id").is_err());
        assert!(parse_deep_link("blueboxphone://call/../secret").is_err());
        assert!(parse_deep_link("blueboxphone://call/%2e%2e/secret").is_err());
        assert!(parse_deep_link("blueboxphone://call/cc_1/extra").is_err());
        assert!(parse_deep_link("blueboxphone://unknown-host").is_err());
    }

    #[test]
    fn rejects_credential_and_account_switching_deep_links() {
        assert!(parse_deep_link("blueboxphone://auth?key=bbx_key_example1234567890").is_err());
        assert!(parse_deep_link("blueboxphone://phone?api_key=bbx_key_example1234567890").is_err());
        assert!(parse_deep_link("blueboxphone://phone?token=session_override").is_err());
        assert!(parse_deep_link("blueboxphone://call?objective=bbx_key_injected1234").is_err());
        assert!(parse_deep_link("blueboxphone://login?code=ABCD-2345").is_err());
    }

    #[test]
    fn extracts_deep_link_from_argv() {
        let args = vec![
            "bluebox-desktop.exe".to_string(),
            "--flag".to_string(),
            "BLUEBOXPHONE://new-call?to=+14155550142".to_string(),
        ];
        assert_eq!(
            extract_deep_link_from_args(&args),
            Some("BLUEBOXPHONE://new-call?to=+14155550142".to_string())
        );
        assert_eq!(
            extract_deep_link_from_args(&["bluebox-desktop".to_string()]),
            None
        );
    }
}
