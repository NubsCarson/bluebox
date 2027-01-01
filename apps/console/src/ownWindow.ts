// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"
export function ownWindowWords(): string {
  const mac = typeof navigator !== "undefined" && /Macintosh|Mac OS X/u.test(navigator.userAgent);
  return mac ? "your Mac's own Touch ID or password window" : "your computer's own sign-in window";
}
