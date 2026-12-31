# Bluebox Design System

Modern, quiet consumer software: white paper, near-black ink, soft grey surfaces, hairline borders, generous round corners, and one cobalt accent that marks the thing to press. The system font of the visitor's device carries all the words.

- **Surfaces.** `background` is the page, `card` a raised sheet, `popover` a floating one. `muted` and `secondary` are soft grey fills; `accent` marks hover and active selection.
- **Text.** `foreground` by default, `muted-foreground` for secondary words. Every `x-foreground` on `x` and every semantic text color on `background` and `card` meets WCAG AA (>= 4.5:1) in both themes.
- **Edges.** `border` is a hairline between surfaces. `input` edges and the focus `ring` stand at least 3:1 off `background` and `card` in both themes (WCAG 1.4.11).
- **Meaning.** `primary` is the cobalt of the one main action on a page. `info` is the same cobalt for text; `destructive`, `ok` and `warn` indicate states, never decoration.
- **Shape.** Round `radius` (`0.75rem`); three soft shadows.
- **Motion.** `fast` for a press, `base` for state transitions, `slow` for dialogs.
- **Dark.** Token values define a light and a dark theme (`.dark` / `prefers-color-scheme: dark`, previewed in `@repo/ui` Storybook), and `apps/console` follows what the visitor's computer is set to.

Name a value by its token (`bg-primary`, `var(--primary)`), never by its literal color. Where a literal color is unavoidable, explain why on the line above:
`// eslint-disable-next-line design-system/no-literal-colors -- <reason>`.

## Changing it

`tokens.json` is the source; the CSS in `generated/` and the table below are built from it.

- `pnpm --filter @repo/design-system build` regenerates `generated/tokens.css`, `generated/theme.css`, and the table below.
- `pnpm --filter @repo/design-system check` fails on invalid tokens, WCAG AA contrast violations, or a stale table.

<!-- tokens:start -->
| Color | Light | Dark |
| --- | --- | --- |
| `background` | oklch(1 0 0) | oklch(0.08 0 0) |
| `foreground` | oklch(0.15 0 0) | oklch(0.97 0 0) |
| `card` | oklch(1 0 0) | oklch(0.12 0 0) |
| `card-foreground` | oklch(0.15 0 0) | oklch(0.97 0 0) |
| `popover` | oklch(1 0 0) | oklch(0.12 0 0) |
| `popover-foreground` | oklch(0.15 0 0) | oklch(0.97 0 0) |
| `primary` | oklch(0.44 0.21 258) | oklch(0.73 0.17 254) |
| `primary-foreground` | oklch(1 0 0) | oklch(0.08 0 0) |
| `secondary` | oklch(0.96 0 0) | oklch(0.18 0 0) |
| `secondary-foreground` | oklch(0.15 0 0) | oklch(0.97 0 0) |
| `muted` | oklch(0.96 0 0) | oklch(0.18 0 0) |
| `muted-foreground` | oklch(0.42 0 0) | oklch(0.72 0 0) |
| `accent` | oklch(0.94 0 0) | oklch(0.22 0 0) |
| `accent-foreground` | oklch(0.15 0 0) | oklch(0.97 0 0) |
| `destructive` | oklch(0.50 0.22 26) | oklch(0.66 0.19 24) |
| `destructive-foreground` | oklch(1 0 0) | oklch(0.08 0 0) |
| `border` | oklch(0.90 0 0) | oklch(0.26 0 0) |
| `input` | oklch(0.56 0 0) | oklch(0.60 0 0) |
| `ring` | oklch(0.44 0.21 258) | oklch(0.73 0.17 254) |
| `ok` | oklch(0.45 0.15 148) | oklch(0.75 0.17 148) |
| `warn` | oklch(0.50 0.15 62) | oklch(0.80 0.14 75) |
| `info` | oklch(0.44 0.21 258) | oklch(0.73 0.17 254) |

| Token | Value |
| --- | --- |
| `radius` | 0.75rem |
| `font.sans` | ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif |
| `font.mono` | ui-monospace, "SF Mono", Menlo, Consolas, monospace |
| `shadow.sm` | 0 1px 2px oklch(0 0 0 / 0.06) |
| `shadow.md` | 0 4px 12px oklch(0 0 0 / 0.08) |
| `shadow.lg` | 0 12px 32px oklch(0 0 0 / 0.12) |
| `breakpoint.sm` | 40rem |
| `breakpoint.md` | 48rem |
| `breakpoint.lg` | 64rem |
| `breakpoint.xl` | 80rem |
| `duration.fast` | 100ms |
| `duration.base` | 160ms |
| `duration.slow` | 240ms |
| `ease.standard` | cubic-bezier(0.2, 0, 0, 1) |
<!-- tokens:end -->
