# Bluebox Desktop (`apps/desktop` — Windows & Linux, Rust + Tauri v2)

Lightweight, zero-Node native desktop app for **Bluebox Cloud Phone** targeting **Windows (`.msi` + NSIS `.exe`)** and **Linux (`.AppImage` + `.deb`)**.

- **Zero `package.json` / zero `node_modules`:** Pure Rust (`apps/desktop/src-tauri/`) paired with a minimal static HTML/CSS/JS shell (`apps/desktop/ui/`), keeping `pnpm-workspace.yaml` and repo CI untouched.
- **Native dark liquid-glass window:** `1120×760` (`min 420×640`), obsidian `#0f0c0a` canvas, connects cleanly to `https://app.blueboxphone.com/phone` with configurable server origin, live `/v1/health` probe, and graceful offline/auto-retry diagnostics.
- **System Tray & OS Integrations:**
  - Tray menu: `Open Bluebox`, `New Call`, `Check Connection`, `Settings & CLI`, `Quit`
  - Single-instance lock (`tauri-plugin-single-instance`) forwarding `blueboxphone://` deep links to the running window
  - Deep-link routing for `blueboxphone://phone`, `blueboxphone://new-call`, `blueboxphone://call?to=...&objective=...`, `blueboxphone://call/<id>`, `blueboxphone://settings`, `blueboxphone://cli`, and `blueboxphone://account`
  - Native OS notifications for call events (`tauri-plugin-notification`)
  - Automatic detection of local `bluebox` CLI on Windows & Linux (`PATH` + standard user install paths) with `--cloud` calling support and safe read-only key status checks

## Local Development & Testing

```bash
# Run Rust unit tests
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml

# Compile binary
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml
```

### Packaging Installers (Windows & Linux)

Install `tauri-cli` v2 (`cargo install tauri-cli --version "^2" --locked`), then from `apps/desktop/src-tauri/`:

- **Windows:** `cargo tauri build --bundles msi,nsis`
- **Linux (Ubuntu/Debian):** `cargo tauri build --bundles appimage,deb`

## Automated Release Pipeline

`.github/workflows/desktop-release.yml` runs ONLY on `desktop-v*` tags or manual `workflow_dispatch` (never on pull requests), building Windows (`.msi`, `-setup.exe`) and Linux (`.AppImage`, `.deb`) installers plus `SHA256SUMS`.
