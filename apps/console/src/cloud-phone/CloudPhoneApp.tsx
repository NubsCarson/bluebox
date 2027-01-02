// spec/cloud/money.md, "Story: Pay first, then use"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"; spec/cloud/keep.md, "Story: Let it go on before my minutes run out"
import { Alert, Button, cn, Input, Textarea } from "@repo/ui";
import { useId, useState, useTransition } from "react";
import { Tick } from "../calls/parts.tsx";
import { LinkButton } from "../cloud/parts.tsx";
import { Handset, PhoneStage } from "../cloud/PhoneStage.tsx";
import { BlueboxMark } from "../components/shared.tsx";
import { createResource, useResource } from "../resource.ts";
import {
  CLOUD_VOICES,
  confirmCallerIdVerify,
  DEFAULT_AUTO_REFILL_LIMIT_MICROS,
  endCloudCall,
  fetchCloudCalls,
  fetchCloudHealth,
  fetchCloudNumbers,
  fetchCloudPlanState,
  formatMicrosAsDollars,
  formatPhoneDisplay,
  isActiveCall,
  naturalOpeningPreview,
  provisionDedicatedBlueboxNumber,
  QUICK_CALL_PROMPTS,
  releaseCloudPhoneNumber,
  sendCloudCallDtmf,
  setCloudAutoRefill,
  startCallerIdVerify,
  startCloudCall,
  type AccountPhoneNumber,
  type CloudCallRecord,
  type CloudCallsSnapshot,
  type CloudPhonePlanState,
  type PhoneAuthVerifyResult,
} from "./client.ts";
import { PhoneSignIn } from "./PhoneSignIn.tsx";

type TabId = "call" | "live" | "numbers" | "plan";

interface LoadedWorkspace {
  readonly kind: "loading" | "sign-in" | "gated" | "ready";
  readonly calls: CloudCallsSnapshot | null;
  readonly numbers: readonly AccountPhoneNumber[];
  readonly plan: CloudPhonePlanState | null;
  readonly phoneSmsAuthOpen: boolean;
  readonly notice: string;
}

const EMPTY_PLAN: CloudPhonePlanState = {
  leftMicros: 0,
  planOpen: false,
  planEnding: false,
  freeCallAvailable: false,
  keepGoingOn: false,
  keepGoingLimitMicros: DEFAULT_AUTO_REFILL_LIMIT_MICROS,
  keepGoingAddedMicros: 0,
  keepGoingProblem: null,
};

const DTMF_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"] as const;

async function loadCloudPhoneState(signal: AbortSignal): Promise<LoadedWorkspace> {
  const callsReply = await fetchCloudCalls(signal);
  if (!callsReply.ok) {
    if (callsReply.refusal.error === "NOT_OPEN") {
      return { kind: "gated", calls: null, numbers: [], plan: null, phoneSmsAuthOpen: false, notice: "" };
    }
    const health = await fetchCloudHealth(signal);
    const phoneSmsAuthOpen = health.ok && health.gives.capabilities?.phone_sms_auth === true;
    const cloudCallsOpen = !health.ok || health.gives.capabilities?.cloud_calls !== false;
    if (!cloudCallsOpen) {
      return { kind: "gated", calls: null, numbers: [], plan: null, phoneSmsAuthOpen: false, notice: "" };
    }
    return {
      kind: "sign-in",
      calls: null,
      numbers: [],
      plan: null,
      phoneSmsAuthOpen,
      notice: callsReply.refusal.error === "SIGN_IN" ? "" : callsReply.refusal.message,
    };
  }
  const [numbersReply, planReply] = await Promise.all([fetchCloudNumbers(signal), fetchCloudPlanState(signal)]);
  return {
    kind: "ready",
    calls: callsReply.gives,
    numbers: numbersReply.ok ? numbersReply.gives.numbers : [],
    plan: planReply.ok ? planReply.gives : EMPTY_PLAN,
    phoneSmsAuthOpen: false,
    notice: "",
  };
}

function makeWorkspaceResource() {
  return createResource<LoadedWorkspace>(
    { kind: "loading", calls: null, numbers: [], plan: null, phoneSmsAuthOpen: false, notice: "" },
    loadCloudPhoneState,
  );
}

function statusLabel(call: CloudCallRecord): string {
  if (call.ending) return "Hanging up…";
  if (call.status === "starting") return "Starting…";
  if (call.status === "ringing") return "Ringing…";
  if (call.status === "talking") return "Talking";
  if (call.status === "failed") return call.broke ? "Failed · $0" : "Ended";
  return "Done";
}

function numberMonthlyLabel(item: Pick<AccountPhoneNumber, "monthlyCents" | "carrier">): string {
  const cents = item.monthlyCents > 0 ? item.monthlyCents : item.carrier === "twilio" ? 115 : 100;
  return `${formatMicrosAsDollars(cents * 10_000)}/mo`;
}

function GatedScreen() {
  return (
    <PhoneStage room="blue" way={["/get", "Get Bluebox"]}>
      <section aria-label="Cloud calls status" data-ph="step">
        <div data-ph="middle">
          <h1 data-ph="big">
            Not open yet.
            <Handset />
          </h1>
        </div>
        <div data-ph="foot">
          <div data-ph="small">
            <p>Calls without a Mac are not open yet. Today Bluebox places calls through a Mac and an iPhone.</p>
          </div>
          <div data-ph="key">
            <LinkButton href="/get" strong size="lg">
              Get Bluebox
            </LinkButton>
          </div>
        </div>
      </section>
    </PhoneStage>
  );
}

function EmailSignInScreen() {
  return (
    <PhoneStage room="blue" way={["/get", "Get Bluebox"]}>
      <section aria-label="Sign in for Cloud Phone" data-ph="step">
        <div data-ph="middle">
          <h1 data-ph="big">
            Sign in first.
            <Handset />
          </h1>
        </div>
        <div data-ph="foot">
          <div data-ph="small">
            <p>Sign in with your Bluebox email account to place US calls without a Mac.</p>
          </div>
          <div data-ph="key">
            <LinkButton href="/sign-in" strong size="lg">
              Sign in
            </LinkButton>
          </div>
        </div>
      </section>
    </PhoneStage>
  );
}

function CallCard({
  call,
  busy,
  onHangUp,
  onSendDtmf,
}: {
  readonly call: CloudCallRecord;
  readonly busy: boolean;
  readonly onHangUp: (callId: string) => void;
  readonly onSendDtmf: (callId: string, digit: string) => void;
}) {
  const [keypadOpen, setKeypadOpen] = useState(false);
  const active = isActiveCall(call);
  const counterparty = call.direction === "inbound" ? call.fromNumber : call.toNumber;
  const opening = naturalOpeningPreview(call.callerName, call.task);

  return (
    <article
      aria-label={`${call.direction === "inbound" ? "Inbound" : "Outbound"} call ${formatPhoneDisplay(counterparty)}`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
              call.direction === "inbound" ? "bg-accent text-warn" : "bg-primary text-primary-foreground",
            )}
          >
            {call.direction === "inbound" ? "Inbound" : "Outbound"}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
            {active ? <span aria-hidden="true" data-bbx="pulse" className="size-2 rounded-full bg-ok" /> : null}
            {statusLabel(call)}
          </span>
        </div>
        <span className="rounded-full border border-border bg-background px-2.5 py-0.5 text-xs text-muted-foreground">Not recorded</span>
      </div>

      <div className="flex flex-col gap-0.5">
        <h3 className="text-lg font-semibold text-foreground">{formatPhoneDisplay(counterparty)}</h3>
        <p className="text-sm text-muted-foreground">{call.task}</p>
        {call.turns.length === 0 && active ? (
          <p className="text-xs text-muted-foreground">Opening: “{opening}”</p>
        ) : null}
      </div>

      {call.turns.length > 0 ? (
        <ol aria-label="Live turns" className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3">
          {call.turns.map((turn, index) => (
            <li key={`${call.id}-${String(index)}-${String(turn.at)}`} className="flex flex-col gap-0.5 text-sm">
              <span className={cn("text-xs font-semibold", turn.who === "bluebox" ? "text-info" : "text-muted-foreground")}>
                {turn.who === "bluebox" ? "Bluebox" : "Them"}
              </span>
              <span className="text-foreground">{turn.words}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {!active && call.result !== "" ? (
        <p className="rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground">
          {call.result}
          {call.broke ? " · Charged $0." : call.chargedMicros > 0 ? ` · ${formatMicrosAsDollars(call.chargedMicros)}` : ""}
        </p>
      ) : null}

      {active ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              size="md"
              loading={call.ending}
              onClick={() => onHangUp(call.id)}
              className="min-h-11 flex-1 font-semibold"
            >
              Hang up
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={busy}
              onClick={() => setKeypadOpen((prev) => !prev)}
              className="min-h-11"
            >
              {keypadOpen ? "Hide keypad" : "Keypad"}
            </Button>
          </div>
          {keypadOpen ? (
            <div role="group" aria-label="Phone menu keypad" className="grid grid-cols-3 gap-1.5 pt-1">
              {DTMF_KEYS.map((digit) => (
                <Button
                  key={digit}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => onSendDtmf(call.id, digit)}
                  className="min-h-10 font-mono text-base"
                >
                  {digit}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function CallDialerTab({
  callerName,
  onCallerName,
  who,
  onWho,
  what,
  onWhat,
  voice,
  onVoice,
  activeNumbers,
  selectedFrom,
  onSelectFrom,
  busy,
  onSubmit,
}: {
  readonly callerName: string;
  readonly onCallerName: (next: string) => void;
  readonly who: string;
  readonly onWho: (next: string) => void;
  readonly what: string;
  readonly onWhat: (next: string) => void;
  readonly voice: string;
  readonly onVoice: (next: string) => void;
  readonly activeNumbers: readonly AccountPhoneNumber[];
  readonly selectedFrom: string;
  readonly onSelectFrom: (e164: string) => void;
  readonly busy: boolean;
  readonly onSubmit: () => void;
}) {
  const callerNameId = useId();
  return (
    <section aria-label="Call dialer" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Who should Bluebox call?</h1>
        <p className="text-sm text-muted-foreground">
          Place 1 US call at a time with a natural opening. No audio recording.
        </p>
      </div>

      <form
        aria-label="Start a cloud call"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
          <label htmlFor={callerNameId} className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Calling for
          </label>
          <Input
            id={callerNameId}
            value={callerName}
            onChange={(event) => onCallerName(event.target.value)}
            placeholder="Your name (e.g. Alex)"
            className="min-h-11"
          />
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-foreground">
              Who (US phone number)
              <Input
                type="tel"
                inputMode="tel"
                placeholder="+1 (415) 555-0101"
                value={who}
                onChange={(event) => onWho(event.target.value)}
                className="mt-1 min-h-11"
              />
            </label>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-foreground">
              What
              <Textarea
                rows={2}
                placeholder={QUICK_CALL_PROMPTS[0]}
                value={what}
                onChange={(event) => onWhat(event.target.value)}
                className="mt-1"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {QUICK_CALL_PROMPTS.map((prompt) => (
            <Button
              key={prompt}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onWhat(prompt)}
              className="rounded-full text-xs"
            >
              {prompt}
            </Button>
          ))}
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Voice</span>
          <div role="group" aria-label="Voice picker" className="flex flex-wrap gap-1.5">
            {CLOUD_VOICES.map((candidate) => (
              <Button
                key={candidate.id}
                type="button"
                variant={voice === candidate.id ? "primary" : "outline"}
                size="sm"
                onClick={() => onVoice(candidate.id)}
                className="rounded-full"
              >
                {candidate.name}
              </Button>
            ))}
          </div>
          {activeNumbers.length > 0 ? (
            <div className="mt-2 flex flex-col gap-1.5 border-t border-border pt-3">
              <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Caller ID</span>
              <div className="flex flex-wrap gap-1.5">
                {activeNumbers.map((item) => {
                  const picked = (selectedFrom === "" ? activeNumbers[0]?.e164 : selectedFrom) === item.e164;
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      variant={picked ? "primary" : "outline"}
                      size="sm"
                      onClick={() => onSelectFrom(item.e164)}
                      className="rounded-full text-xs"
                    >
                      {formatPhoneDisplay(item.e164)}{" "}
                      {item.kind === "verified_caller_id" ? "✓" : `(${numberMonthlyLabel(item)})`}
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        <Button type="submit" variant="primary" size="lg" loading={busy} className="min-h-14 w-full text-lg font-semibold">
          {busy ? "Dialing…" : "Go"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          US numbers only · 1 call at a time · Not recorded · $0 on our-side failure.
        </p>
      </form>
    </section>
  );
}

function LiveCallsTab({
  activeCalls,
  finishedCalls,
  busy,
  onRefresh,
  onNewCall,
  onHangUp,
  onSendDtmf,
}: {
  readonly activeCalls: readonly CloudCallRecord[];
  readonly finishedCalls: readonly CloudCallRecord[];
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onNewCall: () => void;
  readonly onHangUp: (callId: string) => void;
  readonly onSendDtmf: (callId: string, digit: string) => void;
}) {
  return (
    <section aria-label="Live call stage" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Live calls ({String(activeCalls.length)})</h1>
          <p className="text-sm text-muted-foreground">1 call at a time · Never recorded</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" loading={busy} onClick={onRefresh}>
            Refresh
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onNewCall}>
            + New call
          </Button>
        </div>
      </div>

      {activeCalls.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
          <p className="text-base font-semibold text-foreground">No calls on the line right now.</p>
          <p className="text-sm text-muted-foreground">Start a US call from the Call tab.</p>
          <Button type="button" variant="primary" size="md" onClick={onNewCall}>
            Start a call
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {activeCalls.map((call) => (
            <CallCard key={call.id} call={call} busy={busy} onHangUp={onHangUp} onSendDtmf={onSendDtmf} />
          ))}
        </div>
      )}

      {finishedCalls.length > 0 ? (
        <div className="flex flex-col gap-3 pt-2">
          <h2 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">Recent</h2>
          {finishedCalls.map((call) => (
            <CallCard key={call.id} call={call} busy={busy} onHangUp={onHangUp} onSendDtmf={onSendDtmf} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function NumbersTab({
  activeNumbers,
  busy,
  onProvisionDedicated,
  onReleaseNumber,
  onStartExtraCallerId,
  onConfirmExtraCallerId,
  extraVerifyId,
}: {
  readonly activeNumbers: readonly AccountPhoneNumber[];
  readonly busy: boolean;
  readonly onProvisionDedicated: (areaCode: string) => void;
  readonly onReleaseNumber: (id: string) => void;
  readonly onStartExtraCallerId: (phone: string) => void;
  readonly onConfirmExtraCallerId: (code: string) => void;
  readonly extraVerifyId: string | null;
}) {
  const [areaCode, setAreaCode] = useState("");
  const [extraPhone, setExtraPhone] = useState("");
  const [extraCode, setExtraCode] = useState("");
  const areaCodeId = useId();
  const extraPhoneId = useId();
  const extraCodeId = useId();

  const verifiedNumbers = activeNumbers.filter((item) => item.kind === "verified_caller_id");
  const dedicatedNumbers = activeNumbers.filter((item) => item.kind === "dedicated_bluebox");

  return (
    <section aria-label="Numbers and Caller ID" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Numbers &amp; Caller ID</h1>
        <p className="text-sm text-muted-foreground">
          Add a dedicated Bluebox US number ($1.15/mo on Twilio, $1/mo on Telnyx) for outbound calls and answering inbound calls, 1 call at a time.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">Dedicated Bluebox number</h2>
          <span className="text-sm font-semibold text-info">$1.15/mo on Twilio</span>
        </div>
        <p className="text-sm text-muted-foreground">
          Works immediately for outbound US calls and answers inbound calls when you forward missed calls, 1 call at a time.
        </p>

        {dedicatedNumbers.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {dedicatedNumbers.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background p-3">
                <div>
                  <p className="font-semibold text-foreground">{formatPhoneDisplay(item.e164)}</p>
                  <p className="text-xs text-muted-foreground">
                    Inbound + Outbound · {numberMonthlyLabel(item)} · {item.carrier}
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => onReleaseNumber(item.id)}>
                  Release
                </Button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-28 flex-1 flex-col gap-1">
            <label htmlFor={areaCodeId} className="text-xs text-muted-foreground">
              US area code (optional)
            </label>
            <Input
              id={areaCodeId}
              inputMode="numeric"
              maxLength={3}
              placeholder="415"
              value={areaCode}
              onChange={(event) => setAreaCode(event.target.value)}
            />
          </div>
          <Button type="button" variant="primary" size="md" loading={busy} onClick={() => onProvisionDedicated(areaCode)} className="min-h-11">
            Add dedicated number ($1.15/mo)
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">Verified Caller ID</h2>
        <p className="text-xs text-muted-foreground">
          US numbers only. With Twilio as carrier, outbound calls require a dedicated Bluebox number unless your number is also verified in Twilio Outgoing Caller IDs.
        </p>
        {verifiedNumbers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No personal Caller ID verified yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {verifiedNumbers.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2 rounded-xl border border-ok/40 bg-background p-3">
                <div className="flex items-center gap-2">
                  <Tick className="text-ok" />
                  <div>
                    <p className="font-semibold text-foreground">{formatPhoneDisplay(item.e164)}</p>
                    <p className="text-xs text-muted-foreground">Verified Caller ID ✓ · $0/mo</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">Verify a personal US number</h2>
        {extraVerifyId === null ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor={extraPhoneId} className="text-xs text-muted-foreground">
                US phone number
              </label>
              <Input
                id={extraPhoneId}
                type="tel"
                inputMode="tel"
                placeholder="(415) 555-0199"
                value={extraPhone}
                onChange={(event) => setExtraPhone(event.target.value)}
              />
            </div>
            <Button type="button" variant="outline" size="md" loading={busy} onClick={() => onStartExtraCallerId(extraPhone)} className="min-h-11">
              Send 6-digit code
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-1 flex-col gap-1">
              <label htmlFor={extraCodeId} className="text-xs text-muted-foreground">
                6-digit code
              </label>
              <Input
                id={extraCodeId}
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={extraCode}
                onChange={(event) => setExtraCode(event.target.value)}
              />
            </div>
            <Button type="button" variant="primary" size="md" loading={busy} onClick={() => onConfirmExtraCallerId(extraCode)} className="min-h-11">
              Confirm Caller ID
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function PlanTab({
  plan,
  busy,
  onToggleAutoRefill,
}: {
  readonly plan: CloudPhonePlanState;
  readonly busy: boolean;
  readonly onToggleAutoRefill: () => void;
}) {
  return (
    <section aria-label="Plan and Auto-Refill" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Plan &amp; Auto-Refill</h1>
        <p className="text-sm text-muted-foreground">One Bluebox plan. Cloud calls require an active plan; no free cloud call.</p>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">Bluebox</h2>
          <span className="text-lg font-semibold text-info">$9.99/mo</span>
        </div>
        <p className="text-sm text-muted-foreground">
          $9.99/mo plan required for cloud calls (US numbers only, 1 call at a time). Calls that fail on our side always cost $0.
        </p>
        <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm">
          <span className="text-muted-foreground">Wallet balance</span>
          <span className="font-semibold text-foreground">{formatMicrosAsDollars(plan.leftMicros)}</span>
        </div>
        <div className="flex flex-col gap-2 pt-1">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">One-time top-ups</span>
          <div className="grid grid-cols-3 gap-2">
            {(["$10", "$25", "$100"] as const).map((amount) => (
              <Button key={amount} asChild variant="outline" size="md" className="min-h-11 font-semibold">
                <a href="/billing">{amount}</a>
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-semibold text-foreground">Auto-refill ($10)</h2>
            <p className="text-xs text-muted-foreground">
              {plan.keepGoingOn
                ? `On · Adds $10 automatically when low (max ${formatMicrosAsDollars(plan.keepGoingLimitMicros)}/mo).`
                : "Off by default · Never charges automatically unless you switch it on."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Toggle $10 auto-refill"
            aria-checked={plan.keepGoingOn}
            disabled={busy}
            onClick={onToggleAutoRefill}
            className={cn(
              "relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors",
              plan.keepGoingOn ? "border-primary bg-primary" : "border-input bg-muted",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-block size-6 rounded-full bg-foreground transition-transform",
                plan.keepGoingOn ? "translate-x-7" : "translate-x-1",
              )}
            />
          </button>
        </div>
      </div>
    </section>
  );
}

function BottomTabs({
  tab,
  activeCount,
  onSelect,
}: {
  readonly tab: TabId;
  readonly activeCount: number;
  readonly onSelect: (next: TabId) => void;
}) {
  const items: readonly { readonly id: TabId; readonly label: string }[] = [
    { id: "call", label: "Call" },
    { id: "live", label: `Live (${String(activeCount)})` },
    { id: "numbers", label: "Numbers" },
    { id: "plan", label: "Plan" },
  ];
  return (
    <nav
      data-cloud-phone-tabs=""
      aria-label="Cloud Phone navigation"
      className="fixed right-0 bottom-0 left-0 z-20 border-t border-border bg-background/95 backdrop-blur"
    >
      <div role="tablist" className="mx-auto grid w-full max-w-lg grid-cols-4 gap-1 px-2 pt-1.5">
        {items.map((item) => {
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelect(item.id)}
              className={cn(
                "flex min-h-12 items-center justify-center rounded-xl px-2 text-sm font-semibold transition-colors",
                selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function TopBar({ activeCount }: { readonly activeCount: number }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur">
      <a href="/phone" className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground no-underline">
        <BlueboxMark className="size-6 shrink-0" />
        <span>bluebox</span>
      </a>
      <div className="flex items-center gap-2">
        <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs text-muted-foreground">Not recorded</span>
        {activeCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold text-ok">
            <span aria-hidden="true" data-bbx="pulse" className="size-2 rounded-full bg-ok" />
            {String(activeCount)} live
          </span>
        ) : null}
      </div>
    </header>
  );
}

function makeCloudPhoneActions({
  loaded,
  resource,
  plan,
  activeNumbers,
  selectedFrom,
  verifiedCallerHint,
  callerName,
  voice,
  who,
  what,
  setWho,
  setWhat,
  setTab,
  setExtraVerifyId,
  extraVerifyId,
  setStatusMessage,
  setProblem,
  startTransition,
}: {
  readonly loaded: LoadedWorkspace;
  readonly resource: ReturnType<typeof makeWorkspaceResource>;
  readonly plan: CloudPhonePlanState;
  readonly activeNumbers: readonly AccountPhoneNumber[];
  readonly selectedFrom: string;
  readonly verifiedCallerHint: string | null;
  readonly callerName: string;
  readonly voice: string;
  readonly who: string;
  readonly what: string;
  readonly setWho: (next: string) => void;
  readonly setWhat: (next: string) => void;
  readonly setTab: (next: TabId) => void;
  readonly setExtraVerifyId: (next: string | null) => void;
  readonly extraVerifyId: string | null;
  readonly setStatusMessage: (next: string) => void;
  readonly setProblem: (next: string) => void;
  readonly startTransition: (fn: () => void | Promise<void>) => void;
}) {
  const reloadNow = async () => {
    const refreshed = await loadCloudPhoneState(new AbortController().signal);
    if (refreshed.kind === "ready") resource.set(refreshed);
  };

  const launchCall = () => {
    const cleanWho = who.trim();
    const cleanWhat = what.trim();
    if (cleanWho === "" || cleanWhat === "") {
      setProblem("Enter who to call and what to ask.");
      return;
    }
    setProblem("");
    setStatusMessage("");
    const effectiveFrom = selectedFrom !== "" ? selectedFrom : (activeNumbers[0]?.e164 ?? verifiedCallerHint ?? undefined);
    startTransition(async () => {
      const reply = await startCloudCall({
        to: cleanWho,
        task: cleanWhat,
        callerName: callerName.trim(),
        voice,
        ...(effectiveFrom === undefined ? {} : { from: effectiveFrom }),
      });
      if (!reply.ok) {
        setProblem(reply.refusal.message);
        return;
      }
      await reloadNow();
      setWho("");
      setWhat("");
      setTab("live");
      setStatusMessage("Call started.");
    });
  };

  const handleHangUp = (callId: string) => {
    setProblem("");
    startTransition(async () => {
      const reply = await endCloudCall(callId);
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        await reloadNow();
        setStatusMessage("Hang up sent.");
      }
    });
  };

  const handleSendDtmf = (callId: string, digit: string) => {
    setProblem("");
    startTransition(async () => {
      const reply = await sendCloudCallDtmf(callId, digit);
      if (!reply.ok) setProblem(reply.refusal.message);
      else setStatusMessage(`Sent keypad tone ${digit}.`);
    });
  };

  const handleProvisionDedicated = (areaCode: string) => {
    setProblem("");
    const cleanArea = areaCode.replace(/\D/g, "").slice(0, 3);
    startTransition(async () => {
      const reply = await provisionDedicatedBlueboxNumber(cleanArea.length === 3 ? { areaCode: cleanArea } : {});
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        await reloadNow();
        setStatusMessage(
          `Dedicated Bluebox number ${formatPhoneDisplay(reply.gives.number.e164)} is active (${numberMonthlyLabel(reply.gives.number)}).`,
        );
      }
    });
  };

  const handleReleaseNumber = (id: string) => {
    setProblem("");
    startTransition(async () => {
      const reply = await releaseCloudPhoneNumber(id);
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        await reloadNow();
        setStatusMessage("Number released.");
      }
    });
  };

  const handleStartExtraCallerId = (phone: string) => {
    if (phone.trim() === "") {
      setProblem("Enter the US phone number to verify.");
      return;
    }
    setProblem("");
    startTransition(async () => {
      const reply = await startCallerIdVerify(phone.trim(), "sms");
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        setExtraVerifyId(reply.gives.verificationId);
        setStatusMessage(`Sent a 6-digit Caller ID code to ${formatPhoneDisplay(reply.gives.e164)}.`);
      }
    });
  };

  const handleConfirmExtraCallerId = (code: string) => {
    if (extraVerifyId === null) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setProblem("Enter the 6-digit verification code.");
      return;
    }
    setProblem("");
    startTransition(async () => {
      const reply = await confirmCallerIdVerify(extraVerifyId, digits);
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        setExtraVerifyId(null);
        await reloadNow();
        setStatusMessage(`Verified Caller ID ${formatPhoneDisplay(reply.gives.number.e164)} ✓`);
      }
    });
  };

  const handleToggleAutoRefill = () => {
    const nextOn = !plan.keepGoingOn;
    const limit = plan.keepGoingLimitMicros > 0 ? plan.keepGoingLimitMicros : DEFAULT_AUTO_REFILL_LIMIT_MICROS;
    setProblem("");
    startTransition(async () => {
      const reply = await setCloudAutoRefill(nextOn, limit);
      if (!reply.ok) setProblem(reply.refusal.message);
      else {
        if (loaded.kind === "ready") resource.set({ ...loaded, plan: reply.gives });
        setStatusMessage(reply.gives.keepGoingOn ? "Auto-refill ($10) switched on." : "Auto-refill switched off.");
      }
    });
  };

  return {
    reloadNow,
    launchCall,
    handleHangUp,
    handleSendDtmf,
    handleProvisionDedicated,
    handleReleaseNumber,
    handleStartExtraCallerId,
    handleConfirmExtraCallerId,
    handleToggleAutoRefill,
  };
}

export function CloudPhoneApp({ address }: { readonly address: URL }) {
  const [resource] = useState(makeWorkspaceResource);
  const loaded = useResource(resource);
  const [tab, setTab] = useState<TabId>("call");
  const [callerName, setCallerName] = useState("Alex");
  const [voice, setVoice] = useState<string>(CLOUD_VOICES[0]?.id ?? "ready_skylar");
  const [selectedFrom, setSelectedFrom] = useState("");
  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const [extraVerifyId, setExtraVerifyId] = useState<string | null>(null);
  const [verifiedCallerHint, setVerifiedCallerHint] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, startTransition] = useTransition();

  const pairCode = address.searchParams.get("pair") ?? undefined;
  const allCalls = loaded.calls?.calls ?? [];
  const activeCalls = allCalls.filter(isActiveCall);
  const finishedCalls = allCalls.filter((call) => !isActiveCall(call));
  const activeNumbers = loaded.numbers.filter((item) => item.status === "active");
  const plan = loaded.plan ?? EMPTY_PLAN;

  const actions = makeCloudPhoneActions({
    loaded,
    resource,
    plan,
    activeNumbers,
    selectedFrom,
    verifiedCallerHint,
    callerName,
    voice,
    who,
    what,
    setWho,
    setWhat,
    setTab,
    setExtraVerifyId,
    extraVerifyId,
    setStatusMessage,
    setProblem,
    startTransition,
  });

  const handleSignedIn = (verified: PhoneAuthVerifyResult, dedicated?: AccountPhoneNumber) => {
    setVerifiedCallerHint(verified.verifiedCallerId);
    setStatusMessage(`Signed in as ${formatPhoneDisplay(verified.verifiedCallerId)}.`);
    startTransition(async () => {
      const next = await loadCloudPhoneState(new AbortController().signal);
      if (next.kind === "ready" && dedicated !== undefined && !next.numbers.some((item) => item.id === dedicated.id)) {
        resource.set({ ...next, numbers: [...next.numbers, dedicated] });
      } else {
        resource.set(next);
      }
    });
  };

  if (loaded.kind === "gated") {
    return <GatedScreen />;
  }
  if (loaded.kind === "sign-in" && !loaded.phoneSmsAuthOpen) {
    return <EmailSignInScreen />;
  }

  const showWorkspace = loaded.kind === "ready";
  return (
    <div data-cloud-phone="" className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col">
        <TopBar activeCount={activeCalls.length} />
        <main className="flex flex-1 flex-col gap-4 px-4 pt-5 pb-24">
          {loaded.kind === "loading" ? (
            <div role="status" className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              Loading Cloud Phone…
            </div>
          ) : null}
          {loaded.kind === "sign-in" && loaded.phoneSmsAuthOpen ? (
            <PhoneSignIn agentPairCode={pairCode} onSignedIn={handleSignedIn} />
          ) : null}
          {showWorkspace ? (
            <>
              {statusMessage === "" ? null : (
                <p role="status" className="rounded-xl border border-ok/40 bg-card px-3.5 py-2.5 text-sm text-foreground">
                  {statusMessage}
                </p>
              )}
              {problem === "" ? null : <Alert variant="destructive">{problem}</Alert>}
              {tab === "call" ? (
                <CallDialerTab
                  callerName={callerName}
                  onCallerName={setCallerName}
                  who={who}
                  onWho={setWho}
                  what={what}
                  onWhat={setWhat}
                  voice={voice}
                  onVoice={setVoice}
                  activeNumbers={activeNumbers}
                  selectedFrom={selectedFrom}
                  onSelectFrom={setSelectedFrom}
                  busy={busy}
                  onSubmit={actions.launchCall}
                />
              ) : null}
              {tab === "live" ? (
                <LiveCallsTab
                  activeCalls={activeCalls}
                  finishedCalls={finishedCalls}
                  busy={busy}
                  onRefresh={() => startTransition(actions.reloadNow)}
                  onNewCall={() => setTab("call")}
                  onHangUp={actions.handleHangUp}
                  onSendDtmf={actions.handleSendDtmf}
                />
              ) : null}
              {tab === "numbers" ? (
                <NumbersTab
                  activeNumbers={activeNumbers}
                  busy={busy}
                  onProvisionDedicated={actions.handleProvisionDedicated}
                  onReleaseNumber={actions.handleReleaseNumber}
                  onStartExtraCallerId={actions.handleStartExtraCallerId}
                  onConfirmExtraCallerId={actions.handleConfirmExtraCallerId}
                  extraVerifyId={extraVerifyId}
                />
              ) : null}
              {tab === "plan" ? <PlanTab plan={plan} busy={busy} onToggleAutoRefill={actions.handleToggleAutoRefill} /> : null}
            </>
          ) : null}
        </main>
        {showWorkspace ? <BottomTabs tab={tab} activeCount={activeCalls.length} onSelect={setTab} /> : null}
      </div>
    </div>
  );
}
