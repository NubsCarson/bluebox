// spec/console/calls.md, "Story: See at once what Bluebox does for me"
import { Button } from "@repo/ui";
import "./liquid-auth.css";
import { LiquidAuthCard } from "./LiquidAuthFrame.tsx";
import { Page } from "./parts.tsx";

export default function NotFoundPage() {
  return (
    <Page at="/404" liquid>
      <LiquidAuthCard
        ariaLabel="Wrong number"
        signal="4 rings · No answer"
        kicker="404"
        heading="Wrong number."
        disconnected
      >
        <p className="text-center text-base text-pretty text-muted-foreground">
          Nobody picked up at this address. We let it ring four times, and even our AI didn&apos;t leave a message.
        </p>
        <div className="flex flex-col gap-3 pt-1">
          <Button asChild size="lg" variant="primary" data-lq="pill-primary" className="w-full">
            <a href="/">Back to Bluebox</a>
          </Button>
          <Button asChild size="lg" variant="outline" data-lq="pill-frost" className="w-full">
            <a href="/sign-in">Sign in</a>
          </Button>
        </div>
      </LiquidAuthCard>
    </Page>
  );
}
