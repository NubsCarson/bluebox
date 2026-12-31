// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import { isRecord } from "@bluebox/core";
import { Alert, cn, focusRing } from "@repo/ui";
import { useRef, useState, useSyncExternalStore } from "react";
import { consoleHeaders } from "../consoleKey.ts";
import { withTimeout } from "../timeout.ts";
import { extractErrorMessage } from "../useConsole.ts";

type SetupSettingsPane = "accessibility" | "contacts" | "microphone" | "audio" | "reveal-helper";

interface SetupCheckItem {
  readonly id: string;
  readonly layer: "phone-carrier" | "phone-mac" | "voice" | "brain";
  readonly label: string;
  readonly status: "ready" | "optional" | "check" | "action_needed";
  readonly detail: string;
  readonly settingsPane?: SetupSettingsPane;
}

interface SetupReport {
  readonly platform: string;
  readonly command: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly canCall: boolean;
  readonly missing: readonly { readonly id: string; readonly why: string }[];
  readonly items: readonly SetupCheckItem[];
}

interface SetupStoreState {
  readonly loading: boolean;
  readonly report: SetupReport | null;
  readonly error: string;
}

const VALID_LAYERS = new Set<string>(["phone-carrier", "phone-mac", "voice", "brain"]);
const VALID_STATUSES = new Set<string>(["ready", "optional", "check", "action_needed"]);
const VALID_PANES = new Set<string>(["accessibility", "contacts", "microphone", "audio", "reveal-helper"]);
const BLACKHOLE_PAGE = "https://existential.audio/blackhole/";
const SETUP_TIMEOUT_MS = 10_000;
const INITIAL_SETUP_STATE: SetupStoreState = { loading: true, report: null, error: "" };

function isSetupCheckItem(value: unknown): value is SetupCheckItem {
  if (!isRecord(value)) return false;
  if (
    typeof value.id !== "string" ||
    typeof value.layer !== "string" ||
    !VALID_LAYERS.has(value.layer) ||
    typeof value.label !== "string" ||
    typeof value.status !== "string" ||
    !VALID_STATUSES.has(value.status) ||
    typeof value.detail !== "string"
  ) {
    return false;
  }
  if (value.settingsPane !== undefined && (typeof value.settingsPane !== "string" || !VALID_PANES.has(value.settingsPane))) {
    return false;
  }
  return true;
}

function isSetupReport(value: unknown): value is SetupReport {
  if (!isRecord(value)) return false;
  return (
    typeof value.platform === "string" &&
    typeof value.command === "string" &&
    typeof value.helperAppPath === "string" &&
    typeof value.helperAppExists === "boolean" &&
    typeof value.accessibilityTrusted === "boolean" &&
    typeof value.blackHoleReady === "boolean" &&
    typeof value.carrierSipReady === "boolean" &&
    typeof value.carrierStreamsReady === "boolean" &&
    typeof value.canCall === "boolean" &&
    Array.isArray(value.missing) &&
    value.missing.every((each) => isRecord(each) && typeof each.id === "string" && typeof each.why === "string") &&
    Array.isArray(value.items) &&
    value.items.every(isSetupCheckItem)
  );
}

const setupListeners = new Set<() => void>();
let setupState: SetupStoreState = INITIAL_SETUP_STATE;
let setupSeq = 0;
let setupController: AbortController | null = null;

function emitSetup(next: SetupStoreState) {
  setupState = next;
  for (const listener of setupListeners) {
    listener();
  }
}

function applySetupReport(report: SetupReport): void {
  setupSeq += 1;
  setupController?.abort();
  setupController = null;
  emitSetup({ loading: false, report, error: "" });
}

async function fetchSetupReport(): Promise<SetupReport | null> {
  if (typeof fetch !== "function") {
    emitSetup({ loading: false, report: null, error: "Offline" });
    return null;
  }
  setupSeq += 1;
  const seq = setupSeq;
  setupController?.abort();
  const controller = new AbortController();
  setupController = controller;
  emitSetup({ loading: true, report: setupState.report, error: "" });
  try {
    const res = await fetch("/api/console/setup", {
      headers: { accept: "application/json", ...consoleHeaders() },
      signal: withTimeout(controller.signal, SETUP_TIMEOUT_MS) ?? null,
    });
    if (seq !== setupSeq) return null;
    const payload = (await res.json().catch(() => null)) as unknown;
    if (seq !== setupSeq) return null;
    if (!res.ok) {
      emitSetup({
        loading: false,
        report: setupState.report,
        error: extractErrorMessage(payload, `HTTP ${String(res.status)}`),
      });
      return null;
    }
    if (!isSetupReport(payload)) {
      emitSetup({ loading: false, report: setupState.report, error: "Daemon returned an invalid setup report." });
      return null;
    }
    emitSetup({ loading: false, report: payload, error: "" });
    return payload;
  } catch {
    if (seq !== setupSeq) return null;
    emitSetup({ loading: false, report: setupState.report, error: "Could not inspect local setup" });
    return null;
  } finally {
    if (setupController === controller) {
      setupController = null;
    }
  }
}

function subscribeSetup(listener: () => void): () => void {
  setupListeners.add(listener);
  if (setupListeners.size === 1) {
    void fetchSetupReport();
  }
  return () => {
    setupListeners.delete(listener);
    if (setupListeners.size === 0) {
      setupSeq += 1;
      setupController?.abort();
      setupController = null;
      setupState = INITIAL_SETUP_STATE;
    }
  };
}

function getSetupSnapshot(): SetupStoreState {
  return setupState;
}

function statusPillLabel(status: SetupCheckItem["status"]): string {
  if (status === "ready") return "OK";
  if (status === "action_needed") return "Needed";
  if (status === "check") return "Check yourself";
  return "Optional";
}

function CallReadiness({ report }: { readonly report: SetupReport }) {
  if (report.platform !== "darwin") {
    return (
      <p className="text-sm text-muted-foreground">Calls through an iPhone need a Mac. On this computer there are voices and practice calls.</p>
    );
  }
  return (
    <section
      aria-label="Ready to call"
      data-story='spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"'
      data-quint="macCanCall"
      className="flex flex-col gap-1.5 border-2 border-border bg-card px-3.5 py-3 text-sm"
    >
      <h2 className="font-bold">{report.canCall ? "This Mac can call" : "This Mac cannot call yet"}</h2>
      {report.canCall ? (
        <p>Everything Bluebox can check is in place. Go through the lines marked Check yourself before the first call.</p>
      ) : (
        <>
          <ul className="flex list-disc flex-col gap-0.5 pl-5">
            {report.missing.map((each) => (
              <li key={each.id}>{each.why}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">Until then Bluebox calls nobody, also after your yes.</p>
        </>
      )}
    </section>
  );
}

function isPointerOutsideDialog(dialog: HTMLDialogElement, clientX: number, clientY: number): boolean {
  const rect = dialog.getBoundingClientRect();
  return clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom;
}

function AccessibilityGuideDialog({
  dialogRef,
  accessibilityGranted,
  busyPane,
  onOpenPane,
  onCheckStatus,
}: {
  readonly dialogRef: React.RefObject<HTMLDialogElement | null>;
  readonly accessibilityGranted: boolean;
  readonly busyPane: string;
  readonly onOpenPane: (pane: SetupSettingsPane) => Promise<void>;
  readonly onCheckStatus: () => Promise<void>;
}) {
  const [animPaused, setAnimPaused] = useState(false);
  const pressedOutsideRef = useRef(false);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="accessibility-guide-title"
      data-sys="setup-dialog"
      {...({ closedby: "any" } as Record<string, string>)}
      onPointerDown={(e) => {
        if (typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype) return;
        const el = dialogRef.current;
        pressedOutsideRef.current = el !== null && isPointerOutsideDialog(el, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype) return;
        const el = dialogRef.current;
        if (pressedOutsideRef.current && el !== null && isPointerOutsideDialog(el, e.clientX, e.clientY)) {
          el.close();
        }
        pressedOutsideRef.current = false;
      }}
    >
      <div className="rounded-xl border border-border bg-card shadow-lg">
        <div className="flex items-center justify-between gap-4 px-5 pt-5">
          <h2 id="accessibility-guide-title" className="text-lg font-semibold">
            Enable BlueboxHelper
          </h2>
          <form method="dialog">
            <button type="submit" aria-label="Close Accessibility guide" data-sys="btn" className={cn("btn", focusRing)}>
              ✕
            </button>
          </form>
        </div>
        <div className="flex flex-col gap-4 p-5">
          <div
            data-motion={animPaused ? "paused" : undefined}
            className="flex flex-col gap-2.5 border-2 border-border bg-secondary p-3"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span data-sys="monaco">System Settings → Accessibility</span>
              <button
                type="button"
                data-sys="btn"
                onClick={() => setAnimPaused((prev) => !prev)}
                className={cn("btn text-xs", focusRing)}
              >
                {animPaused ? "Play" : "Pause"}
              </button>
            </div>
            <div className="flex items-center justify-between border border-border bg-card px-3 py-2">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" data-sys="monaco" className="border border-border bg-info px-1.5 py-0.5 text-xs text-card">
                  BB
                </span>
                <span className="text-sm font-bold text-foreground">BlueboxHelper</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span aria-hidden="true" data-sys="guide-arrow" className="text-sm font-bold text-foreground">
                  →
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex h-5 w-10 items-center rounded-full border-2 border-border p-0.5",
                    accessibilityGranted ? "bg-info" : "bg-secondary",
                  )}
                >
                  <span data-sys="guide-knob" className="size-3 rounded-full border border-border bg-card" />
                </span>
              </div>
            </div>
          </div>

          {accessibilityGranted ? (
            <div role="status" className="border-2 border-border bg-card p-3 text-sm font-bold text-foreground">
              ✓ BlueboxHelper is on. It can press Call and End for you.
            </div>
          ) : (
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-foreground">
              <li>Click <strong>Open Accessibility</strong> below to open Privacy &amp; Security.</li>
              <li>Toggle <strong>BlueboxHelper</strong> ON (if not listed yet, click <strong>Reveal in Finder</strong> and drag it into the list).</li>
              <li>Click <strong>Check Status</strong> to confirm.</li>
            </ol>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                autoFocus
                data-sys="btn"
                disabled={busyPane === "accessibility"}
                onClick={() => void onOpenPane("accessibility")}
                className={cn("btn btn-default", focusRing)}
              >
                {busyPane === "accessibility" ? "Opening…" : "1. Open Accessibility"}
              </button>
              <button
                type="button"
                data-sys="btn"
                disabled={busyPane === "reveal-helper"}
                onClick={() => void onOpenPane("reveal-helper")}
                className={cn("btn", focusRing)}
              >
                2. Reveal in Finder
              </button>
              <button
                type="button"
                data-sys="btn"
                onClick={() => void onCheckStatus()}
                className={cn("btn", focusRing)}
              >
                3. Check Status
              </button>
            </div>
            <form method="dialog">
              <button type="submit" data-sys="btn" className={cn("btn", focusRing)}>
                Done
              </button>
            </form>
          </div>
        </div>
      </div>
    </dialog>
  );
}

export function SetupPanel() {
  const { loading, report, error } = useSyncExternalStore(subscribeSetup, getSetupSnapshot, getSetupSnapshot);
  const [notice, setNotice] = useState("");
  const [busyPane, setBusyPane] = useState<string>("");
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const openPane = async (pane: SetupSettingsPane) => {
    setBusyPane(pane);
    setNotice("");
    const controller = new AbortController();
    try {
      const res = await fetch("/api/console/setup/open", {
        method: "POST",
        headers: { "content-type": "application/json", ...consoleHeaders() },
        body: JSON.stringify({ pane }),
        signal: withTimeout(controller.signal, SETUP_TIMEOUT_MS) ?? null,
      });
      const payload = (await res.json().catch(() => null)) as unknown;
      if (!res.ok) {
        setNotice(extractErrorMessage(payload, `Could not open ${pane} settings (HTTP ${String(res.status)})`));
        return;
      }
      if (isRecord(payload) && isSetupReport(payload.report)) {
        applySetupReport(payload.report);
      }
      const openedDetail =
        isRecord(payload) && isRecord(payload.opened) && typeof payload.opened.detail === "string"
          ? payload.opened.detail
          : undefined;
      setNotice(openedDetail ?? `Opened ${pane} settings.`);
    } catch {
      setNotice(`Could not open ${pane} settings.`);
    } finally {
      setBusyPane("");
    }
  };

  const openAccessibilityGuide = () => {
    const dlg = dialogRef.current;
    if (dlg === null) return;
    if (typeof dlg.showModal === "function") {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
    }
  };

  const checkAccessibilityStatus = async () => {
    const updated = await fetchSetupReport();
    if (updated?.accessibilityTrusted) {
      setNotice("BlueboxHelper is on. It can press Call and End for you.");
    } else {
      setNotice("BlueboxHelper is still off. Switch it on in the Accessibility list, then check again.");
    }
  };

  const accessibilityGranted = Boolean(report?.accessibilityTrusted);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">What Bluebox needs to speak, to listen and to call for you.</p>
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
        <Alert variant="destructive">{error}</Alert>
      ) : loading && report === null ? (
        <div role="status" className="border border-border bg-card p-3 text-sm text-muted-foreground">
          Checking local setup…
        </div>
      ) : report !== null ? (
        <div className="flex flex-col gap-2.5">
          <CallReadiness report={report} />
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

              {item.id === "mac-blackhole" && item.status !== "ready" && report.platform === "darwin" ? (
                <a href={BLACKHOLE_PAGE} target="_blank" rel="noreferrer" data-sys="btn" className={cn("btn shrink-0", focusRing)}>
                  Get BlackHole
                </a>
              ) : item.settingsPane === "accessibility" ? (
                <button
                  type="button"
                  data-sys="btn"
                  onClick={openAccessibilityGuide}
                  className={cn("btn shrink-0", focusRing)}
                >
                  {accessibilityGranted ? "Guide" : "Enable…"}
                </button>
              ) : item.settingsPane ? (
                <button
                  type="button"
                  data-sys="btn"
                  disabled={busyPane === item.settingsPane}
                  onClick={() => {
                    if (item.settingsPane !== undefined) {
                      void openPane(item.settingsPane);
                    }
                  }}
                  className={cn("btn shrink-0", focusRing)}
                >
                  {busyPane === item.settingsPane ? "Opening…" : "Open Settings"}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {report === null ? null : (
        <details className="border-t border-border pt-3 text-sm">
          <summary className="cursor-pointer">For the terminal</summary>
          <pre data-sys="monaco" className="mt-3 overflow-x-auto border border-border bg-secondary p-3 text-xs text-foreground">
            <code>{`# Talk with an agent by voice. Nobody is called.
${report.command} talk --cmd "claude -p" --voice af_heart

# Call through your phone company account (Telnyx, Twilio SIP, VoIP.ms, SignalWire)
BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \\
  ${report.command} call live --mode Carrier --to +14155550101`}</code>
          </pre>
        </details>
      )}

      <AccessibilityGuideDialog
        dialogRef={dialogRef}
        accessibilityGranted={accessibilityGranted}
        busyPane={busyPane}
        onOpenPane={openPane}
        onCheckStatus={checkAccessibilityStatus}
      />
    </div>
  );
}
