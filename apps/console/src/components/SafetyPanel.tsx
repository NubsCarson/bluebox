import { Policy, formatPhoneDisplay, normalizePhoneNumber } from "@bluebox/core";
import { Button, Card, CardTitle, Checkbox, Input, Label, cn, focusRing } from "@repo/ui";
import { useState, type FormEvent } from "react";
import type { ConsoleSnapshot } from "../runtime.vibe";
import type { ConsoleActions } from "../useConsole.ts";

const POSTURE_OPTIONS: readonly {
  readonly posture: Policy.SafetyPosture;
  readonly label: string;
  readonly summary: string;
  readonly tone: string;
}[] = [
  {
    posture: "LocalSafe",
    label: "LocalSafe",
    summary: "Local rehearsal only — live dialing hard-blocked.",
    tone: "bg-ok",
  },
  {
    posture: "Supervised",
    label: "Supervised",
    summary: "Allowlisted numbers only. You approve each call with Touch ID or your Mac password.",
    tone: "bg-warn",
  },
  {
    posture: "LiveAutonomous",
    label: "LiveAutonomous",
    summary: "You still approve each call yourself. After that the agent talks on its own.",
    tone: "bg-info",
  },
];

function AllowlistCard({
  snapshot,
  actions,
}: {
  readonly snapshot: ConsoleSnapshot;
  readonly actions: ConsoleActions;
}) {
  const [phoneInput, setPhoneInput] = useState("");
  const normalizedPreview = normalizePhoneNumber(phoneInput);
  const canAdd =
    normalizedPreview !== undefined && Policy.canAddAllowlistNumber(snapshot.policy, normalizedPreview, true);

  const handleAddAllowlist = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canAdd || normalizedPreview === undefined) return;
    actions.addAllowlistNumber(normalizedPreview);
    setPhoneInput("");
  };

  return (
    <Card className="gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <CardTitle>Destination Allowlist</CardTitle>
        <span className="font-mono text-xs text-muted-foreground">
          {snapshot.policy.allowlist.length} allowed
        </span>
      </div>

      <form onSubmit={handleAddAllowlist} className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Input
            aria-label="Allowlist phone number"
            placeholder="+1 (555) 010-0199"
            value={phoneInput}
            invalid={phoneInput.trim() !== "" && normalizedPreview === undefined}
            onChange={(event) => setPhoneInput(event.target.value)}
            className="font-mono text-xs"
          />
          <Button type="submit" size="sm" disabled={!canAdd}>
            Add
          </Button>
        </div>
        {phoneInput.trim() !== "" ? (
          <p className="font-mono text-xs text-muted-foreground">
            {normalizedPreview !== undefined
              ? `Normalized E.164: ${normalizedPreview} (${formatPhoneDisplay(normalizedPreview)})`
              : "Invalid phone number — enter E.164 (+country...) or 10-digit NANP."}
          </p>
        ) : null}
      </form>

      {snapshot.policy.allowlist.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-background px-4 py-5 text-center text-xs text-muted-foreground">
          No outbound numbers allowlisted. Live dialing remains blocked for every destination.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {snapshot.policy.allowlist.map((destination) => (
            <li
              key={destination}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
            >
              <div className="flex flex-col">
                <span className="font-mono text-xs font-medium text-foreground">
                  {formatPhoneDisplay(destination)}
                </span>
                <span className="font-mono text-xs text-muted-foreground">{destination}</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={!Policy.canRemoveAllowlistNumber(snapshot.policy, destination)}
                onClick={() => actions.removeAllowlistNumber(destination)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PolicyAuditCard({ snapshot }: { readonly snapshot: ConsoleSnapshot }) {
  const recentAudit = snapshot.policy.auditLog.slice().reverse().slice(0, 8);
  const recentConsoleEvents = snapshot.metadata.auditEvents
    .filter((entry) => entry.category === "policy")
    .slice(0, 5);

  return (
    <Card className="gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <CardTitle>Policy Audit Log</CardTitle>
        <span className="font-mono text-xs text-muted-foreground">
          {snapshot.policy.auditLog.length} dial evals
        </span>
      </div>

      {recentAudit.length === 0 && recentConsoleEvents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-background px-4 py-4 text-center text-xs text-muted-foreground">
          Append-only policy audit trail is empty.
        </div>
      ) : (
        <ul className="flex flex-col gap-1.5 font-mono text-xs">
          {recentAudit.map((entry) => (
            <li
              key={`dial-${String(entry.seq)}`}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-1.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 shrink-0 rounded-full", entry.permitted ? "bg-ok" : "bg-destructive")}
                />
                <span className="text-muted-foreground">#{entry.seq}</span>
                <span className="truncate text-foreground">
                  {entry.actionKind} {formatPhoneDisplay(entry.destination)}
                </span>
              </span>
              <span className={entry.permitted ? "text-ok" : "text-destructive"}>
                {entry.permitted ? "PERMITTED" : "BLOCKED"}
              </span>
            </li>
          ))}
          {recentConsoleEvents.map((event) => (
            <li
              key={event.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-secondary/40 px-3 py-1.5"
            >
              <span className="truncate text-foreground">{event.summary}</span>
              <span className="shrink-0 text-muted-foreground">{event.timestamp}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SafetyPanel({
  snapshot,
  actions,
}: {
  readonly snapshot: ConsoleSnapshot;
  readonly actions: ConsoleActions;
}) {
  const canEngageKill = Policy.canEngageKillSwitch(snapshot.policy);
  const canClearKill = Policy.canClearKillSwitch(snapshot.policy, true);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="flex flex-col gap-3.5 lg:col-span-6">
        <Card className="gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Safety Posture</CardTitle>
            <output
              aria-label="Active safety posture"
              className="rounded-md border border-border bg-secondary px-2 py-0.5 font-mono text-xs text-secondary-foreground"
            >
              {snapshot.policy.posture}
            </output>
          </div>

          <div role="group" aria-label="Safety posture" className="grid grid-cols-1 gap-2">
            {POSTURE_OPTIONS.map((option) => {
              const active = snapshot.policy.posture === option.posture;
              const allowed = Policy.enabled(snapshot.policy, {
                type: "setPosture",
                nextPosture: option.posture,
              });
              return (
                <button
                  key={option.posture}
                  type="button"
                  aria-pressed={active}
                  data-bbx="press"
                  disabled={!allowed && !active}
                  onClick={() => {
                    if (allowed) actions.setPosture(option.posture);
                  }}
                  className={cn(
                    "flex cursor-pointer items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                    focusRing,
                    active
                      ? "border-foreground/60 bg-secondary text-foreground"
                      : "border-border bg-background text-foreground hover:border-foreground/30 hover:bg-secondary/60",
                  )}
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-2 font-mono text-xs font-semibold">
                      <span aria-hidden="true" className={cn("size-2 rounded-full", option.tone)} />
                      {option.label}
                    </span>
                    <span className="text-xs text-muted-foreground">{option.summary}</span>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">{active ? "Active" : "Select"}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="gap-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <CardTitle>Hardware Airgap Switches</CardTitle>
            <span className="font-mono text-xs text-muted-foreground">
              {snapshot.policy.configuredSecretIds.length} sealed key(s)
            </span>
          </div>

          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5",
              snapshot.policy.killSwitch
                ? "border-destructive bg-destructive/10"
                : "border-border bg-background",
            )}
          >
            <div className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 rounded-full",
                    snapshot.policy.killSwitch ? "bg-destructive" : "bg-ok",
                  )}
                />
                {snapshot.policy.killSwitch ? "Kill Switch Engaged" : "Kill Switch Clear"}
              </span>
              <span className="text-xs text-muted-foreground">
                {snapshot.policy.killSwitch
                  ? "All live dialing is hard-blocked until you clear it with Touch ID or your password."
                  : "Blocks new calls, stops the voice and hangs up every running call."}
              </span>
            </div>
            {snapshot.policy.killSwitch ? (
              <Button variant="outline" size="sm" disabled={!canClearKill} onClick={actions.clearKillSwitch}>
                Clear Kill Switch
              </Button>
            ) : (
              <Button variant="destructive" size="sm" disabled={!canEngageKill} onClick={actions.engageKillSwitch}>
                Engage Kill Switch
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
            <Label htmlFor="bluebox-require-disclosure" className="cursor-pointer">
              <Checkbox
                id="bluebox-require-disclosure"
                checked={snapshot.policy.requireDisclosure}
                onCheckedChange={(checked) => {
                  const next = checked === true;
                  if (Policy.canSetRequireDisclosure(snapshot.policy, next)) {
                    actions.setRequireDisclosure(next);
                  }
                }}
              />
              <span>Require AI voice disclosure at call start</span>
            </Label>
            <span className="font-mono text-xs text-muted-foreground">
              {snapshot.policy.requireDisclosure ? "ON" : "OFF"}
            </span>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-3.5 lg:col-span-6">
        <AllowlistCard snapshot={snapshot} actions={actions} />
        <PolicyAuditCard snapshot={snapshot} />
      </div>
    </div>
  );
}
