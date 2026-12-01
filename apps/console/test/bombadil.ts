// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"
import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

export * from "@antithesishq/bombadil/browser/defaults";

const bodyText = extract((state) => state.document.body?.innerText ?? "");

const pathname = extract((state) => state.document.location.pathname.replace(/\/+$/, "") || "/");

const launcherCount = extract(
  (state) => state.document.querySelectorAll('a[aria-label*="with bluebox skill"]').length,
);

const homeHref = extract(
  (state) => state.document.querySelector('a[aria-label="bluebox Home"]')?.getAttribute("href") ?? "",
);

export const homeBrandAlwaysLinksToRoot = always(() => homeHref.current === "/");

export const allEightAgentLaunchersStayVisible = always(
  () => pathname.current !== "/" || launcherCount.current === 8,
);

export const zeroPersonalDataLeaks = always(
  () =>
    !bodyText.current.includes("Sandbox Mode") &&
    !bodyText.current.includes("sk_car_") &&
    !bodyText.current.includes("bbx_") &&
    !bodyText.current.includes("sk-ant-") &&
    !bodyText.current.includes("BEGIN PRIVATE KEY"),
);
