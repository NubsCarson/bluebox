// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / Nobody new gets in without a robot check, and without a key for the check sign-ups stay closed"
import { useState } from "react";

interface Turnstile {
  readonly render: (
    box: HTMLElement,
    options: {
      readonly sitekey: string;
      readonly action: string;
      readonly theme: "auto";
      readonly size: "flexible";
      readonly callback: (answer: string) => void;
      readonly "expired-callback": () => void;
    },
  ) => string | null | undefined;
  readonly remove: (widget: string) => void;
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function turnstile(): Turnstile | undefined {
  return (window as { readonly turnstile?: Turnstile }).turnstile;
}

let loading: Promise<void> | undefined;

function load(): Promise<void> {
  if (turnstile() !== undefined) return Promise.resolve();
  loading ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = SCRIPT;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      script.remove();
      loading = undefined;
      resolve();
    });
    document.head.append(script);
  });
  return loading;
}

function showIn(siteKey: string, onAnswer: (answer: string) => void): (box: HTMLDivElement) => () => void {
  return (box) => {
    let gone = false;
    let widget: string | null | undefined;
    onAnswer("");
    void load().then(() => {
      if (gone) return;
      widget = turnstile()?.render(box, {
        sitekey: siteKey,
        action: "code",
        theme: "auto",
        size: "flexible",
        callback: onAnswer,
        "expired-callback": () => onAnswer(""),
      });
    });
    return () => {
      gone = true;
      if (typeof widget === "string") turnstile()?.remove(widget);
    };
  };
}

export function RobotCheck({ siteKey, onAnswer }: { readonly siteKey: string; readonly onAnswer: (answer: string) => void }) {
  const [show] = useState(() => showIn(siteKey, onAnswer));
  return (
    <div
      ref={show}
      role="group"
      aria-label="Check that you are a person"
      data-story='spec/cloud/access.md, "Story: Open an account and keep my keys to myself"'
      data-quint="maySendCode"
      className="min-h-16 w-full max-w-sm"
    />
  );
}
