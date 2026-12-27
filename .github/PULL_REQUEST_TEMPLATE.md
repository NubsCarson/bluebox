## Summary

<!-- What changed and why? -->

## Verification Checklist

- [ ] `pnpm build` passes
- [ ] `pnpm lint` passes (`0` warnings)
- [ ] `pnpm quick` passes
- [ ] `pnpm check` passes (`186/186` Dafny proofs + Bombadil)
- [ ] `pnpm bluebox doctor --json` passes

## Voice & Model Speed Evidence

Run `python3 packages/voice/native/bench_voice.py --markdown` against your live local Bluebox daemon (`http://127.0.0.1:4290`) and paste the generated Markdown table below whenever touching voice engines, audio routing, or runtime performance:

<!-- Paste `python3 packages/voice/native/bench_voice.py --markdown` output here -->
