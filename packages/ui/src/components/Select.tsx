import type { ComponentProps } from "react";
import { cn, focusRing } from "../lib/cn.ts";

export type SelectProps = ComponentProps<"select"> & {
  /** Marks the choice as refused, visibly and through `aria-invalid`. */
  invalid?: boolean;
};

/** One choice from a short list of `option` children. Name it with a `Label` or `aria-label`. */
export function Select({ invalid = false, className, ...props }: SelectProps) {
  return (
    <select
      aria-invalid={invalid || undefined}
      className={cn(
        focusRing,
        "h-9 w-full rounded-md border border-input bg-background px-3 text-base text-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive sm:text-sm",
        className,
      )}
      {...props}
    />
  );
}
