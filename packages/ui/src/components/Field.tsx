import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { Label } from "./Label.tsx";

export interface FieldControl {
  readonly id: string;
  readonly "aria-describedby": string | undefined;
}

export interface FieldProps {
  label: string;
  /** Says what the field takes, or why it refuses what it holds. Empty shows nothing. */
  hint?: string;
  className?: string;
  /** Renders the control: spread what it is given on the `Input`, `Select` or `Textarea`. */
  children: (control: FieldControl) => ReactNode;
}

/** A control under its visible name, with a hint that a screen reader reads along with it. */
export function Field({ label, hint = "", className, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, "aria-describedby": hint === "" ? undefined : hintId })}
      {hint === "" ? null : (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
