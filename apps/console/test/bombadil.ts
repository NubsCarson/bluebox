// spec/policy/index.md, "Story: Isolate provider secrets and govern outbound dialing safety postures"; spec/pairing/index.md, "Story: Pair agents through single-use human confirmation without leaking raw tokens"; spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"; spec/console/index.md, "Story: Start calling as myself from any page"
import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

export * from "@antithesishq/bombadil/browser/defaults";

const bodyText = extract((state) => state.document.body?.innerText ?? "");

const pathname = extract((state) => state.document.location.pathname.replace(/\/+$/, "") || "/");

const startCount = extract((state) => state.document.querySelectorAll('a[data-quint="startsAt"]').length);

const homeHref = extract(
  (state) => state.document.querySelector('a[aria-label="bluebox Home"]')?.getAttribute("href") ?? "",
);

const buyingButtons = extract((state) => state.document.querySelectorAll('a[href^="/billing"]').length);

export const nothingIsSoldAwayFromTheHostedService = always(() => buyingButtons.current === 0);

export const homeBrandAlwaysLinksToRoot = always(() => homeHref.current === "/");

export const theFrontPageAlwaysOffersAStart = always(() => pathname.current !== "/" || startCount.current > 0);

export const zeroPersonalDataLeaks = always(
  () =>
    !bodyText.current.includes("Sandbox Mode") &&
    !bodyText.current.includes("sk_car_") &&
    !bodyText.current.includes("bbx_") &&
    !bodyText.current.includes("sk-ant-") &&
    !bodyText.current.includes("BEGIN PRIVATE KEY"),
);
