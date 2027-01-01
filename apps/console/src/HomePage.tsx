// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"; spec/console/index.md, "Story: Make my own voice in the browser"
import { Plans, isLoopbackUrl } from "@bluebox/core";
import { lazy, Suspense } from "react";
import { linksToHosted } from "../gen/console.ts";
import { CallsSection } from "./calls/CallsSection.tsx";
import { HostedLink, Lead, LinkButton, Page, PageTitle } from "./cloud/parts.tsx";
import { PlayButton } from "./cloud/PlayButton.tsx";
import { aboutMinutes, priceOf } from "./cloud/words.ts";
import { Panel } from "./components/shared.tsx";
import { hostedAddress, surroundings } from "./place.ts";
import { useResource } from "./resource.ts";
import { playSound } from "./voice/speaker.ts";

const CallHome = lazy(() => import("./calls/CallPage.tsx").then((module) => ({ default: module.CallHome })));

const EXAMPLES = [
  { name: "real", title: "This is the real person", words: "Recorded with a microphone.", file: "/example-real.wav" },
  { name: "typed", title: "This is Bluebox", words: "Nobody said this. It was typed.", file: "/example-typed.wav" },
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
    <Panel ariaLabel="Hear an example" className="gap-5 shadow-md">
      <h2 className="text-xl font-semibold tracking-tight">Can you hear the difference?</h2>
      {EXAMPLES.map(({ name, title, words, file }) => (
        <div key={name} className="flex flex-col gap-3 rounded-lg bg-muted p-4">
          <div>
            <p className="font-semibold">{title}</p>
            <p className="text-muted-foreground">{words}</p>
          </div>
          <PlayButton what={name} play={name === "real" ? "Play the real voice" : "Play the typed voice"} onPress={() => void playSound(name, file)} />
        </div>
      ))}
      <p className="text-muted-foreground">Same person. The second one was typed.</p>
    </Panel>
  );
}

export function HomePage() {
  const here = useResource(surroundings);
  if (here.live) {
    return (
      <Suspense fallback={null}>
        <CallHome />
      </Suspense>
    );
  }
  if (!here.settled && isLoopbackUrl(window.location.href)) return null;
  if (here.settled && here.place === "OwnComputer") return <OwnHome />;
  const closed = here.place === "PublicSite";
  return (
    <Page at="/" wide>
      <div className="grid items-center gap-10 md:grid-cols-[1.15fr_1fr] md:gap-14">
        <div className="flex flex-col gap-6">
          <h1 className="text-5xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-6xl">Your voice, saying anything you type.</h1>
          <Lead>Read a few lines out loud. Then type, and hear it in your own voice.</Lead>
          <div className="flex flex-col gap-3 sm:items-start">
            {linksToHosted(here.place, hostedAddress() !== undefined) ? (
              <HostedLink />
            ) : closed ? (
              <p className="font-medium">We are getting ready. This is not open yet.</p>
            ) : (
              <LinkButton href="/voice" strong size="lg">
                Make my voice
              </LinkButton>
            )}
            <p className="text-muted-foreground">
              From {priceOf("Starter")}. You hear your voice before you pay.
            </p>
          </div>
        </div>
        <Examples />
      </div>

      <section aria-label="How it works" className="flex flex-col gap-6">
        <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
        <ol className="grid gap-6 sm:grid-cols-3 sm:gap-8">
          {STEPS.map(({ title, words }, index) => (
            <li key={title} className="flex gap-4 sm:flex-col">
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground">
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

      <section aria-label="Your voice stays yours" className="grid gap-8 border-t border-border pt-10 sm:grid-cols-2 sm:gap-14 sm:pt-14">
        <div className="flex flex-col gap-3">
          <h2 className="text-2xl font-semibold tracking-tight">Your voice stays yours</h2>
          <p className="text-muted-foreground">
            Only you can use it. Delete it whenever you like, and it is gone for good. A video of you is not enough to copy you: we ask for a new sentence, read out
            loud, every time.
          </p>
        </div>
        <div className="flex flex-col items-start gap-3">
          <h2 className="text-2xl font-semibold tracking-tight">{priceOf("Starter")}</h2>
          <p className="text-muted-foreground">
            That is {aboutMinutes(Plans.creditMicros("Starter"))} of speech. Minutes you don&apos;t use stay yours. Cancel any time.
          </p>
          <LinkButton href="/plans">See all prices</LinkButton>
        </div>
      </section>
    </Page>
  );
}
