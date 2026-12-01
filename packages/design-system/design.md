# Bluebox Design System

Tactile Dieter Rams / Braun / Blue Box precision: crisp monochrome instrument surfaces with one iconic signal-blue accent, semantic status LEDs (`ok`, `warn`, `destructive`, `info`), and tabular monospace telemetry.

- **Surfaces.** `background` is the chassis, `card` a raised instrument panel, `popover` floating chrome. `muted` and `secondary` are quiet recessed fills; `accent` marks hover and active selection.
- **Text.** `foreground` by default, `muted-foreground` for secondary labels and telemetry captions. Every `x-foreground` on `x` and every semantic text color on `background` and `card` meets WCAG AA (>= 4.5:1) in both light and dark themes.
- **Edges.** `border` defines instrument seams. `input` edges and focus `ring` stand at least 3:1 off `background` and `card` in both themes (WCAG 1.4.11).
- **Meaning.** `primary` is crisp monochrome ink (`foreground` on `background`, `background` on `primary`). `info` carries the surgical Woz 1971 electric-cobalt accent; `destructive` (vermilion), `ok` (emerald), and `warn` (amber) indicate states, never decoration.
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
| `background` | oklch(1 0 0) | oklch(0.06 0 0) |
| `foreground` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `card` | oklch(1 0 0) | oklch(0.115 0 0) |
| `card-foreground` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `popover` | oklch(1 0 0) | oklch(0.115 0 0) |
| `popover-foreground` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `primary` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `primary-foreground` | oklch(1 0 0) | oklch(0.06 0 0) |
| `secondary` | oklch(0.968 0 0) | oklch(0.17 0 0) |
| `secondary-foreground` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `muted` | oklch(0.968 0 0) | oklch(0.155 0 0) |
| `muted-foreground` | oklch(0.49 0 0) | oklch(0.64 0 0) |
| `accent` | oklch(0.955 0 0) | oklch(0.19 0 0) |
| `accent-foreground` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `destructive` | oklch(0.55 0.21 27) | oklch(0.64 0.19 24) |
| `destructive-foreground` | oklch(1 0 0) | oklch(0.06 0 0) |
| `border` | oklch(0.91 0 0) | oklch(0.21 0 0) |
| `input` | oklch(0.62 0 0) | oklch(0.48 0 0) |
| `ring` | oklch(0.145 0 0) | oklch(0.98 0 0) |
| `ok` | oklch(0.52 0.14 150) | oklch(0.74 0.17 148) |
| `warn` | oklch(0.55 0.14 65) | oklch(0.79 0.14 75) |
| `info` | oklch(0.49 0.21 258) | oklch(0.7 0.17 254) |

| Token | Value |
| --- | --- |
| `radius` | 0.5rem |
| `font.sans` | ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif |
| `font.mono` | ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace |
| `shadow.sm` | 0 1px 2px oklch(0 0 0 / 0.08) |
| `shadow.md` | 0 4px 12px oklch(0 0 0 / 0.14) |
| `shadow.lg` | 0 12px 32px oklch(0 0 0 / 0.22) |
| `breakpoint.sm` | 40rem |
| `breakpoint.md` | 48rem |
| `breakpoint.lg` | 64rem |
| `breakpoint.xl` | 80rem |
| `duration.fast` | 100ms |
| `duration.base` | 150ms |
| `duration.slow` | 300ms |
| `ease.standard` | cubic-bezier(0.4, 0, 0.2, 1) |
<!-- tokens:end -->
