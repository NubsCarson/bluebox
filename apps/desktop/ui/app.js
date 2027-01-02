const { document, location, navigator } = globalThis;

function getTauri() {
  return globalThis.__TAURI__ ?? null;
}

async function invoke(cmd, args = {}) {
  const tauri = getTauri();
  if (tauri === null || !tauri.core) {
    throw new Error("Tauri desktop runtime is not available.");
  }
  return tauri.core.invoke(cmd, args);
}

const els = {
  connectionPill: document.getElementById("connection-pill"),
  connectionLabel: document.getElementById("connection-label"),
  btnOpenPhone: document.getElementById("btn-open-phone"),
  btnNewCall: document.getElementById("btn-new-call"),
  btnRetry: document.getElementById("btn-retry"),
  btnRecheck: document.getElementById("btn-recheck"),
  btnTestNotify: document.getElementById("btn-test-notify"),
  btnOpenDocs: document.getElementById("btn-open-docs"),
  btnResetSettings: document.getElementById("btn-reset-settings"),
  btnDismissDeeplink: document.getElementById("btn-dismiss-deeplink"),
  btnCliRescan: document.getElementById("btn-cli-rescan"),
  btnCliStatus: document.getElementById("btn-cli-status"),
  btnCopyCli: document.getElementById("btn-copy-cli"),
  offlineBanner: document.getElementById("offline-banner"),
  offlineReason: document.getElementById("offline-reason"),
  offlineTarget: document.getElementById("offline-target"),
  retryCountdown: document.getElementById("retry-countdown"),
  deeplinkBanner: document.getElementById("deeplink-banner"),
  deeplinkText: document.getElementById("deeplink-text"),
  metricPhoneUrl: document.getElementById("metric-phone-url"),
  metricLatency: document.getElementById("metric-latency"),
  metricService: document.getElementById("metric-service"),
  capabilityPills: document.getElementById("capability-pills"),
  settingsForm: document.getElementById("settings-form"),
  serverUrl: document.getElementById("server-url"),
  autoConnect: document.getElementById("auto-connect"),
  notificationsEnabled: document.getElementById("notifications-enabled"),
  minimizeToTray: document.getElementById("minimize-to-tray"),
  settingsFeedback: document.getElementById("settings-feedback"),
  cliFoundBadge: document.getElementById("cli-found-badge"),
  cliCloudBadge: document.getElementById("cli-cloud-badge"),
  cliKeyBadge: document.getElementById("cli-key-badge"),
  cliPath: document.getElementById("cli-path"),
  cliHint: document.getElementById("cli-hint"),
  cliLiveStatus: document.getElementById("cli-live-status"),
  cliCommand: document.getElementById("cli-command"),
  copyFeedback: document.getElementById("copy-feedback"),
};

let currentSettings = {
  serverUrl: "https://app.blueboxphone.com",
  autoConnect: true,
  notificationsEnabled: true,
  minimizeToTray: false,
};

function renderSettings(settings) {
  currentSettings = settings;
  els.serverUrl.value = settings.serverUrl;
  els.autoConnect.checked = Boolean(settings.autoConnect);
  els.notificationsEnabled.checked = Boolean(settings.notificationsEnabled);
  els.minimizeToTray.checked = Boolean(settings.minimizeToTray);
  els.metricPhoneUrl.textContent = `${settings.serverUrl}/phone`;
  els.offlineTarget.textContent = `${settings.serverUrl}/phone`;
}

function renderHealth(status) {
  els.metricPhoneUrl.textContent = status.phoneUrl;
  els.offlineTarget.textContent = status.phoneUrl;
  els.metricLatency.textContent = status.reachable ? `${status.latencyMs} ms` : "Unreachable";
  els.metricService.textContent = status.service
    ? `${status.service} (${status.apiVersion ?? "v1"})`
    : "No response";

  const caps = status.capabilities ?? {};
  for (const pill of els.capabilityPills.querySelectorAll("[data-cap]")) {
    const key = pill.getAttribute("data-cap");
    const enabled = Boolean(key && caps[key]);
    pill.classList.toggle("is-on", status.reachable && enabled);
    pill.classList.toggle("is-warn", status.reachable && !enabled && key === "cloud_calls");
  }

  els.connectionPill.classList.remove("is-checking", "is-online", "is-offline");
  if (status.reachable && status.ok) {
    els.connectionPill.classList.add("is-online");
    els.connectionLabel.textContent = `Online · ${status.latencyMs} ms`;
    els.offlineBanner.hidden = true;
    els.retryCountdown.textContent = "";
  } else if (status.reachable) {
    els.connectionPill.classList.add("is-offline");
    els.connectionLabel.textContent = status.httpStatus
      ? `Degraded · HTTP ${status.httpStatus}`
      : "Service paused";
    els.offlineReason.textContent = status.error ?? "Bluebox Cloud returned a non-OK health check.";
    els.offlineBanner.hidden = false;
    els.retryCountdown.textContent = "Auto-rechecking every 15s via native watchdog";
  } else {
    els.connectionPill.classList.add("is-offline");
    els.connectionLabel.textContent = "Offline";
    els.offlineReason.textContent =
      status.error ?? "Could not reach Bluebox Cloud. Check your network connection.";
    els.offlineBanner.hidden = false;
    els.retryCountdown.textContent = "Auto-rechecking every 15s via native watchdog";
  }
}

function renderDeepLink(parsed) {
  if (!parsed) return;
  els.deeplinkText.textContent = parsed.raw;
  els.deeplinkBanner.hidden = false;
}

function renderCli(info) {
  els.cliFoundBadge.textContent = info.found
    ? `CLI Found${info.version ? ` · ${info.version}` : ""}`
    : "CLI Not Installed";
  els.cliFoundBadge.classList.toggle("is-on", info.found);
  els.cliFoundBadge.classList.toggle("is-warn", !info.found);

  els.cliCloudBadge.textContent = info.supportsCloudCalls
    ? "--cloud Ready"
    : "--cloud Unavailable";
  els.cliCloudBadge.classList.toggle("is-on", info.supportsCloudCalls);

  els.cliKeyBadge.textContent = info.cloudKeyPresent
    ? "Cloud Key Detected"
    : "No Local Cloud Key";
  els.cliKeyBadge.classList.toggle("is-on", info.cloudKeyPresent);
  els.cliKeyBadge.classList.toggle("is-warn", info.found && !info.cloudKeyPresent);

  els.cliPath.textContent = info.path
    ? `Binary (${info.platform}): ${info.path}`
    : `No bluebox binary found in PATH (${info.platform}).`;
  els.cliHint.textContent = info.installHint;
  els.cliCommand.textContent = info.sampleCloudCommand;
}

async function runHealthCheck(allowAutoConnect) {
  els.connectionPill.classList.remove("is-online", "is-offline");
  els.connectionPill.classList.add("is-checking");
  els.connectionLabel.textContent = "Checking connection…";

  try {
    const status = await invoke("check_connection");
    renderHealth(status);
    const stayInShell =
      location.hash === "#settings" ||
      location.hash === "#cli" ||
      location.hash === "#offline";
    if (allowAutoConnect && !stayInShell && currentSettings.autoConnect && status.reachable) {
      await invoke("open_cloud_phone");
    }
  } catch (err) {
    renderHealth({
      reachable: false,
      ok: false,
      httpStatus: null,
      latencyMs: 0,
      serverUrl: currentSettings.serverUrl,
      phoneUrl: `${currentSettings.serverUrl}/phone`,
      service: null,
      apiVersion: null,
      capabilities: {},
      error: String(err),
    });
  }
}

async function refreshCli() {
  els.cliFoundBadge.textContent = "Scanning…";
  try {
    const info = await invoke("detect_bluebox_cli");
    renderCli(info);
  } catch (err) {
    els.cliPath.textContent = `CLI scan failed: ${String(err)}`;
  }
}

async function openPhone(action) {
  try {
    await invoke("open_cloud_phone", { action: action ?? null });
  } catch (err) {
    els.offlineReason.textContent = String(err);
    els.offlineBanner.hidden = false;
  }
}

els.btnOpenPhone.addEventListener("click", () => {
  void openPhone(null);
});

els.btnNewCall.addEventListener("click", () => {
  void openPhone("new-call");
});

els.btnRetry.addEventListener("click", () => {
  void runHealthCheck(true);
});

els.btnRecheck.addEventListener("click", () => {
  void runHealthCheck(false);
});

els.btnDismissDeeplink.addEventListener("click", () => {
  els.deeplinkBanner.hidden = true;
});

els.btnCliRescan.addEventListener("click", () => {
  void refreshCli();
});

els.btnCliStatus.addEventListener("click", async () => {
  els.cliLiveStatus.hidden = false;
  els.cliLiveStatus.textContent = "Running `bluebox key status`…";
  try {
    const res = await invoke("check_cli_cloud_status");
    els.cliLiveStatus.textContent = res.output ? `${res.summary}\n${res.output}` : res.summary;
  } catch (err) {
    els.cliLiveStatus.textContent = String(err);
  }
});

els.btnCopyCli.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(els.cliCommand.textContent ?? "");
    els.copyFeedback.textContent = "Copied to clipboard";
  } catch {
    els.copyFeedback.textContent = "Select and copy the command manually";
  }
});

els.btnTestNotify.addEventListener("click", async () => {
  try {
    const sent = await invoke("notify_call_event", {
      payload: {
        kind: "callConnected",
        title: "Bluebox Desktop Notifications Ready",
        body: "Native OS call notifications are enabled for Bluebox Cloud Phone.",
        phoneNumber: null,
      },
    });
    els.settingsFeedback.textContent = sent
      ? "Notification sent."
      : "Notifications are disabled in preferences.";
  } catch (err) {
    els.settingsFeedback.textContent = String(err);
  }
});

els.btnOpenDocs.addEventListener("click", () => {
  void invoke("open_external_url", { url: "https://docs.blueboxphone.com" });
});

els.btnResetSettings.addEventListener("click", async () => {
  try {
    const defaults = await invoke("reset_settings");
    renderSettings(defaults);
    els.settingsFeedback.textContent = "Restored default settings.";
    await runHealthCheck(false);
  } catch (err) {
    els.settingsFeedback.textContent = String(err);
  }
});

els.settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.settingsFeedback.textContent = "Saving…";
  try {
    const saved = await invoke("save_settings", {
      settings: {
        serverUrl: els.serverUrl.value,
        autoConnect: els.autoConnect.checked,
        notificationsEnabled: els.notificationsEnabled.checked,
        minimizeToTray: els.minimizeToTray.checked,
      },
    });
    renderSettings(saved);
    els.settingsFeedback.textContent = "Saved.";
    await runHealthCheck(false);
  } catch (err) {
    els.settingsFeedback.textContent = String(err);
  }
});

async function bootstrap() {
  const tauri = getTauri();
  if (tauri && tauri.event) {
    await tauri.event.listen("bluebox://deep-link", (event) => {
      renderDeepLink(event.payload);
    });
    await tauri.event.listen("bluebox://health", (event) => {
      if (event.payload) renderHealth(event.payload);
    });
  }

  try {
    const settings = await invoke("get_settings");
    renderSettings(settings);
    const pendingLink = await invoke("take_pending_deep_link");
    if (pendingLink) renderDeepLink(pendingLink);
  } catch {
    renderSettings(currentSettings);
  }

  await Promise.all([runHealthCheck(true), refreshCli()]);
}

void bootstrap();
