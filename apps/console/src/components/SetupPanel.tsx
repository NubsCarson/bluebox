import { isRecord, type ConsoleActionRequest } from "@bluebox/core";
import { Alert, Input, cn, focusRing } from "@repo/ui";
import { useRef, useState, useSyncExternalStore } from "react";
import { consoleHeaders } from "../consoleKey.ts";
import { withTimeout } from "../timeout.ts";
import { extractErrorMessage } from "../useConsole.ts";

type SetupSettingsPane = "accessibility" | "contacts" | "microphone" | "audio" | "reveal-helper";

interface SetupCheckItem {
  readonly id: string;
  readonly layer: "phone-carrier" | "phone-mac" | "phone-paired" | "voice" | "brain";
  readonly label: string;
  readonly status: "ready" | "optional" | "action_needed";
  readonly detail: string;
  readonly settingsPane?: SetupSettingsPane;
  readonly phone?: string;
}

type PhoneControl = "bluetooth" | "adb";
type PhoneRequest = Extract<ConsoleActionRequest, { readonly action: "usePhone" | "forgetPhone" }>;

interface PairedPhone {
  readonly address: string;
  readonly name: string;
  readonly connected: boolean;
}

interface SavedPhone {
  readonly address: string;
  readonly name: string;
  readonly control: PhoneControl;
  readonly adbSerial?: string;
  readonly audioDevice?: string;
}

interface SoundDevice {
  readonly id: string;
  readonly name: string;
  readonly input: boolean;
  readonly output: boolean;
}

interface CallRoute {
  readonly mode: "HandsFree" | "MacContinuity" | "Carrier" | null;
  readonly missing: readonly string[];
}

interface SetupReport {
  readonly platform: string;
  readonly helperAppPath: string;
  readonly helperAppExists: boolean;
  readonly accessibilityTrusted: boolean;
  readonly blackHoleReady: boolean;
  readonly carrierSipReady: boolean;
  readonly carrierStreamsReady: boolean;
  readonly route: CallRoute;
  readonly phones: readonly PairedPhone[];
  readonly savedPhone: SavedPhone | null;
  readonly sounds: readonly SoundDevice[] | null;
  readonly soundAdvice: string;
  readonly items: readonly SetupCheckItem[];
}

interface SetupStoreState {
  readonly loading: boolean;
  readonly report: SetupReport | null;
  readonly error: string;
}

const VALID_LAYERS = new Set<string>(["phone-carrier", "phone-mac", "phone-paired", "voice", "brain"]);
const VALID_STATUSES = new Set<string>(["ready", "optional", "action_needed"]);
const VALID_PANES = new Set<string>(["accessibility", "contacts", "microphone", "audio", "reveal-helper"]);
const VALID_ROUTES = new Set<unknown>(["HandsFree", "MacContinuity", "Carrier", null]);
const ROUTE_WORDS: Readonly<Record<NonNullable<CallRoute["mode"]>, string>> = {
  HandsFree: "Calls from this computer go out through your paired phone.",
  MacContinuity: "Calls from this Mac go out through your iPhone.",
  Carrier: "Calls from this computer go out through your phone company account.",
};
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
  return value.phone === undefined || typeof value.phone === "string";
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function isPairedPhone(value: unknown): value is PairedPhone {
  return isRecord(value) && typeof value.address === "string" && typeof value.name === "string" && typeof value.connected === "boolean";
}

function isSavedPhone(value: unknown): value is SavedPhone {
  return (
    isRecord(value) &&
    typeof value.address === "string" &&
    typeof value.name === "string" &&
    (value.control === "bluetooth" || value.control === "adb") &&
    isOptionalString(value.adbSerial) &&
    isOptionalString(value.audioDevice)
  );
}

function isSoundDevice(value: unknown): value is SoundDevice {
  return isRecord(value) && typeof value.id === "string" && typeof value.name === "string" && typeof value.input === "boolean" && typeof value.output === "boolean";
}

function isCallRoute(value: unknown): value is CallRoute {
  return (
    isRecord(value) &&
    VALID_ROUTES.has(value.mode) &&
    Array.isArray(value.missing) &&
    value.missing.every((sentence) => typeof sentence === "string")
  );
}

function isSetupReport(value: unknown): value is SetupReport {
  if (!isRecord(value)) return false;
  return (
    typeof value.platform === "string" &&
    typeof value.helperAppPath === "string" &&
    typeof value.helperAppExists === "boolean" &&
    typeof value.accessibilityTrusted === "boolean" &&
    typeof value.blackHoleReady === "boolean" &&
    typeof value.carrierSipReady === "boolean" &&
    typeof value.carrierStreamsReady === "boolean" &&
    isCallRoute(value.route) &&
    Array.isArray(value.phones) &&
    value.phones.every(isPairedPhone) &&
    (value.savedPhone === null || isSavedPhone(value.savedPhone)) &&
    (value.sounds === null || (Array.isArray(value.sounds) && value.sounds.every(isSoundDevice))) &&
    typeof value.soundAdvice === "string" &&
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
  return "Optional";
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
      <div className="window">
        <div className="title-bar">
          <form method="dialog">
            <button type="submit" aria-label="Close Accessibility guide" className="close" />
          </form>
          <h2 id="accessibility-guide-title" className="title">
            Enable BlueboxHelper
          </h2>
        </div>
        <div className="separator" />
        <div className="window-pane flex flex-col gap-4 p-4">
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
              ✓ BlueboxHelper is enabled — hands-free Mac Continuity is ready.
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

function PhoneChoice({
  phone,
  saved,
  sounds,
  soundAdvice,
  busy,
  onUse,
}: {
  readonly phone: PairedPhone;
  readonly saved: SavedPhone | null;
  readonly sounds: readonly SoundDevice[] | null;
  readonly soundAdvice: string;
  readonly busy: boolean;
  readonly onUse: (request: PhoneRequest) => void;
}) {
  const mine = saved?.address === phone.address ? saved : null;
  const [control, setControl] = useState<PhoneControl>(mine?.control ?? "bluetooth");
  const [adbSerial, setAdbSerial] = useState(mine?.adbSerial ?? "");
  const kept = mine?.audioDevice ?? "";
  const [audioDevice, setAudioDevice] = useState(sounds?.find((sound) => sound.id === kept || sound.name === kept)?.id ?? kept);
  const shown = phone.name === "" ? phone.address : phone.name;
  const soundLabel = `Sound device of the call (${soundAdvice === "" ? "none lets Bluebox find the phone's own sound" : "on this Mac, the USB sound adapter cabled to the phone"})`;
  const unlisted = sounds !== null && audioDevice !== "" && !sounds.some((sound) => sound.id === audioDevice);

  return (
    <form
      aria-label={`Call through ${shown}`}
      data-story='spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"'
      className="flex w-full flex-wrap items-end gap-2 border-t border-border pt-2 text-xs"
      onSubmit={(event) => {
        event.preventDefault();
        onUse({
          action: "usePhone",
          payload: {
            address: phone.address,
            name: phone.name,
            control,
            ...(control === "adb" && adbSerial.trim() !== "" ? { adbSerial: adbSerial.trim() } : {}),
            ...(audioDevice.trim() === "" ? {} : { audioDevice: audioDevice.trim() }),
          },
        });
      }}
    >
      <label className="flex flex-col gap-0.5">
        <span className="text-muted-foreground">How Bluebox dials and hangs up</span>
        <select
          aria-label={`How Bluebox dials and hangs up on ${shown}`}
          value={control}
          onChange={(event) => setControl(event.target.value === "adb" ? "adb" : "bluetooth")}
          className={cn("border border-border bg-card px-1.5 py-1", focusRing)}
        >
          <option value="bluetooth">Over Bluetooth (iPhone or Android)</option>
          <option value="adb">Over a cable with the Android tool adb (Android only)</option>
        </select>
      </label>
      {control === "adb" ? (
        <label className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Serial number that adb shows (only with several phones)</span>
          <Input
            aria-label={`Serial number that adb shows for ${shown}`}
            value={adbSerial}
            onChange={(event) => setAdbSerial(event.target.value)}
            className="text-xs"
          />
        </label>
      ) : null}
      <label className="flex flex-col gap-0.5">
        <span className="text-muted-foreground">{soundLabel}</span>
        {sounds === null ? (
          <Input
            aria-label={`Sound device for ${shown}`}
            value={audioDevice}
            onChange={(event) => setAudioDevice(event.target.value)}
            className="text-xs"
          />
        ) : (
          <select
            aria-label={`Sound device for ${shown}`}
            value={audioDevice}
            onChange={(event) => setAudioDevice(event.target.value)}
            className={cn("border border-border bg-card px-1.5 py-1", focusRing)}
          >
            <option value="">None: Bluebox finds the phone's own sound</option>
            {unlisted ? <option value={audioDevice}>{`${audioDevice} (as saved; not in the list right now)`}</option> : null}
            {sounds.map((sound) => (
              <option key={sound.id} value={sound.id}>
                {`${sound.name}${sound.input && sound.output ? "" : sound.input ? " (only hears)" : " (only speaks)"}`}
              </option>
            ))}
          </select>
        )}
      </label>
      {soundAdvice !== "" && audioDevice.trim() === "" ? <p className="w-full text-muted-foreground">{soundAdvice}</p> : null}
      <button type="submit" data-sys="btn" disabled={busy} aria-label={`${mine === null ? "Use this phone" : "Save these choices"}: ${shown}`} className={cn("btn shrink-0", focusRing)}>
        {mine === null ? "Use this phone" : "Save these choices"}
      </button>
    </form>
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

  const choosePhone = async (request: PhoneRequest) => {
    setBusyPane("phone");
    setNotice("");
    const controller = new AbortController();
    try {
      const res = await fetch("/api/console/action", {
        method: "POST",
        headers: { "content-type": "application/json", ...consoleHeaders() },
        body: JSON.stringify(request),
        signal: withTimeout(controller.signal, SETUP_TIMEOUT_MS) ?? null,
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as unknown;
        setNotice(extractErrorMessage(payload, `The phone was not changed (HTTP ${String(res.status)}).`));
        return;
      }
      setNotice(
        request.action === "usePhone"
          ? `Calls now go out through ${request.payload.name === "" ? request.payload.address : request.payload.name}.`
          : "The paired phone is forgotten. Bluebox no longer calls through it.",
      );
      await fetchSetupReport();
    } catch {
      setNotice("The phone was not changed: the Control Panel did not answer.");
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
      setNotice("BlueboxHelper Accessibility is ON — hands-free Mac Continuity is ready!");
    } else {
      setNotice("Still waiting — drag BlueboxHelper.app into Accessibility and toggle it ON.");
    }
  };

  const accessibilityGranted = Boolean(report?.accessibilityTrusted);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Local voice needs zero permissions. Carrier SIP needs none either. A paired phone needs Bluetooth and your choice below. Calls through an
          iPhone and this Mac need the toggles below, so Bluebox can also hang up for you.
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
        <Alert variant="destructive">{error}</Alert>
      ) : loading && report === null ? (
        <div role="status" className="border border-border bg-card p-3 text-sm text-muted-foreground">
          Checking local setup…
        </div>
      ) : report !== null ? (
        <div className="flex flex-col gap-2.5">
          <section aria-label="How calls go out" data-story='spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"' className="border border-border bg-secondary px-3.5 py-2.5 text-xs text-foreground">
            <p className="font-bold">{report.route.mode === null ? "This computer cannot place a call yet." : ROUTE_WORDS[report.route.mode]}</p>
            {report.route.mode === "HandsFree" && report.soundAdvice !== "" && report.savedPhone?.audioDevice === undefined ? (
              <p role="note" aria-label="Sound of the call" className="mt-1">
                {report.soundAdvice}
              </p>
            ) : null}
            {report.route.missing.length === 0 ? null : (
              <ul aria-label="Still needed before a call" className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
                {report.route.missing.map((sentence) => (
                  <li key={sentence}>{sentence}</li>
                ))}
              </ul>
            )}
          </section>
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

              {item.settingsPane === "accessibility" ? (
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
              ) : item.id === "phone-saved" && report.savedPhone !== null ? (
                <button
                  type="button"
                  data-sys="btn"
                  data-story='spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"'
                  disabled={busyPane === "phone"}
                  onClick={() => void choosePhone({ action: "forgetPhone" })}
                  className={cn("btn shrink-0", focusRing)}
                >
                  Forget this phone
                </button>
              ) : null}
              {report.phones
                .filter((phone) => phone.address === item.phone)
                .map((phone) => (
                  <PhoneChoice
                    key={phone.address}
                    phone={phone}
                    saved={report.savedPhone}
                    sounds={report.sounds}
                    soundAdvice={report.soundAdvice}
                    busy={busyPane === "phone"}
                    onUse={(request) => void choosePhone(request)}
                  />
                ))}
            </div>
          ))}
        </div>
      ) : null}

      <div className="border-t border-border pt-3">
        <pre
          data-sys="monaco"
          className="overflow-x-auto border border-border bg-secondary p-3 text-xs text-foreground"
        >
          <code>{`# Live Voice Mode for ANY agent or CLI (zero phone call)
pnpm bluebox talk --cmd "claude -p" --voice af_heart

# Carrier SIP (Telnyx, Twilio SIP, VoIP.ms, SignalWire)
BLUEBOX_SIP_HOST=sip.telnyx.com BLUEBOX_SIP_USER=... BLUEBOX_SIP_PASSWORD=... \\
  pnpm bluebox call live --mode Carrier --to +14155550101`}</code>
        </pre>
      </div>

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
