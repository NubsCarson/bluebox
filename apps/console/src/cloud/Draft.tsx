// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / The terms and the privacy page say what Bluebox really does, and what is still open"
import { Alert } from "@repo/ui";
import type { ReactNode } from "react";
import { Page, PageTitle, Side } from "./parts.tsx";

export function Draft({ title, openPlaces, children }: { readonly title: string; readonly openPlaces: number; readonly children: ReactNode }) {
  return (
    <Page at="/terms">
      <Side>
        <PageTitle>{title}</PageTitle>
      </Side>
      <article data-look="article" className="flex flex-col gap-4">
        {openPlaces === 0 ? null : <Alert variant="warn">{openPlaces === 1 ? "One place on this page is still open. It stands" : `${String(openPlaces)} places on this page are still open. They stand`} in square brackets.</Alert>}
        {children}
      </article>
    </Page>
  );
}

export function WhoWeAre() {
  return (
    <>
      <h2>Who we are</h2>
      <p>The hosted service is run by Eliza Research Corporation, PO Box 1074, Discovery Bay, CA 94505.</p>
      <p>Write to us at hello@blueboxphone.com.</p>
    </>
  );
}
