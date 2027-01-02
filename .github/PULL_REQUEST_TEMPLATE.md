## Summary

<!-- What changed and why? -->

## Verification Checklist

- [ ] `pnpm build` passes
- [ ] `pnpm lint` passes (`0` warnings)
- [ ] `pnpm quick` passes
- [ ] `pnpm console:check` passes (when touching `apps/console`)
- [ ] `pnpm check` passes (`next: all green`)
- [ ] Zero secrets, private keys, or personal data in diff (`gitleaks` clean)

## Voice & Model Speed Evidence (if applicable)

When touching voice engines, audio routing, or runtime latency, run `python3 packages/voice/native/bench_voice.py --markdown` against your local Bluebox daemon (`http://127.0.0.1:4290`) and paste the Markdown table below:

<!-- Paste `python3 packages/voice/native/bench_voice.py --markdown` output here -->
