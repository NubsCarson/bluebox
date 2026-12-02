import { cn, focusRing } from "@repo/ui";
import { useState, useSyncExternalStore } from "react";

type SetupSettingsPane = "accessibility" | "contacts" | "microphone" | "audio";

interface SetupCheckItem {
  readonly id: string;
  readonly layer: "phone-carrier" | "phone-mac" | "voice" | "brain";
  readonly label: string;
  readonly status: "ready" | "optional" | "action_needed";
  readonly detail: string;
  readonly settingsPane?: SetupSettingsPane;
}

interface SetupReport {
  readonly platform: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly items: readonly SetupCheckItem[];
}

interface SetupStoreState {
  readonly loading: boolean;
  readonly report: SetupReport | null;
  readonly error: string;
}

const setupListeners = new Set<() => void>();
let setupState: SetupStoreState = { loading: true, report: null, error: "" };
let setupFetchedOnce = false;

function emitSetup(next: SetupStoreState) {
  setupState = next;
  for (const listener of setupListeners) {
    listener();
  }
}

async function fetchSetupReport(): Promise<void> {
  if (typeof fetch !== "function") {
    emitSetup({ loading: false, report: null, error: "Offline" });
    return;
  }
  try {
    const res = await fetch("/api/console/setup", { headers: { accept: "application/json" } });
    if (!res.ok) {
      emitSetup({ loading: false, report: null, error: `HTTP ${String(res.status)}` });
      return;
    }
    const report = (await res.json()) as SetupReport;
    emitSetup({ loading: false, report, error: "" });
  } catch {
    emitSetup({ loading: false, report: null, error: "Could not inspect local setup" });
  }
}

function subscribeSetup(listener: () => void): () => void {
  setupListeners.add(listener);
  if (!setupFetchedOnce) {
    setupFetchedOnce = true;
    void fetchSetupReport();
  }
  return () => {
    setupListeners.delete(listener);
  };
}

function getSetupSnapshot(): SetupStoreState {
  return setupState;
}

function statusPillLabel(status: SetupCheckItem["status"]): string {
  if (status === "ready") return "OK";
  if (status === "action_needed") return "Needed";
  return "Optional";
}

export function SetupPanel() {
  const { loading, report, error } = useSyncExternalStore(subscribeSetup, getSetupSnapshot, getSetupSnapshot);
  const [notice, setNotice] = useState("");
  const [busyPane, setBusyPane] = useState<string>("");

  const openPane = async (pane: SetupSettingsPane) => {
    setBusyPane(pane);
    setNotice("");
    try {
      const res = await fetch("/api/console/setup/open", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Bluebox-Console": "1" },
        body: JSON.stringify({ pane }),
      });
      if (!res.ok) {
        setNotice(`Could not open ${pane} settings (HTTP ${String(res.status)})`);
        return;
      }
      const data = (await res.json()) as {
        readonly opened?: { readonly detail?: string };
        readonly report?: SetupReport;
      };
      if (data.report) {
        emitSetup({ loading: false, report: data.report, error: "" });
      }
      setNotice(data.opened?.detail ?? `Opened ${pane} settings.`);
    } catch {
      setNotice(`Could not open ${pane} settings.`);
    } finally {
      setBusyPane("");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Local voice needs zero permissions. Carrier SIP works zero-click anywhere; Mac Continuity uses optional macOS toggles below.
        </p>
        <button
          type="button"
          data-sys="btn"
          onClick={() => void fetchSetupReport()}
          className={cn("btn", focusRing)}
        >
          Refresh
        </button>
      </div>

      {notice !== "" ? (
        <div role="status" data-sys="monaco" className="border border-border bg-secondary px-3 py-2 text-xs text-foreground">
          {notice}
        </div>
      ) : null}

      {error !== "" ? (
        <div className="border border-border bg-card p-3 text-sm text-foreground">{error}</div>
      ) : loading && report === null ? (
        <div className="border border-border bg-card p-3 text-sm text-muted-foreground">Checking local setup…</div>
      ) : report !== null ? (
        <div className="flex flex-col gap-2.5">
          {report.items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 border border-border bg-card px-3.5 py-2.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex items-center gap-2">
                  <span
                    data-sys="monaco"
                    className={cn(
                      "border border-border px-1.5 py-0.5 text-xs",
                      item.status === "ready" ? "bg-foreground text-card" : "bg-secondary text-foreground",
                    )}
                  >
                    {statusPillLabel(item.status)}
                  </span>
                  <span className="text-sm font-bold text-foreground">{item.label}</span>
                </div>
                <span className="text-xs text-muted-foreground">{item.detail}</span>
              </div>

              {item.settingsPane ? (
                <button
                  type="button"
                  data-sys="btn"
                  disabled={busyPane === item.settingsPane}
                  onClick={() => void openPane(item.settingsPane!)}
                  className={cn("btn shrink-0", focusRing)}
                >
                  {busyPane === item.settingsPane ? "Opening…" : "Open Settings"}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="border-t border-border pt-3">
        <pre
          data-sys="monaco"
          className="overflow-x-auto border border-border bg-secondary p-3 text-xs text-foreground"
        >
          <code>{`# Zero-click Carrier SIP (Telnyx, Twilio SIP, VoIP.ms, SignalWire)
BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \\
  pnpm bluebox call live --mode Carrier --to +14155550101 --confirm`}</code>
        </pre>
      </div>
    </div>
  );
}
