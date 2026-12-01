# Bluebox Design System

Tactile Dieter Rams / Braun / Blue Box precision: crisp monochrome instrument surfaces with one iconic signal-blue accent, semantic status LEDs (`ok`, `warn`, `destructive`, `info`), and tabular monospace telemetry.

- **Surfaces.** `background` is the chassis, `card` a raised instrument panel, `popover` floating chrome. `muted` and `secondary` are quiet recessed fills; `accent` marks hover and active selection.
- **Text.** `foreground` by default, `muted-foreground` for secondary labels and telemetry captions. Every `x-foreground` on `x` and every semantic text color on `background` and `card` meets WCAG AA (>= 4.5:1) in both light and dark themes.
- **Edges.** `border` defines instrument seams. `input` edges and focus `ring` stand at least 3:1 off `background` and `card` in both themes (WCAG 1.4.11).
- **Meaning.** `primary` is the Blue Box signal-blue accent: primary actions, links, and focus `ring`. `destructive` (vermilion), `ok` (emerald), `warn` (amber), and `info` (signal telemetry blue) indicate states, never decoration.
- **Shape.** One `radius`; `rounded-sm`, `-md`, `-lg`, and `-xl` derive from it. Three elevation shadows.
- **Motion.** `fast` for tactile press/hover, `base` for state transitions, `slow` for panel enter/exit.
- **Dark.** Follows the system; a `.dark` or `.light` class on an ancestor overrides it.

Name a value by its token (`bg-primary`, `var(--primary)`), never by its literal color. Where a literal color is unavoidable, explain why on the line above:
`// eslint-disable-next-line design-system/no-literal-colors -- <reason>`.

## Changing it

`tokens.json` is the source; the CSS in `generated/` and the table below are built from it.

- `pnpm --filter @repo/design-system build` regenerates `generated/tokens.css`, `generated/theme.css`, and the table below.
- `pnpm --filter @repo/design-system check` fails on invalid tokens, WCAG AA contrast violations, or a stale table.

<!-- tokens:start -->
| Color | Light | Dark |
| --- | --- | --- |
| `background` | oklch(0.985 0.003 255) | oklch(0.115 0.006 260) |
| `foreground` | oklch(0.15 0.006 255) | oklch(0.96 0.004 255) |
| `card` | oklch(1 0 0) | oklch(0.155 0.007 260) |
| `card-foreground` | oklch(0.15 0.006 255) | oklch(0.96 0.004 255) |
| `popover` | oklch(1 0 0) | oklch(0.17 0.008 260) |
| `popover-foreground` | oklch(0.15 0.006 255) | oklch(0.96 0.004 255) |
| `primary` | oklch(0.49 0.23 262) | oklch(0.71 0.165 256) |
| `primary-foreground` | oklch(0.99 0 0) | oklch(0.115 0.008 260) |
| `secondary` | oklch(0.95 0.004 255) | oklch(0.215 0.008 260) |
| `secondary-foreground` | oklch(0.18 0.006 255) | oklch(0.96 0.004 255) |
| `muted` | oklch(0.95 0.004 255) | oklch(0.2 0.008 260) |
| `muted-foreground` | oklch(0.46 0.01 255) | oklch(0.71 0.01 255) |
| `accent` | oklch(0.935 0.014 262) | oklch(0.235 0.02 260) |
| `accent-foreground` | oklch(0.18 0.006 255) | oklch(0.96 0.004 255) |
| `destructive` | oklch(0.51 0.21 26) | oklch(0.68 0.195 25) |
| `destructive-foreground` | oklch(0.99 0 0) | oklch(0.115 0.008 260) |
| `border` | oklch(0.87 0.006 255) | oklch(0.265 0.009 260) |
| `input` | oklch(0.62 0.01 255) | oklch(0.54 0.014 260) |
| `ring` | oklch(0.49 0.23 262) | oklch(0.71 0.165 256) |
| `ok` | oklch(0.48 0.145 154) | oklch(0.75 0.165 152) |
| `warn` | oklch(0.51 0.145 64) | oklch(0.8 0.145 76) |
| `info` | oklch(0.48 0.16 252) | oklch(0.74 0.14 248) |

| Token | Value |
| --- | --- |
| `radius` | 0.5rem |
| `font.sans` | "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, sans-serif |
| `font.mono` | "JetBrains Mono", "SF Mono", SFMono-Regular, ui-monospace, Menlo, Consolas, monospace |
| `shadow.sm` | 0 1px 2px oklch(0 0 0 / 0.08) |
| `shadow.md` | 0 4px 12px oklch(0 0 0 / 0.14) |
| `shadow.lg` | 0 12px 32px oklch(0 0 0 / 0.22) |
| `breakpoint.sm` | 40rem |
| `breakpoint.md` | 48rem |
| `breakpoint.lg` | 64rem |
| `breakpoint.xl` | 80rem |
| `duration.fast` | 100ms |
| `duration.base` | 150ms |
| `duration.slow` | 280ms |
| `ease.standard` | cubic-bezier(0.4, 0, 0.2, 1) |
<!-- tokens:end -->
