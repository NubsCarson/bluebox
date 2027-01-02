// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import type { PageProps } from "../pages.ts";
import { leaveTo, nextPage } from "./leave.ts";
import { HostedOnly } from "./parts.tsx";
import { PhoneStage } from "./PhoneStage.tsx";
import { SignInForm } from "./SignInForm.tsx";

export default function SignInPage({ address }: PageProps) {
  const next = nextPage(address.searchParams.get("next"));
  return (
    <PhoneStage room="blue">
      <h1 className="sr-only">Sign in</h1>
      <HostedOnly>{(offer) => <SignInForm offer={offer} onIn={() => leaveTo(next)} stage />}</HostedOnly>
    </PhoneStage>
  );
}
