use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const HEALTH_TIMEOUT_SECS: u64 = 8;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct HealthCapabilities {
    #[serde(default)]
    pub voice: bool,
    #[serde(default)]
    pub ears: bool,
    #[serde(default)]
    pub brain: bool,
    #[serde(default)]
    pub find: bool,
    #[serde(default)]
    pub cloud_calls: bool,
    #[serde(default)]
    pub phone_sms_auth: bool,
    #[serde(default)]
    pub remote_mcp: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthStatus {
    pub reachable: bool,
    pub ok: bool,
    pub http_status: Option<u16>,
    pub latency_ms: u64,
    pub server_url: String,
    pub phone_url: String,
    pub service: Option<String>,
    pub api_version: Option<String>,
    pub capabilities: HealthCapabilities,
    pub error: Option<String>,
    pub checked_at_unix: u64,
}

#[derive(Debug, Deserialize)]
struct RawHealthResponse {
    #[serde(default)]
    ok: bool,
    service: Option<String>,
    api_version: Option<String>,
    #[serde(default)]
    capabilities: HealthCapabilities,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(HEALTH_TIMEOUT_SECS))
        .user_agent(format!(
            "BlueboxDesktop/{} ({})",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS
        ))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
}

pub async fn probe_server_health(client: &reqwest::Client, server_url: &str) -> HealthStatus {
    let trimmed = server_url.trim_end_matches('/');
    let health_url = format!("{trimmed}/v1/health");
    let phone_url = format!("{trimmed}/phone");
    let started = Instant::now();
    let checked_at_unix = unix_now();

    let response = match client
        .get(&health_url)
        .header("accept", "application/json")
        .send()
        .await
    {
        Ok(res) => res,
        Err(err) => {
            let reason = if err.is_timeout() {
                "Timed out waiting for Bluebox Cloud to respond."
            } else if err.is_connect() {
                "Could not connect to the Bluebox server. Check your internet connection or server URL."
            } else {
                "Network error while reaching Bluebox Cloud."
            };
            return HealthStatus {
                reachable: false,
                ok: false,
                http_status: None,
                latency_ms: started.elapsed().as_millis() as u64,
                server_url: trimmed.to_string(),
                phone_url,
                service: None,
                api_version: None,
                capabilities: HealthCapabilities::default(),
                error: Some(format!("{reason} ({err})")),
                checked_at_unix,
            };
        }
    };

    let status_code = response.status().as_u16();
    let is_success = response.status().is_success();
    let body_text = response.text().await.unwrap_or_default();
    let latency_ms = started.elapsed().as_millis() as u64;

    if !is_success {
        return HealthStatus {
            reachable: true,
            ok: false,
            http_status: Some(status_code),
            latency_ms,
            server_url: trimmed.to_string(),
            phone_url,
            service: None,
            api_version: None,
            capabilities: HealthCapabilities::default(),
            error: Some(format!(
                "Server returned HTTP {status_code} from /v1/health."
            )),
            checked_at_unix,
        };
    }

    match serde_json::from_str::<RawHealthResponse>(&body_text) {
        Ok(parsed) => HealthStatus {
            reachable: true,
            ok: parsed.ok,
            http_status: Some(status_code),
            latency_ms,
            server_url: trimmed.to_string(),
            phone_url,
            service: parsed.service,
            api_version: parsed.api_version,
            capabilities: parsed.capabilities,
            error: if parsed.ok {
                None
            } else {
                Some("Bluebox Cloud reported service paused (ok=false).".to_string())
            },
            checked_at_unix,
        },
        Err(_) => HealthStatus {
            reachable: true,
            ok: false,
            http_status: Some(status_code),
            latency_ms,
            server_url: trimmed.to_string(),
            phone_url,
            service: None,
            api_version: None,
            capabilities: HealthCapabilities::default(),
            error: Some(
                "Connected to host, but /v1/health did not return valid Bluebox JSON.".to_string(),
            ),
            checked_at_unix,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_one_shot_http(status_line: &'static str, body: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            if let Ok((mut stream, _)) = listener.accept().await {
                let mut buf = [0u8; 1024];
                let _ = stream.read(&mut buf).await;
                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes()).await;
            }
        });
        format!("http://127.0.0.1:{}", addr.port())
    }

    #[tokio::test]
    async fn probes_healthy_v1_health_endpoint() {
        let body = r#"{"ok":true,"service":"bluebox-cloud","api_version":"v1","capabilities":{"voice":true,"ears":true,"brain":true,"find":false,"cloud_calls":true,"phone_sms_auth":false,"remote_mcp":true}}"#;
        let url = spawn_one_shot_http("200 OK", body).await;
        let client = build_http_client();
        let result = probe_server_health(&client, &url).await;

        assert!(result.reachable);
        assert!(result.ok);
        assert_eq!(result.http_status, Some(200));
        assert_eq!(result.service.as_deref(), Some("bluebox-cloud"));
        assert_eq!(result.api_version.as_deref(), Some("v1"));
        assert!(result.capabilities.cloud_calls);
        assert!(result.capabilities.voice);
        assert!(!result.capabilities.phone_sms_auth);
        assert!(result.error.is_none());
    }

    #[tokio::test]
    async fn reports_http_503_gracefully() {
        let url = spawn_one_shot_http("503 Service Unavailable", r#"{"error":"NOT_OPEN"}"#).await;
        let client = build_http_client();
        let result = probe_server_health(&client, &url).await;

        assert!(result.reachable);
        assert!(!result.ok);
        assert_eq!(result.http_status, Some(503));
        assert!(result.error.is_some());
    }

    #[tokio::test]
    async fn reports_unreachable_host_gracefully() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);

        let client = build_http_client();
        let result = probe_server_health(&client, &format!("http://127.0.0.1:{port}")).await;
        assert!(!result.reachable);
        assert!(!result.ok);
        assert!(result.http_status.is_none());
        assert!(result.error.is_some());
    }
}
