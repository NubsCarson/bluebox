// spec/console/index.md, "Story: Type words and hear them in my voice"
import { Plans, type OfferView, type VoicesView, type WalletView } from "@bluebox/core";
import { Button, Textarea, cn, focusRing } from "@repo/ui";
import { useId, useState } from "react";
import { maySendText, mostLetters } from "../../gen/console.ts";
import { Panel } from "../components/shared.tsx";
import { askToSpeak, voices } from "../voice/calls.ts";
import { wavFile } from "../voice/sound.ts";
import { playLive, playSound, speaker, stopSound } from "../voice/speaker.ts";
import { useStore } from "../voice/store.ts";
import { callCloud } from "./client.ts";
import { Lead, LinkButton, Loaded, Page, PageTitle, PressButton, Problem, SignedIn } from "./parts.tsx";
import { showWallet, useWork, wallet } from "./state.ts";
import { PlayButton } from "./PlayButton.tsx";
import { WalletNotices } from "./WalletNotices.tsx";
import { aboutMinutes, counted, dayWords } from "./words.ts";

const COUNT = new Intl.NumberFormat("en");

interface Made {
  readonly id: string;
  readonly text: string;
  readonly address: string;
}

function fileName(text: string): string {
  const words = text.toLowerCase().normalize("NFKD").match(/[a-z0-9]+/g) ?? [];
  return `${["bluebox", ...words.slice(0, 5)].join("-").slice(0, 60)}.wav`;
}

function MadeRow({ made }: { readonly made: Made }) {
  return (
    <li className="flex flex-col gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <p className="line-clamp-3 text-lg break-words">{made.text}</p>
      <div className="flex flex-wrap gap-2">
        <PlayButton what={made.id} play="Play" onPress={() => void playSound(made.id, made.address)} />
        <Button asChild variant="outline">
          <a href={made.address} download={fileName(made.text)}>
            Save the sound file
          </a>
        </Button>
      </div>
    </li>
  );
}

function Writer({ view, money }: { readonly view: VoicesView; readonly money: WalletView }) {
  const textId = useId();
  const voiceId = useId();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState(view.voices[0]?.id ?? "");
  const [made, setMade] = useState<readonly Made[]>([]);
  const work = useWork();
  const now = useStore(speaker);
  const voice = view.voices.find(({ id }) => id === chosen) ?? view.voices[0];
  const letters = Array.from(text.trim()).length;
  const tooLong = letters > mostLetters;
  const speakingNow = now.what === "live";

  const speak = () => {
    if (voice === undefined || !maySendText(letters, view.maySpeak, work.busy)) return;
    const words = text.trim();
    const live = playLive("live");
    work.attempt(async () => {
      const reply = await askToSpeak({ text: words, voiceId: voice.id });
      if (!reply.ok) {
        stopSound();
        const { error, message } = reply.refusal;
        return error === "PROVIDER_FAILED" ? "That didn't work. Nothing was charged. Try again." : message;
      }
      const parts: Uint8Array[] = [];
      let whole = true;
      try {
        const reader = reply.gives.getReader();
        for (let next = await reader.read(); !next.done; next = await reader.read()) {
          parts.push(next.value);
          live.add(next.value);
        }
      } catch {
        whole = false;
      }
      live.end();
      const left = await callCloud("GET /api/cloud/wallet", {});
      if (left.ok) showWallet(left.gives);
      if (!whole || parts.length === 0) {
        stopSound();
        return "The sound broke off. If that was our fault, nothing was charged. Look at your minutes, then try again.";
      }
      const address = URL.createObjectURL(wavFile(parts, true));
      setMade((before) => [{ id: address, text: words, address }, ...before]);
      return "";
    });
  };

  return (
    <>
      <Panel ariaLabel="Write">
        <label htmlFor={textId} className="sr-only">
          Your words
        </label>
        <Textarea
          id={textId}
          value={text}
          rows={5}
          invalid={tooLong}
          placeholder="Type here. For example: Happy birthday, Grandma!"
          onChange={(event) => setText(event.target.value)}
          className="min-h-44 resize-none text-xl leading-relaxed"
        />
        {tooLong ? (
          <Problem message={`That's a bit long. Keep it under ${COUNT.format(mostLetters)} letters. You have ${COUNT.format(letters)}.`} />
        ) : letters > mostLetters * 0.75 ? (
          <p className="text-muted-foreground">
            {COUNT.format(letters)} of {counted(mostLetters, "letter")}
          </p>
        ) : null}
        {view.voices.length > 1 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={voiceId} className="font-medium">
              Voice
            </label>
            <select
              id={voiceId}
              value={voice?.id}
              onChange={(event) => setChosen(event.target.value)}
              className={cn("h-11 w-full rounded-md border border-input bg-card px-3 text-base", focusRing)}
            >
              {view.voices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {work.busy || speakingNow ? (
          <div className="flex flex-wrap items-center gap-3">
            <PressButton strong size="lg" busy={!speakingNow} onPress={stopSound}>
              {speakingNow ? "Stop" : now.what === null && made.length === 0 ? "Getting ready…" : "One moment…"}
            </PressButton>
            <p role="status" className="text-muted-foreground">
              {speakingNow ? "Speaking…" : ""}
            </p>
          </div>
        ) : (
          <PressButton strong size="lg" off={!maySendText(letters, view.maySpeak, work.busy)} onPress={speak}>
            Speak it
          </PressButton>
        )}
        <Problem message={work.problem} />
        <p className="text-muted-foreground">
          {Plans.aboutMinutes(money.left) === 0 ? "Less than a minute left" : `A${aboutMinutes(money.left).slice(1)} left`}. <a href="/plans#more">Get more</a>
        </p>
      </Panel>
      {made.length === 0 ? null : (
        <Panel title="Listen and save">
          <p className="text-muted-foreground">Save what you want to keep. It is gone from here when you close this page.</p>
          <ul className="flex flex-col gap-5">
            {made.map((each) => (
              <MadeRow key={each.id} made={each} />
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Closed({ money }: { readonly money: WalletView }) {
  const { plan } = money;
  const usedUp = plan.open && plan.item !== null && Plans.voicesIncluded(plan.item) > 0;
  if (usedUp && money.left > 0) {
    return (
      <Panel>
        <PageTitle>Speaking is closed for a moment</PageTitle>
        <p>Your voice and your minutes are safe. Look again a little later.</p>
        <div>
          <PressButton onPress={voices.reload}>Try again</PressButton>
        </div>
      </Panel>
    );
  }
  return usedUp ? (
    <Panel>
      <PageTitle>You&apos;ve used all your minutes</PageTitle>
      <p>{plan.ending ? `Your plan ends on ${dayWords(plan.paidUntil)}.` : `New minutes come when your plan renews on ${dayWords(plan.paidUntil)}.`} You can also add some now.</p>
      <div>
        <LinkButton href="/plans#more" strong size="lg">
          Get more now
        </LinkButton>
      </div>
    </Panel>
  ) : (
    <Panel>
      <PageTitle>Pick a plan to start typing</PageTitle>
      <p>Your voice is ready. With a plan it says anything you type.</p>
      <div>
        <LinkButton href="/plans" strong size="lg">
          See the plans
        </LinkButton>
      </div>
    </Panel>
  );
}

function Create({ view, money, offer }: { readonly view: VoicesView; readonly money: WalletView; readonly offer: OfferView }) {
  if (view.voices.length === 0) {
    return (
      <Panel>
        <PageTitle>First, make your voice</PageTitle>
        <p>Read a few lines out loud. It takes about 40 seconds. Then come back and type.</p>
        <div>
          <LinkButton href="/voice" strong size="lg">
            Make my voice
          </LinkButton>
        </div>
      </Panel>
    );
  }
  return (
    <>
      <WalletNotices money={money} offer={offer} />
      {view.maySpeak ? (
        <>
          <PageTitle>What should you say?</PageTitle>
          <Lead>Type it, and hear it in your own voice.</Lead>
          <Writer view={view} money={money} />
        </>
      ) : (
        <Closed money={money} />
      )}
    </>
  );
}

export default function CreatePage() {
  return (
    <Page at="/create">
      <section aria-label="Create" data-story='spec/console/index.md, "Story: Type words and hear them in my voice"' className="flex flex-col gap-6">
        <SignedIn next="/create">
          {(_, offer) => (
            <Loaded from={voices} next="/create">
              {(view) => (
                <Loaded from={wallet} next="/create">
                  {(money) => <Create view={view} money={money} offer={offer} />}
                </Loaded>
              )}
            </Loaded>
          )}
        </SignedIn>
      </section>
    </Page>
  );
}
