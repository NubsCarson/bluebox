// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"; spec/console/index.md, "Story: Make my own voice in the browser"
import { Plans, isLoopbackUrl } from "@bluebox/core";
import { lazy, Suspense } from "react";
import { linksToHosted } from "../gen/console.ts";
import { CallsNeed, CallsSection } from "./calls/CallsSection.tsx";
import { InYourAgent } from "./calls/InYourAgent.tsx";
import { GetInLine } from "./cloud/GetInLine.tsx";
import { HostedLink, Lead, LinkButton, Page, PageTitle } from "./cloud/parts.tsx";
import { PlayButton } from "./cloud/PlayButton.tsx";
import { account } from "./cloud/state.ts";
import { aboutMinutes, firstCallWords, priceOf } from "./cloud/words.ts";
import { HomeHeader, Panel } from "./components/shared.tsx";
import { hostedAddress, surroundings, takesNewPeople } from "./place.ts";
import { useResource } from "./resource.ts";
import { playSound } from "./voice/speaker.ts";

const CallHome = lazy(() => import("./calls/CallPage.tsx").then((module) => ({ default: module.CallHome })));

const EXAMPLES = [
  { name: "original", title: "The voice we copied", words: "An example voice, made by a computer.", file: "/example-original.wav" },
  { name: "copy", title: "The copy", words: "Nobody said this. It was typed.", file: "/example-copy.wav" },
] as const;

const STEPS: readonly { readonly title: string; readonly words: string }[] = [
  { title: "Read a few lines out loud", words: "About 40 seconds, on your phone or computer." },
  { title: "Hear yourself", words: "We make your voice while you wait. Hearing it once is free." },
  { title: "Type anything", words: "Listen to it, or save it as a sound file and send it." },
];

function OwnHome() {
  return (
    <Page>
      <PageTitle>This is your own Bluebox</PageTitle>
      <Lead>It sells nothing, and it calls us only when you link it or give it your key for calls.</Lead>
      <Panel ariaLabel="Open your Bluebox">
        <p>Your voices, your calls and your safety settings are in the Control Panel.</p>
        <div className="flex flex-wrap gap-3">
          <LinkButton href="/console" strong size="lg">
            Open the Control Panel
          </LinkButton>
          <LinkButton href="/developers" size="lg">
            Connect an AI app
          </LinkButton>
        </div>
      </Panel>
    </Page>
  );
}

function Examples() {
  return (
    <section aria-label="Hear an example" className="flex flex-col gap-5">
      <h2>Can you hear the difference?</h2>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {EXAMPLES.map(({ name, title, words, file }) => (
          <div key={name} className="flex flex-col items-start gap-3">
            <div>
              <p className="font-bold">{title}</p>
              <p>{words}</p>
            </div>
            <PlayButton what={name} play={name === "original" ? "Play the first voice" : "Play the typed voice"} onPress={() => void playSound(name, file)} />
          </div>
        ))}
      </div>
      <p>Same voice. The second one was only typed.</p>
    </section>
  );
}

function Begin({ open }: { readonly open: boolean }) {
  const person = useResource(account);
  if (open || person?.ok === true) return <MakeMyVoice />;
  return (
    <>
      <p className="text-lg font-medium">We are not open for new people right now.</p>
      <GetInLine />
      <p>
        Do you have an account already? <a href="/sign-in">Sign in</a>
      </p>
    </>
  );
}

function MakeMyVoice() {
  return (
    <LinkButton href="/voice" strong size="lg">
      Make my voice
    </LinkButton>
  );
}

function OnlyTheWayHome() {
  return (
    <div className="min-h-dvh text-foreground">
      <HomeHeader />
    </div>
  );
}

export function HomePage() {
  const here = useResource(surroundings);
  if (here.live) {
    return (
      <Suspense fallback={<OnlyTheWayHome />}>
        <CallHome />
      </Suspense>
    );
  }
  if (!here.settled && isLoopbackUrl(window.location.href)) return <OnlyTheWayHome />;
  if (here.settled && here.place === "OwnComputer") return <OwnHome />;
  const closed = here.place === "PublicSite";
  return (
    <Page at="/" wide>
      <div data-bbx="front">
        <h1>Your voice, saying anything you type.</h1>
        <div className="flex flex-col gap-5">
          <Lead>Read a few lines out loud. Then type, and hear it in your own voice.</Lead>
          <div className="flex flex-col gap-3 sm:items-start">
            {linksToHosted(here.place, hostedAddress() !== undefined) ? (
              <HostedLink />
            ) : closed ? (
              <p className="font-medium">We are getting ready. This is not open yet.</p>
            ) : here.place === "HostedService" ? (
              <Begin open={takesNewPeople(here)} />
            ) : (
              <MakeMyVoice />
            )}
            <p className="text-muted-foreground">
              {firstCallWords(here.offer)} You hear your voice before you pay.
            </p>
            <CallsNeed />
          </div>
        </div>
        <Examples />
      </div>

      <section aria-label="How it works" className="flex flex-col gap-6">
        <h2>How it works</h2>
        <ol className="grid gap-5 sm:grid-cols-3 sm:gap-6">
          {STEPS.map(({ title, words }, index) => (
            <li key={title} className="flex gap-4 sm:flex-col sm:gap-2">
              <span aria-hidden="true" data-bbx="count">
                {index + 1}
              </span>
              <div>
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="text-muted-foreground">{words}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <CallsSection />
      <InYourAgent here={here} />

      <section aria-label="Your voice stays yours" className="grid gap-8 border-t-3 border-foreground pt-8 sm:grid-cols-2 sm:gap-14">
        <div className="flex flex-col gap-3">
          <h2>Your voice stays yours</h2>
          <p className="text-muted-foreground">
            Only you can use it. Delete it whenever you like, and it is gone for good. A video of you is not enough to copy you: we ask for a new sentence, read out
            loud, every time.
          </p>
        </div>
        <div className="flex flex-col items-start gap-3">
          <h2>{priceOf("Bluebox")}</h2>
          <p className="text-muted-foreground">
            That is {aboutMinutes(Plans.creditMicros("Bluebox"))} of speech. Minutes you don&apos;t use move to the next month. Cancel any time.
          </p>
          <LinkButton href="/plans">See the price</LinkButton>
        </div>
      </section>
    </Page>
  );
}
