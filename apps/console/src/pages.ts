import { lazy, type ComponentType } from "react";

export interface PageProps {
  readonly address: URL;
}

interface PageEntry {
  readonly title: string;
  readonly Page: ComponentType<PageProps>;
}

export const DASHBOARD: PageEntry = { title: "Dashboard", Page: lazy(() => import("./cloud/CallsPage.tsx")) };

const PAGES: Readonly<Record<string, PageEntry>> = {
  calls: DASHBOARD,
  run: { title: "Run it yourself", Page: lazy(() => import("./cloud/RunPage.tsx")) },
  "sign-in": { title: "Sign in", Page: lazy(() => import("./cloud/SignInPage.tsx")) },
  account: { title: "Account", Page: lazy(() => import("./cloud/AccountPage.tsx")) },
  billing: { title: "Billing", Page: lazy(() => import("./cloud/BillingPage.tsx")) },
  approve: { title: "Allow an agent", Page: lazy(() => import("./cloud/ApprovePage.tsx")) },
  desk: { title: "Owner", Page: lazy(() => import("./cloud/DeskPage.tsx")) },
  terms: { title: "Terms (draft)", Page: lazy(() => import("./cloud/TermsPage.tsx")) },
  privacy: { title: "Privacy (draft)", Page: lazy(() => import("./cloud/PrivacyPage.tsx")) },
};

export function pageAt(pathname: string): PageEntry | undefined {
  const [, first = ""] = pathname.split("/");
  return Object.hasOwn(PAGES, first) ? PAGES[first] : undefined;
}
