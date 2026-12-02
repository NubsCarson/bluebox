# Bluebox Design System

Original 1984 Apple Macintosh System 1–6 clarity meets Steve Wozniak's 1971 Blue Box: crisp 1-bit window chrome, high-contrast black-on-platinum paper in light mode (and CloseView CRT inverse in dark mode), hard pixel drop shadows, one iconic 1971 Woz cobalt accent (`info`), semantic status LEDs (`ok`, `warn`, `destructive`), and tabular `Monaco` / `Geneva` typography.

- **Surfaces.** `background` is the Macintosh desktop (overlaid with a 50% 1-bit stipple pattern), `card` a crisp window sheet, `popover` classic pull-down menu chrome. `muted` and `secondary` are recessed platinum controls; `accent` marks hover and active selection.
- **Text.** `foreground` by default, `muted-foreground` for secondary labels and Finder info strips. Every `x-foreground` on `x` and every semantic text color on `background` and `card` meets WCAG AA (>= 4.5:1) in both Classic 1984 Light and CRT Inverse Dark themes.
- **Edges.** `border` defines crisp 1px Macintosh window and button frames. `input` edges and focus `ring` stand at least 3:1 off `background` and `card` in both themes (WCAG 1.4.11).
- **Meaning.** `primary` is crisp 1-bit ink (`foreground` on `background`, `background` on `primary`). `info` carries Wozniak's 1971 Blue Box royal cobalt; `destructive` (vermilion), `ok` (instrument green), and `warn` (amber phosphor) indicate states, never decoration.
- **Shape.** Crisp `radius` (`0.25rem`); three hard offset Macintosh drop shadows.
- **Motion.** `fast` for tactile key/button press, `base` for state transitions, `slow` for window/dialog transitions.
- **Dark.** Follows the system preference (`light dark`) with manual Classic 1984 Light / CRT Inverse Dark override reflected in `<meta name="color-scheme">` and `.light`/`.dark` root classes.

Name a value by its token (`bg-primary`, `var(--primary)`), never by its literal color. Where a literal color is unavoidable, explain why on the line above:
`// eslint-disable-next-line design-system/no-literal-colors -- <reason>`.

## Changing it

`tokens.json` is the source; the CSS in `generated/` and the table below are built from it.

- `pnpm --filter @repo/design-system build` regenerates `generated/tokens.css`, `generated/theme.css`, and the table below.
- `pnpm --filter @repo/design-system check` fails on invalid tokens, WCAG AA contrast violations, or a stale table.

<!-- tokens:start -->
| Color | Light | Dark |
| --- | --- | --- |
| `background` | oklch(0.945 0.005 85) | oklch(0.10 0.006 250) |
| `foreground` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `card` | oklch(1 0 0) | oklch(0.145 0.006 250) |
| `card-foreground` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `popover` | oklch(1 0 0) | oklch(0.145 0.006 250) |
| `popover-foreground` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `primary` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `primary-foreground` | oklch(1 0 0) | oklch(0.10 0.006 250) |
| `secondary` | oklch(0.915 0.005 85) | oklch(0.20 0.006 250) |
| `secondary-foreground` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `muted` | oklch(0.935 0.004 85) | oklch(0.18 0.006 250) |
| `muted-foreground` | oklch(0.39 0 0) | oklch(0.71 0.005 85) |
| `accent` | oklch(0.885 0.006 85) | oklch(0.24 0.006 250) |
| `accent-foreground` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `destructive` | oklch(0.51 0.22 26) | oklch(0.66 0.19 24) |
| `destructive-foreground` | oklch(1 0 0) | oklch(0.10 0.006 250) |
| `border` | oklch(0.18 0 0) | oklch(0.76 0.005 85) |
| `input` | oklch(0.24 0 0) | oklch(0.64 0.005 85) |
| `ring` | oklch(0.11 0 0) | oklch(0.97 0.005 85) |
| `ok` | oklch(0.45 0.15 148) | oklch(0.75 0.17 148) |
| `warn` | oklch(0.50 0.15 62) | oklch(0.80 0.14 75) |
| `info` | oklch(0.45 0.21 258) | oklch(0.73 0.17 254) |

| Token | Value |
| --- | --- |
| `radius` | 0.25rem |
| `font.sans` | "Geneva", "Charcoal", "Chicago", -apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, sans-serif |
| `font.mono` | "Monaco", "SF Mono", SFMono-Regular, Menlo, Consolas, ui-monospace, monospace |
| `shadow.sm` | 2px 2px 0 oklch(0 0 0 / 0.85) |
| `shadow.md` | 3px 3px 0 oklch(0 0 0 / 0.90) |
| `shadow.lg` | 5px 5px 0 oklch(0 0 0 / 0.94) |
| `breakpoint.sm` | 40rem |
| `breakpoint.md` | 48rem |
| `breakpoint.lg` | 64rem |
| `breakpoint.xl` | 80rem |
| `duration.fast` | 90ms |
| `duration.base` | 140ms |
| `duration.slow` | 240ms |
| `ease.standard` | cubic-bezier(0.2, 0, 0, 1) |
<!-- tokens:end -->
