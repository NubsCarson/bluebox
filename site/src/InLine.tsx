import "./line.css";
import { useId, useState, useTransition, type Ref } from "react";
import { getInLine, useMyPlace } from "./line.ts";
import { href } from "./place.ts";
import { IS_OPEN } from "./today.ts";

const SKILL_PROMPT = "Read https://blueboxphone.com/SKILL.md and follow it";
const INSTALL_CMD = "curl -fsSL https://blueboxphone.com/install.sh | sh";
const ENCODED_PROMPT = encodeURIComponent(SKILL_PROMPT);
const APP_SIGN_IN = "https://app.blueboxphone.com/sign-in";

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    void 0;
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function InLine({ ref, done }: { readonly ref: Ref<HTMLFormElement>; readonly done: () => void }) {
  const [problem, setProblem] = useState("");
  const [busy, start] = useTransition();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showWaitlist, setShowWaitlist] = useState(!IS_OPEN);
  const mine = useMyPlace();
  const id = useId();

  const flashCopy = (key: string, text: string) => {
    void copyText(text).then(() => {
      setCopiedKey(key);
    });
  };

  if (showWaitlist) {
    if (mine !== "") {
      return (
        <div className="bb-form" role="status">
          <p>
            When Cloud Phone is ready, we write one mail to <b>{mine}</b>. Changed your mind?{" "}
            <a href={href("/line#leave")}>Take my address away</a>
          </p>
          <button type="button" className="bb-cloud-link" onClick={() => setShowWaitlist(false)}>
            ← Back to agent &amp; Mac
          </button>
        </div>
      );
    }
    return (
      <form
        ref={ref}
        className="bb-form"
        aria-label="Get notified for Cloud Phone"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const field = form.elements.namedItem("email") as HTMLInputElement;
          if (busy) return;
          start(async () => {
            const wrong = await getInLine(field.value);
            setProblem(wrong);
            if (wrong === "") done();
            else field.focus({ preventScroll: true });
          });
        }}
      >
        <label htmlFor={id}>Cloud Phone waitlist — email, then #</label>
        <div className="bb-field">
          <input
            id={id}
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            inputMode="email"
            enterKeyHint="send"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you, at, somewhere"
            aria-invalid={problem !== "" || undefined}
            aria-describedby={`${id}-said`}
            onInput={() => setProblem("")}
            onKeyDown={(event) => {
              if (event.key !== "#") return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
          />
          <button type="submit" aria-disabled={busy || undefined}>
            {busy ? "One moment" : "Notify me"}
          </button>
        </div>
        <p id={`${id}-said`} role={problem === "" ? undefined : "alert"} className="bb-kept">
          {problem === "" ? (
            <>
              One mail when Cloud Phone opens. <a href={href("/privacy")}>Privacy</a> ·{" "}
              <button type="button" className="bb-cloud-link" onClick={() => setShowWaitlist(false)}>
                Back
              </button>
            </>
          ) : (
            problem
          )}
        </p>
      </form>
    );
  }

  return (
    <div className="bb-form bb-doors" aria-label="Get Bluebox">
      <div className="bb-field bb-copy-bar">
        <span className="bb-cmd" title={SKILL_PROMPT} onClick={() => flashCopy("main", SKILL_PROMPT)}>
          {SKILL_PROMPT}
        </span>
        <button type="button" onClick={() => flashCopy("main", SKILL_PROMPT)}>
          {copiedKey === "main" ? "Copied ✓" : "Copy"}
        </button>
      </div>

      <div className="bb-agents" role="group" aria-label="Open or copy for your agent">
        <a
          className="bb-chip"
          href={`https://claude.ai/new?q=${ENCODED_PROMPT}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => flashCopy("claude", SKILL_PROMPT)}
        >
          {copiedKey === "claude" ? "Claude Code ✓" : "Claude Code"}
        </a>
        <a
          className="bb-chip"
          href={`https://chatgpt.com/?q=${ENCODED_PROMPT}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => flashCopy("codex", SKILL_PROMPT)}
        >
          {copiedKey === "codex" ? "Codex / ChatGPT ✓" : "Codex / ChatGPT"}
        </a>
        <button type="button" className="bb-chip" onClick={() => flashCopy("gemini", SKILL_PROMPT)}>
          {copiedKey === "gemini" ? "Gemini / Antigravity ✓" : "Gemini / Antigravity"}
        </button>
      </div>

      <p className="bb-door-note">Sign-in happens inside your agent. First call free.</p>

      <div className="bb-mac-row">
        <a className="bb-mac-btn" href={APP_SIGN_IN} target="_blank" rel="noopener noreferrer">
          Sign in at app.blueboxphone.com →
        </a>
        <button type="button" className="bb-chip" title={INSTALL_CMD} onClick={() => flashCopy("install", INSTALL_CMD)}>
          {copiedKey === "install" ? "Install cmd copied ✓" : "Copy Mac install"}
        </button>
      </div>

      <button type="button" className="bb-cloud-link" onClick={() => setShowWaitlist(true)}>
        {mine !== "" ? `On the Cloud Phone list (${mine})` : "No Mac? Join the Cloud Phone waitlist →"}
      </button>
    </div>
  );
}
