// spec/console/index.md, "Story: Make my own voice in the browser"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { CLOUD_LIMITS, VOICE_PREVIEW, VOICE_SCRIPT, type OfferView, type VoiceView, type VoicesView } from "@bluebox/core";
import { Alert, Checkbox, Input, Spinner, cn, focusRing } from "@repo/ui";
import { useId, useState, type ReactNode } from "react";
import { maySendRecording, nextStep } from "../../gen/console.ts";
import { Panel } from "../components/shared.tsx";
import { createResource, useResource } from "../resource.ts";
import { copyVoice, previewVoice, showVoices, voices } from "../voice/calls.ts";
import { forgetRecording, readFile, recording, startRecording, stopRecording, type Hint, type Ready, type Trouble } from "../voice/recorder.ts";
import { playSound, stopSound } from "../voice/speaker.ts";
import { useStore } from "../voice/store.ts";
import { callCloud, type Refusal, type Reply } from "./client.ts";
import { AskTwice, HostedOnly, Lead, LinkButton, Loaded, Page, PageTitle, PressButton, Problem } from "./parts.tsx";
import { PlayButton } from "./PlayButton.tsx";
import { SignInForm } from "./SignInForm.tsx";
import { account, showAccount, useWork } from "./state.ts";
import { dayWords } from "./words.ts";

const STORY = 'spec/console/index.md, "Story: Make my own voice in the browser"';
const TRIED_KEPT_DAYS = 7;
const SENTENCE_FRESH_MS = (CLOUD_LIMITS.voiceSentenceSeconds - 240) * 1000;

const HINTS: Readonly<Record<Hint, string>> = {
  waking: "One moment. Your microphone is starting.",
  start: "We are listening. Start reading.",
  good: "Sounds good",
  louder: "A little louder, please",
  noisy: "It's noisy here. Try a quieter spot.",
  ending: "Nearly at the end",
};

const TROUBLES: Readonly<Record<Trouble, string>> = {
  blocked:
    "We can't hear you yet. Your browser is blocking the microphone. Click the icon next to the web address, choose Allow, then try again.",
  missing: "We can't find a microphone. Connect one, or open this page on your phone, then try again.",
  taken: "Another app is using your microphone. Close it, then try again.",
  unable: "This browser can't record here. Open this page in Safari, Chrome or Firefox, or use a recording from another app.",
  unreadable: "We can't open this recording. Try again, or use a WAV, MP3 or M4A file.",
  large: "This file is too large. Use a recording of less than 90 seconds.",
};

const WRONG_CLIP: Readonly<Record<"short" | "long" | "quiet", string>> = {
  short: "That was too short. Read all of the text out loud. It takes about 40 seconds.",
  long: `That was too long. Keep it under ${String(CLOUD_LIMITS.voiceClipMostSeconds)} seconds.`,
  quiet: "We could hardly hear you. Come closer to the microphone and read it again.",
};

interface Sentence {
  readonly sentenceId: string;
  readonly sentence: string;
  readonly askedAt: number;
}

const newSentence = createResource<Reply<Sentence> | null>(null, async (signal) => {
  const reply = await callCloud("POST /api/cloud/voices/sentence", { signal });
  return reply.ok ? { ok: true, gives: { ...reply.gives, askedAt: Date.now() } } : reply;
});

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

function Step({ number, children }: { readonly number: number; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="font-medium text-info">Step {number} of 3</p>
      {children}
    </div>
  );
}

function OtherRecording({ sentenceId }: { readonly sentenceId: string }) {
  const id = useId();
  return (
    <details className="rounded-lg">
      <summary className={cn("scroll-mb-52 inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-info", focusRing)}>
        I want to record with another app
      </summary>
      <div className="flex flex-col gap-2 pt-2">
        <label htmlFor={id}>Read the same text out loud, from the first word, and choose the recording here.</label>
        <Input
          id={id}
          type="file"
          accept="audio/*"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) readFile(file, sentenceId);
          }}
          className="scroll-mb-52 cursor-pointer"
        />
      </div>
    </details>
  );
}

function RecordStep({ given }: { readonly given: Sentence }) {
  const now = useStore(recording);
  const [renewed, setRenewed] = useState(false);
  const start = () => {
    if (Date.now() - given.askedAt > SENTENCE_FRESH_MS) {
      setRenewed(true);
      newSentence.reload();
      return;
    }
    stopSound();
    void startRecording(given.sentenceId);
  };
  const on = now.at === "recording";
  return (
    <>
      <Step number={2}>
        <PageTitle>Read this out loud</PageTitle>
        <Lead>Find a quiet spot and talk like you normally do. It takes about 40 seconds.</Lead>
      </Step>
      {renewed ? <Alert variant="info">You waited a while, so the first sentence is a new one. Press the button again.</Alert> : null}
      <Panel ariaLabel="Read this out loud" className="text-xl leading-relaxed sm:text-2xl sm:leading-relaxed">
        <p className="font-medium">{given.sentence}</p>
        {VOICE_SCRIPT.map((part) => (
          <p key={part}>{part}</p>
        ))}
      </Panel>
      <div className="sticky bottom-3 z-10 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-lg sm:p-5">
        {on ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <p role="status" className="font-medium">
                {now.hint === "ending" ? `Keep going, ${String(Math.ceil(CLOUD_LIMITS.voiceClipMostSeconds - now.seconds))} seconds left` : HINTS[now.hint]}
              </p>
              <span aria-label="Recorded so far">{clock(now.seconds)}</span>
            </div>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${String(Math.round(now.level * 100))}%` }} />
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <PressButton strong size="lg" onPress={stopRecording}>
                Stop
              </PressButton>
              <PressButton quiet onPress={forgetRecording}>
                Start over
              </PressButton>
            </div>
          </>
        ) : now.at === "asking" ? (
          <p role="status">Your browser asks for your microphone now. Choose Allow.</p>
        ) : now.at === "reading" ? (
          <p role="status" className="flex items-center gap-3">
            <Spinner size="sm" aria-hidden /> One moment…
          </p>
        ) : (
          <>
            {now.at === "trouble" ? <Problem message={TROUBLES[now.trouble]} /> : null}
            <PressButton strong size="lg" onPress={start}>
              {now.at === "trouble" ? "Try again" : "Start recording"}
            </PressButton>
            {now.at === "trouble" ? null : (
              <p className="text-center text-muted-foreground">Your browser asks for your microphone first. Choose Allow.</p>
            )}
          </>
        )}
      </div>
      {on || now.at === "asking" || now.at === "reading" ? null : <OtherRecording sentenceId={given.sentenceId} />}
    </>
  );
}

function RecordAgain() {
  return <PressButton onPress={forgetRecording}>Record again</PressButton>;
}

function CheckStep({ clip, view, replaces, onDone }: { readonly clip: Ready; readonly view: VoicesView; readonly replaces: VoiceView | null; readonly onDone: () => void }) {
  const agreeId = useId();
  const nameId = useId();
  const [listened, setListened] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(replaces?.name ?? (view.voices.length === 0 ? "My voice" : `My voice ${String(view.voices.length + 1)}`));
  const [refused, setRefused] = useState<Refusal | null>(null);
  const work = useWork();
  const mayAsk = maySendRecording(listened, agreed, work.busy) && name.trim() !== "";

  const make = () =>
    work.attempt(async () => {
      setRefused(null);
      stopSound();
      if (replaces !== null && !view.mayAdd) {
        const removed = await callCloud("DELETE /api/cloud/voices/:id", { params: { id: replaces.id } });
        if (!removed.ok && removed.refusal.error !== "NOT_FOUND") return removed.refusal.message;
        if (removed.ok) showVoices(removed.gives);
      }
      const reply = await copyVoice({ file: clip.file, sentenceId: clip.sentenceId, name: name.trim() });
      if (reply.ok) {
        if (replaces !== null && view.mayAdd) {
          const removed = await callCloud("DELETE /api/cloud/voices/:id", { params: { id: replaces.id } });
          showVoices(removed.ok ? removed.gives : reply.gives);
        } else {
          showVoices(reply.gives);
        }
        forgetRecording();
        onDone();
        return "";
      }
      if (reply.refusal.error === "SIGN_IN") {
        account.set({ ok: false, refusal: reply.refusal });
        return "";
      }
      setRefused(reply.refusal);
      return reply.refusal.error === "VOICE_CHECK" && reply.refusal.why !== undefined ? WRONG_CLIP[reply.refusal.why] : reply.refusal.message;
    });

  if (clip.wrong !== null) {
    return (
      <Step number={2}>
        <PageTitle>Let&apos;s try that again</PageTitle>
        <Problem message={WRONG_CLIP[clip.wrong]} />
        <div className="flex flex-wrap gap-3">
          <PressButton strong size="lg" onPress={forgetRecording}>
            Record again
          </PressButton>
        </div>
      </Step>
    );
  }
  if (work.busy) {
    return (
      <Step number={2}>
        <PageTitle>Making your voice…</PageTitle>
        <Panel ariaLabel="Making your voice">
          <p role="status" className="flex items-center gap-4 text-lg">
            <Spinner size="lg" aria-hidden className="shrink-0 text-info" />
            This can take a minute. Keep this page open.
          </p>
        </Panel>
      </Step>
    );
  }
  const mustReadAgain = refused?.error === "VOICE_CHECK" || refused?.error === "NOT_FOUND";
  return (
    <>
      <Step number={2}>
        <PageTitle>Does this sound like you?</PageTitle>
        <Lead>Listen to your recording once. The better it is, the better your voice gets.</Lead>
      </Step>
      <Panel ariaLabel="Your recording">
        {clip.cut ? <Alert variant="info">Your recording was long, so we took the first {String(CLOUD_LIMITS.voiceClipMostSeconds)} seconds.</Alert> : null}
        <div className="flex flex-wrap items-center gap-3">
          <PlayButton
            what="recording"
            play={`Play my recording (${clock(clip.seconds)})`}
            strong={!listened}
            onPress={() => void playSound("recording", clip.address).then((played) => setListened((before) => before || played))}
          />
          {mustReadAgain ? null : <RecordAgain />}
        </div>
        {view.voices.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={nameId} className="font-medium">
              Name of this voice
            </label>
            <Input id={nameId} value={name} maxLength={CLOUD_LIMITS.voiceNameLetters} autoComplete="off" onChange={(event) => setName(event.target.value)} />
          </div>
        ) : null}
        <div className="flex items-start gap-3 border-t border-border pt-4">
          <Checkbox id={agreeId} checked={agreed} onCheckedChange={(checked) => setAgreed(checked === true)} className="mt-0.5" />
          <label htmlFor={agreeId} className="cursor-pointer">
            This is my own voice, I am 18 or older, and I agree that Bluebox makes a copy of it for me to use.
          </label>
        </div>
        <p className="text-muted-foreground">
          Only copy your own voice. Copying someone else&apos;s voice is not allowed. We keep your recording and your voice until you delete them.
          Without a plan we delete both after {String(TRIED_KEPT_DAYS)} days. <a href="/privacy">What we keep about you</a>
        </p>
        <Problem message={work.problem} />
        {mustReadAgain ? (
          <PressButton
            strong
            size="lg"
            onPress={() => {
              if (refused?.error === "NOT_FOUND") newSentence.reload();
              forgetRecording();
            }}
          >
            Record again
          </PressButton>
        ) : (
          <>
            <div data-story={STORY} className="flex flex-col">
              <PressButton strong={listened} size="lg" off={!mayAsk} onPress={make}>
                Make my voice
              </PressButton>
            </div>
            {mayAsk ? null : (
              <p className="text-center text-muted-foreground">
                {!listened ? "First play your recording." : !agreed ? "Then tick the box above." : "Give this voice a name."}
              </p>
            )}
            {replaces === null ? null : <p className="text-center text-muted-foreground">The new voice takes the place of {replaces.name}.</p>}
          </>
        )}
      </Panel>
    </>
  );
}

function MakeVoice({ view, replaces, onDone, onBack }: { readonly view: VoicesView; readonly replaces: VoiceView | null; readonly onDone: () => void; readonly onBack: (() => void) | null }) {
  const now = useStore(recording);
  const given = useResource(newSentence);
  const back =
    onBack === null ? null : (
      <div>
        <PressButton
          quiet
          size="sm"
          onPress={() => {
            forgetRecording();
            onBack();
          }}
        >
          Back to my voice
        </PressButton>
      </div>
    );
  if (now.at === "ready") {
    return (
      <>
        <CheckStep key={now.clip.address} clip={now.clip} view={view} replaces={replaces} onDone={onDone} />
        {back}
      </>
    );
  }
  if (given === null) return <Panel><p role="status">Getting your text ready…</p></Panel>;
  if (!given.ok) {
    return (
      <Panel>
        <PageTitle>We can&apos;t make a voice right now</PageTitle>
        <Problem message={given.refusal.message} />
        <div>
          <PressButton onPress={newSentence.reload}>Try again</PressButton>
        </div>
        {back}
      </Panel>
    );
  }
  return (
    <>
      <RecordStep given={given.gives} />
      {back}
    </>
  );
}

const heardBefore = new Map<string, string>();

function useHear(): { readonly hear: (voice: VoiceView) => void; readonly busy: boolean; readonly problem: string } {
  const work = useWork();
  return {
    busy: work.busy,
    problem: work.problem,
    hear: (voice) =>
      work.attempt(async () => {
        const kept = heardBefore.get(voice.id);
        if (kept !== undefined) {
          await playSound(voice.id, kept);
          return "";
        }
        const reply = await previewVoice(voice.id);
        if (!reply.ok) return reply.refusal.message;
        const address = URL.createObjectURL(reply.gives);
        heardBefore.set(voice.id, address);
        await playSound(voice.id, address);
        return "";
      }),
  };
}

function HearStep({ voice, onAgain }: { readonly voice: VoiceView; readonly onAgain: () => void }) {
  const { hear, busy, problem } = useHear();
  const heard = heardBefore.has(voice.id);
  const step = nextStep(true, true, false, heard);
  return (
    <>
      <Step number={3}>
        <PageTitle>Here you are.</PageTitle>
        <Lead>You never said this out loud. Press the button and listen.</Lead>
      </Step>
      <Panel ariaLabel="Hear yourself">
        <blockquote className="text-xl leading-relaxed font-medium sm:text-2xl sm:leading-relaxed">“{VOICE_PREVIEW}”</blockquote>
        {busy ? (
          <PressButton strong size="lg" busy>
            Getting your voice ready…
          </PressButton>
        ) : (
          <PlayButton what={voice.id} play={heard ? "Hear it again" : "Hear yourself"} strong={step === "HearStep"} size="lg" onPress={() => hear(voice)} />
        )}
        <Problem message={problem} />
        {step === "PayStep" ? (
          <LinkButton href="/plans" strong size="lg">
            Sounds like me. Go on
          </LinkButton>
        ) : null}
        <PressButton quiet onPress={onAgain}>
          Not quite, record again
        </PressButton>
      </Panel>
    </>
  );
}

function DeleteVoice({ voice, action }: { readonly voice: VoiceView; readonly action: string }) {
  const work = useWork();
  return (
    <>
      <div className="flex">
        <AskTwice
          action={action}
          question={`${action === "Delete" ? `Delete ${voice.name}` : action}? You can't use it any more, and we can't bring it back.`}
          yes="Yes, delete it"
          busy={work.busy}
          onYes={() => work.run("DELETE /api/cloud/voices/:id", { params: { id: voice.id } }, showVoices)}
        />
      </div>
      <Problem message={work.problem} />
    </>
  );
}

function VoiceRow({ voice, onAgain }: { readonly voice: VoiceView; readonly onAgain: () => void }) {
  const { hear, busy, problem } = useHear();
  return (
    <li className="flex flex-col gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <div>
        <h2 className="text-xl font-semibold break-words">{voice.name}</h2>
        <p className="text-muted-foreground">Made on {dayWords(voice.createdAt)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {busy ? <PressButton busy>One moment…</PressButton> : <PlayButton what={voice.id} play="Listen" onPress={() => hear(voice)} />}
        <PressButton onPress={onAgain}>Record again</PressButton>
        <DeleteVoice voice={voice} action="Delete" />
      </div>
      <Problem message={problem} />
    </li>
  );
}

function YourVoices({ view, onAgain, onMore }: { readonly view: VoicesView; readonly onAgain: (voice: VoiceView) => void; readonly onMore: () => void }) {
  return (
    <Panel ariaLabel="Your voices">
      <ul className="flex flex-col gap-5">
        {view.voices.map((voice) => (
          <VoiceRow key={voice.id} voice={voice} onAgain={() => onAgain(voice)} />
        ))}
      </ul>
      {view.mayAdd ? (
        <div className="border-t border-border pt-5">
          <PressButton onPress={onMore}>Add another voice</PressButton>
        </div>
      ) : null}
    </Panel>
  );
}

type Making = { readonly replaces: VoiceView | null } | null;

function WithVoices({ view }: { readonly view: VoicesView }) {
  const [making, setMaking] = useState<Making>(null);
  const [newest] = view.voices;
  if (newest === undefined || making !== null) {
    return (
      <MakeVoice
        view={view}
        replaces={making?.replaces ?? null}
        onDone={() => setMaking(null)}
        onBack={newest === undefined ? null : () => setMaking(null)}
      />
    );
  }
  if (nextStep(true, true, view.maySpeak, false) === "TypeStep") {
    return (
      <>
        <PageTitle>{view.voices.length === 1 ? "Your voice" : "Your voices"}</PageTitle>
        <Lead>Only you can use {view.voices.length === 1 ? "it" : "them"}.</Lead>
        <LinkButton href="/create" strong size="lg">
          Type something
        </LinkButton>
        <YourVoices view={view} onAgain={(voice) => setMaking({ replaces: voice })} onMore={() => setMaking({ replaces: null })} />
      </>
    );
  }
  return (
    <>
      <HearStep key={newest.id} voice={newest} onAgain={() => setMaking({ replaces: newest })} />
      {view.voices.length > 1 ? (
        <YourVoices view={view} onAgain={(voice) => setMaking({ replaces: voice })} onMore={() => setMaking({ replaces: null })} />
      ) : (
        <DeleteVoice voice={newest} action="Delete my voice" />
      )}
    </>
  );
}

function Steps({ offer }: { readonly offer: OfferView }) {
  const person = useResource(account);
  const now = useStore(recording);
  if (person !== null && !person.ok && person.refusal.error === "SIGN_IN") {
    const waiting = now.at === "ready";
    return (
      <>
        <Step number={1}>
          <PageTitle>{waiting ? "Sign in again" : "Where should we save your voice?"}</PageTitle>
          <Lead>
            {waiting
              ? "Your recording is still here. You don't need to read it again."
              : "Your voice belongs to you alone, so it needs an account. Then you read a few lines and hear yourself. That part is free."}
          </Lead>
        </Step>
        <Panel ariaLabel="Sign in">
          <SignInForm
            offer={offer}
            onIn={(gives) => {
              showAccount(gives);
              return "";
            }}
          />
        </Panel>
      </>
    );
  }
  return (
    <Loaded from={account} next="/voice">
      {() => (
        <Loaded from={voices} next="/voice">
          {(view) => <WithVoices view={view} />}
        </Loaded>
      )}
    </Loaded>
  );
}

export default function VoicePage() {
  return (
    <Page at="/voice">
      <section aria-label="Make my voice" data-story={STORY} className="flex flex-col gap-6">
        <HostedOnly>{(offer) => <Steps offer={offer} />}</HostedOnly>
      </section>
    </Page>
  );
}

