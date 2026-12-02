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
        data-sys="btn"
        data-copied={copyState === "copied" ? "" : undefined}
        data-failed={copyState === "failed" ? "" : undefined}
        onClick={() => void handleCopy()}
        className={cn(
          variant === "primary" ? "btn btn-default" : "btn",
          "inline-flex items-center justify-center",
          focusRing,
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
