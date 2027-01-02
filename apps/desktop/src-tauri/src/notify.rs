use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_notification::NotificationExt;

use crate::AppState;

const MAX_TITLE_LEN: usize = 80;
const MAX_BODY_LEN: usize = 240;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CallEventKind {
    IncomingCall,
    CallStarted,
    CallConnected,
    CallEnded,
    CallFailed,
    ConnectionStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallNotificationPayload {
    pub kind: CallEventKind,
    pub title: Option<String>,
    pub body: String,
    pub phone_number: Option<String>,
}

fn sanitize_text(raw: &str, max_len: usize) -> String {
    raw.chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_len)
        .collect()
}

pub fn format_notification(payload: &CallNotificationPayload) -> (String, String) {
    let default_title = match payload.kind {
        CallEventKind::IncomingCall => "Incoming Bluebox Call",
        CallEventKind::CallStarted => "Bluebox Call Started",
        CallEventKind::CallConnected => "Bluebox Call Connected",
        CallEventKind::CallEnded => "Bluebox Call Ended",
        CallEventKind::CallFailed => "Bluebox Call Failed",
        CallEventKind::ConnectionStatus => "Bluebox Cloud Status",
    };

    let title = payload
        .title
        .as_deref()
        .map(|t| sanitize_text(t, MAX_TITLE_LEN))
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| default_title.to_string());

    let clean_body = sanitize_text(&payload.body, MAX_BODY_LEN);
    let body = match payload
        .phone_number
        .as_deref()
        .map(|n| sanitize_text(n, 32))
        .filter(|n| !n.is_empty())
    {
        Some(num) if !clean_body.contains(&num) => {
            sanitize_text(&format!("{num} — {clean_body}"), MAX_BODY_LEN)
        }
        _ => clean_body,
    };

    (title, body)
}

pub fn send_call_notification<R: Runtime>(
    app: &AppHandle<R>,
    payload: &CallNotificationPayload,
) -> Result<bool, String> {
    let enabled = app
        .try_state::<AppState>()
        .map(|state| {
            state
                .settings
                .read()
                .map(|s| s.notifications_enabled)
                .unwrap_or(true)
        })
        .unwrap_or(true);

    if !enabled {
        return Ok(false);
    }

    let (title, body) = format_notification(payload);
    app.notification()
        .builder()
        .title(&title)
        .body(&body)
        .show()
        .map_err(|err| format!("Failed to display OS notification: {err}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_and_sanitizes_call_notifications() {
        let payload = CallNotificationPayload {
            kind: CallEventKind::IncomingCall,
            title: None,
            body: "Westside Auto calling\n\tabout pickup".to_string(),
            phone_number: Some("+14155550177".to_string()),
        };
        let (title, body) = format_notification(&payload);
        assert_eq!(title, "Incoming Bluebox Call");
        assert_eq!(body, "+14155550177 — Westside Auto calling about pickup");
    }

    #[test]
    fn respects_custom_title_and_truncates_long_bodies() {
        let payload = CallNotificationPayload {
            kind: CallEventKind::CallEnded,
            title: Some("  Table Confirmed  ".to_string()),
            body: "a".repeat(500),
            phone_number: None,
        };
        let (title, body) = format_notification(&payload);
        assert_eq!(title, "Table Confirmed");
        assert_eq!(body.chars().count(), MAX_BODY_LEN);
    }
}
