// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { Input } from "@repo/ui";
import { useState, type CSSProperties } from "react";

const SOMEBODY = "you@home";
const USUAL_WIDTH = 9.4;
const WIDE = /[mw@%&]/giu;
const NARROW = /[il.,:;'!|]/giu;

function widthInLetters(text: string): number {
  const wide = text.match(WIDE)?.length ?? 0;
  const narrow = text.match(NARROW)?.length ?? 0;
  return (text.length - wide - narrow) * 0.57 + wide * 0.86 + narrow * 0.33 + 0.15;
}

export function GiantEmail({ id, label }: { readonly id: string; readonly label: string }) {
  const [typed, setTyped] = useState("");
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        id={id}
        name="email"
        type="email"
        data-ph="giant"
        required
        autoFocus
        maxLength={254}
        autoComplete="email"
        inputMode="email"
        spellCheck={false}
        placeholder={SOMEBODY}
        value={typed}
        onChange={(event) => setTyped(event.currentTarget.value)}
        style={{ "--n": Math.max(widthInLetters(typed), USUAL_WIDTH) } as CSSProperties}
      />
    </>
  );
}
