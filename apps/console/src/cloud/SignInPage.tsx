// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import type { PageProps } from "../pages.ts";
import { leaveTo, nextPage } from "./leave.ts";
import "./liquid-auth.css";
import { LiquidAuthCard } from "./LiquidAuthFrame.tsx";
import { HostedOnly, Page } from "./parts.tsx";
import { SignInForm } from "./SignInForm.tsx";

export default function SignInPage({ address }: PageProps) {
  const next = nextPage(address.searchParams.get("next"));
  return (
    <Page at="/sign-in" liquid>
      <HostedOnly>
        {(offer) => (
          <LiquidAuthCard
            ariaLabel="Sign in"
            signal={offer.signupsOpen ? "Line open · No small talk" : "Private line · Invite only"}
            heading="Sign in"
            display="Never make a phone call again."
          >
            <SignInForm offer={offer} onIn={() => leaveTo(next)} liquid />
          </LiquidAuthCard>
        )}
      </HostedOnly>
    </Page>
  );
}
