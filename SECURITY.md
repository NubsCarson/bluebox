# Security Policy

Bluebox handles phone calls, voices, and local Mac/agent permissions. We take security and user privacy seriously.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report privately via either:

- **Email:** [hello@blueboxphone.com](mailto:hello@blueboxphone.com)
- **GitHub Private Vulnerability Reporting:** [Report a vulnerability](https://github.com/NubsCarson/bluebox/security/advisories/new)

Include:

- Affected component (`apps/cloud`, `apps/console`, `packages/cli`, `packages/mcp`, `packages/phone`, `packages/voice`, `packages/core`, `apps/mac`, `apps/ios`, or `scripts/`)
- Clear reproduction steps or a minimal proof of concept
- Expected vs. observed behavior and potential impact

### Response Targets

- **Initial acknowledgment:** within 48 hours
- **Triage & remediation plan:** within 7 days

## Scope & Safety Rules for Researchers

- **Never** place unsolicited calls to third-party phone numbers or emergency services (`911`, `112`, `999`, etc.) while testing. Use rehearsal mode (`bluebox call rehearse`), local pretend lines (`pnpm --filter @bluebox/cloud run try`), or phone lines you personally own.
- **Never** test social engineering, DDoS, or spam against `blueboxphone.com` or `app.blueboxphone.com`.

## Core Security & Privacy Guarantees

Bluebox's core safety, consent, billing, and pairing invariants are specified in [`spec/`](spec/) and formally proved in Dafny (`pnpm check`):

- **No call recordings stored:** Bluebox never stores call audio recordings on disk or in the cloud.
- **No self-approval:** Local agent pairing and OAuth 2.1 PKCE consent require explicit human confirmation and store only `0o600` SHA-256 token hashes.
- **Fail-closed billing & secret scrubbing:** Paid cloud work refuses before execution when funds are insufficient, and sealed provider keys/secrets are scrubbed from transcripts, snapshots, and tool outputs.
- **Strict dial guards:** Emergency numbers, premium-rate numbers, and numbers on the do-not-call list are always refused, and active calls respect hard duration limits and immediate hang-up controls.
