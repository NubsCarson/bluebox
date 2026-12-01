import { cn, focusRing } from "@repo/ui";
import { useRef, useState } from "react";

export function CopyButton({
  text,
  label = "Copy",
  ariaLabel,
  variant = "subtle",
}: {
  readonly text: string;
  readonly label?: string;
  readonly ariaLabel?: string;
  readonly variant?: "primary" | "subtle";
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [copyCycle, setCopyCycle] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const lastAnnouncementRef = useRef("");

  const reportOutcome = (ok: boolean) => {
    const base = ok ? "Copied" : "Copy failed";
    const announcement = base === lastAnnouncementRef.current ? `${base}\u00A0` : base;
    lastAnnouncementRef.current = announcement;
    setCopyCycle((n) => n + 1);
    setCopyState(ok ? "copied" : "failed");
    setStatusMessage(announcement);
  };

  const handleCopy = async () => {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        reportOutcome(false);
        return;
      }
      await navigator.clipboard.writeText(text);
      reportOutcome(true);
    } catch {
      reportOutcome(false);
    }
  };

  const resetFeedback = () => {
    setCopyState("idle");
    setStatusMessage("");
  };

  return (
    <span className="inline-flex shrink-0 items-center">
      <button
        type="button"
        aria-label={ariaLabel}
        data-bbx="press"
        data-copied={copyState === "copied" ? "" : undefined}
        data-failed={copyState === "failed" ? "" : undefined}
        onClick={() => void handleCopy()}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center rounded-md font-mono text-xs font-medium",
          focusRing,
          variant === "primary" ? "h-8 min-w-24 px-3.5" : "h-7 min-w-20 border px-2.5",
          copyState === "copied"
            ? variant === "primary"
              ? "bg-ok text-primary-foreground"
              : "border-ok bg-ok/15 text-ok"
            : copyState === "failed"
              ? variant === "primary"
                ? "bg-destructive text-destructive-foreground"
                : "border-destructive bg-destructive/15 text-destructive"
              : variant === "primary"
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "border-border bg-secondary text-secondary-foreground hover:bg-accent",
        )}
      >
        {copyState === "idle" ? (
          label
        ) : (
          <span key={copyCycle} data-bbx="copy-timer" onAnimationEnd={resetFeedback}>
            {copyState === "copied" ? "Copied" : "Failed"}
          </span>
        )}
      </button>
      <span role="status" className="sr-only">
        {statusMessage}
      </span>
    </span>
  );
}
