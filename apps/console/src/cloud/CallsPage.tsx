// spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import { CLOUD_LIMITS, CLOUD_OWN_VOICE, CLOUD_VOICE_CONSENT, Plans, type CallView, type CallsView } from "@bluebox/core";
import { Alert, Input, Textarea, cn, focusRing } from "@repo/ui";
import { useId } from "react";
import { SystemWindow } from "../components/shared.tsx";
import { sendVoice } from "./client.ts";
import { fieldText } from "./forms.ts";
import { AskTwice, LinkButton, Loaded, Page, PageTitle, PressButton, Problem, SignedIn } from "./parts.tsx";
import { calls, showCalls, useWork } from "./state.ts";
import { counted, dollars, momentWords } from "./words.ts";

const STATUS: Readonly<Record<CallView["status"], string>> = {
  starting: "Ringing",
  ringing: "Ringing",
  talking: "On the call now",
  done: "Done",
  failed: "Did not go through",
};

function minutes(seconds: number): string {
  return counted(Math.floor(seconds / 60), "minute");
}

function voiceName(voice: string): string {
  return voice === CLOUD_OWN_VOICE ? "Your own voice" : `${voice.charAt(0).toUpperCase()}${voice.slice(1)}`;
}

function TimeWindow({ view }: { readonly view: CallsView }) {
  return (
    <SystemWindow title="Your time" ariaLabel="Your time" paneClassName="flex flex-col items-start gap-3 p-5 sm:p-7">
      <p className="text-xl font-bold">
        {view.freeSeconds >= Plans.shortestCallSeconds ? `${minutes(view.freeSeconds)} free` : "Your free minutes are used"}
      </p>
      <p>
        {view.paidSeconds >= Plans.shortestCallSeconds
          ? `Your money covers ${minutes(view.paidSeconds)} more, at ${dollars(Plans.callChargeMicros(60, 0))} a minute.`
          : `After the free minutes, a call costs ${dollars(Plans.callChargeMicros(60, 0))} a minute.`}
      </p>
      <LinkButton href="/billing">Add money</LinkButton>
    </SystemWindow>
  );
}

function CallForm({ view }: { readonly view: CallsView }) {
  const work = useWork();
  const toId = useId();
  const taskId = useId();
  const voiceId = useId();
  return (
    <SystemWindow title="New call" ariaLabel="New call" paneClassName="p-5 sm:p-7">
      <form
        data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
        data-quint="mayStartCall"
        action={(fields) =>
          work.run(
            "POST /api/cloud/calls",
            { asks: { to: fieldText(fields, "to"), task: fieldText(fields, "task"), voice: fieldText(fields, "voice") } },
            showCalls,
          )
        }
        className="flex flex-col gap-4"
      >
        {view.open ? null : <Alert variant="info">Calls are not open yet.</Alert>}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={toId}>Number to call</label>
          <Input id={toId} name="to" type="tel" required maxLength={40} autoComplete="off" placeholder="(415) 555-0134" className="max-w-xs" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={taskId}>What should Bluebox do?</label>
          <Textarea
            id={taskId}
            name="task"
            required
            rows={3}
            maxLength={CLOUD_LIMITS.callTaskLetters}
            placeholder="Ask whether they have my prescription in stock, and until when they are open."
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={voiceId}>Voice</label>
          <select key={view.voices[0]} id={voiceId} name="voice" defaultValue={view.voices[0]} className={cn("max-w-xs border border-border bg-background p-2", focusRing)}>
            {view.voices.map((name) => (
              <option key={name} value={name}>
                {voiceName(name)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <PressButton submit strong busy={work.busy}>
            Call
          </PressButton>
        </div>
        <p className="text-muted-foreground">
          Bluebox calls ordinary numbers in the United States and Canada. It says first that it is an AI assistant. A call lasts
          at most {minutes(Plans.longestCallSeconds)}.
        </p>
        <Problem message={work.problem} />
      </form>
    </SystemWindow>
  );
}

function VoiceWindow({ view }: { readonly view: CallsView }) {
  const work = useWork();
  const fileId = useId();
  return (
    <SystemWindow title="Your voice" ariaLabel="Your voice" paneClassName="flex flex-col items-start gap-4 p-5 sm:p-7">
      {view.voiceCopy === null ? (
        <form
          data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
          data-quint="mayCopyVoice"
          action={(fields) => {
            const clip = fields.get("clip");
            work.attempt(async () => {
              if (!(clip instanceof File) || clip.size === 0) return "Choose a recording of your voice first.";
              const reply = await sendVoice(clip);
              if (!reply.ok) return reply.refusal.message;
              showCalls(reply.gives);
              return "";
            });
          }}
          className="flex flex-col items-start gap-3"
        >
          <p>Record yourself saying this sentence, then keep talking for ten seconds or more:</p>
          <p className="font-bold">&ldquo;{CLOUD_VOICE_CONSENT}&rdquo;</p>
          <label htmlFor={fileId}>Your recording</label>
          <Input id={fileId} name="clip" type="file" accept="audio/*" required className="max-w-xs" />
          <PressButton submit busy={work.busy}>
            Copy my voice
          </PressButton>
          <p className="text-muted-foreground">The copy speaks only in your own calls. You can delete it at any time.</p>
        </form>
      ) : (
        <>
          <p>Your voice was copied on {momentWords(view.voiceCopy.createdAt)}. It speaks only in your own calls.</p>
          <AskTwice
            action="Delete my voice"
            question="Delete the copy of your voice? Your calls will then use a ready-made voice."
            yes="Delete it"
            busy={work.busy}
            onYes={() => work.run("DELETE /api/cloud/voice", {}, showCalls)}
          />
        </>
      )}
      <Problem message={work.problem} />
    </SystemWindow>
  );
}

function CallRow({ call }: { readonly call: CallView }) {
  const work = useWork();
  const running = call.status !== "done" && call.status !== "failed";
  return (
    <li className="flex flex-col items-start gap-2 border-t-2 border-border pt-4 first:border-t-0 first:pt-0">
      <div className="flex w-full flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-lg font-bold">{call.number}</h3>
        <span>{STATUS[call.status]}</span>
      </div>
      <p className="text-muted-foreground">{call.task}</p>
      {call.result === "" ? null : <p>{call.result}</p>}
      {running ? (
        <PressButton busy={work.busy} onPress={() => work.run("POST /api/cloud/calls/:id/end", { params: { id: call.id } }, showCalls)}>
          Hang up
        </PressButton>
      ) : (
        <p className="text-muted-foreground">
          {momentWords(call.createdAt)}. {counted(call.seconds, "second")}, {call.charged === 0 ? "free" : dollars(call.charged)}.
        </p>
      )}
      {call.turns.length === 0 ? null : (
        <details className="w-full">
          <summary className={cn("cursor-pointer", focusRing)}>What was said</summary>
          <ol className="flex flex-col gap-1 pt-2">
            {call.turns.map(({ who, words }, at) => (
              <li key={`${String(at)}-${who}`}>
                <span className="font-bold">{who === "bluebox" ? "Bluebox" : "They"}:</span> {words}
              </li>
            ))}
          </ol>
        </details>
      )}
      <Problem message={work.problem} />
    </li>
  );
}

function CallsWindow({ view }: { readonly view: CallsView }) {
  return (
    <SystemWindow title="Your calls" ariaLabel="Your calls" paneClassName="flex flex-col items-start gap-4 p-5 sm:p-7">
      {view.calls.length === 0 ? <p>No calls yet.</p> : null}
      <ul className="flex w-full flex-col gap-4">
        {view.calls.map((call) => (
          <CallRow key={call.id} call={call} />
        ))}
      </ul>
      <PressButton onPress={calls.reload}>Look again</PressButton>
    </SystemWindow>
  );
}

export default function CallsPage() {
  return (
    <Page>
      <SignedIn next="/calls">
        {() => (
          <section aria-label="Calls" data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"' className="flex flex-col gap-6">
            <PageTitle>Calls</PageTitle>
            <Loaded from={calls} next="/calls">
              {(view) => (
                <>
                  <TimeWindow view={view} />
                  <CallForm view={view} />
                  <VoiceWindow view={view} />
                  <CallsWindow view={view} />
                </>
              )}
            </Loaded>
            <div>
              <LinkButton href="/account">Your account</LinkButton>
            </div>
          </section>
        )}
      </SignedIn>
    </Page>
  );
}
