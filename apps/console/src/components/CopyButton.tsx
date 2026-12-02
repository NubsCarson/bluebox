import { cn, focusRing } from "@repo/ui";
import { useRef, useState } from "react";

export function CopyButton({
  text,
  variant,
  ariaLabel,
}: {
  readonly text: string;
  readonly variant: "primary" | "subtle";
  readonly ariaLabel?: string;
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
        data-mac={variant === "primary" ? "default-btn" : undefined}
        data-copied={copyState === "copied" ? "" : undefined}
        data-failed={copyState === "failed" ? "" : undefined}
        onClick={() => void handleCopy()}
        className={cn(
          "inline-flex cursor-pointer items-center justify-center rounded-sm border border-border font-mono font-bold",
          focusRing,
          variant === "primary" ? "min-h-8 min-w-22 px-4 py-1 text-xs" : "min-h-7 min-w-18 px-2.5 py-1 text-xs",
          copyState === "copied"
            ? "bg-ok text-primary-foreground"
            : copyState === "failed"
              ? "bg-destructive text-destructive-foreground"
              : variant === "primary"
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "bg-card text-foreground hover:bg-foreground hover:text-background",
        )}
      >
        {copyState === "idle" ? (
          "Copy"
        ) : (
          <span key={copyCycle} data-bbx="copy-timer" onAnimationEnd={resetFeedback}>
            {copyState === "copied" ? "Copied ✓" : "Copy failed"}
          </span>
        )}
      </button>
      <span role="status" className="sr-only">
        {statusMessage}
      </span>
    </span>
  );
}
