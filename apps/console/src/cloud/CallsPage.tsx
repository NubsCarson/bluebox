// spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
import { CLOUD_LIMITS, CLOUD_OWN_VOICE, CLOUD_VOICE_CONSENT, Plans, type AccountView, type CallView, type CallsView } from "@bluebox/core";
import { Alert, Field, Input, Select, Textarea, cn, focusRing } from "@repo/ui";
import { SystemWindow } from "../components/shared.tsx";
import { sendVoice } from "./client.ts";
import { fieldText } from "./forms.ts";
import { AskForm, AskTwice, LinkButton, Loaded, Page, PageTitle, PressButton, Problem, SignedIn } from "./parts.tsx";
import { useResource } from "../resource.ts";
import { calls, showCalls, useWork, wallet } from "./state.ts";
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

function AccountWindow({ person }: { readonly person: AccountView }) {
  const money = useResource(wallet);
  return (
    <SystemWindow title="Your account" ariaLabel="Your account" paneClassName="flex flex-col items-start gap-3 p-5 sm:p-7">
      <p className="text-xl font-bold break-all">{person.email}</p>
      {money?.ok === true ? <p>{dollars(money.gives.left)} left to spend.</p> : null}
      <div className="flex flex-wrap gap-3">
        <LinkButton href="/billing">Billing</LinkButton>
        <LinkButton href="/account">Account</LinkButton>
      </div>
    </SystemWindow>
  );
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
  return (
    <SystemWindow title="New call" ariaLabel="New call" paneClassName="p-5 sm:p-7">
      <AskForm
        data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
        data-quint="mayStartCall"
        onAsk={(fields, form) =>
          work.run(
            "POST /api/cloud/calls",
            { asks: { to: fieldText(fields, "to"), task: fieldText(fields, "task"), voice: fieldText(fields, "voice") } },
            showCalls,
            form,
          )
        }
        className="flex flex-col gap-4"
      >
        {view.open ? null : <Alert variant="info">Calls are not open yet.</Alert>}
        <Field label="Number to call">
          {(control) => (
            <Input {...control} name="to" type="tel" required maxLength={40} autoComplete="off" placeholder="(415) 555-0134" className="max-w-xs" />
          )}
        </Field>
        <Field label="What should Bluebox do?">
          {(control) => (
            <Textarea
              {...control}
              name="task"
              required
              className="min-h-24"
              maxLength={CLOUD_LIMITS.callTaskLetters}
              placeholder="Ask whether they have my prescription in stock, and until when they are open."
            />
          )}
        </Field>
        <Field label="Voice">
          {(control) => (
            <Select key={view.voices[0]} {...control} name="voice" defaultValue={view.voices[0]} className="max-w-xs">
              {view.voices.map((name) => (
                <option key={name} value={name}>
                  {voiceName(name)}
                </option>
              ))}
            </Select>
          )}
        </Field>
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
      </AskForm>
    </SystemWindow>
  );
}

function VoiceWindow({ view }: { readonly view: CallsView }) {
  const work = useWork();
  return (
    <SystemWindow title="Your voice" ariaLabel="Your voice" paneClassName="flex flex-col items-start gap-4 p-5 sm:p-7">
      {view.voiceCopy === null ? (
        <AskForm
          data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
          data-quint="mayCopyVoice"
          onAsk={(fields, form) => {
            const clip = fields.get("clip");
            work.attempt(async () => {
              if (!(clip instanceof File) || clip.size === 0) return "Choose a recording of your voice first.";
              const reply = await sendVoice(clip);
              if (!reply.ok) return reply.refusal.message;
              showCalls(reply.gives);
              return "";
            }, form);
          }}
          className="flex flex-col items-start gap-3"
        >
          <p>Record yourself saying this sentence, then keep talking for ten seconds or more:</p>
          <p className="font-bold">&ldquo;{CLOUD_VOICE_CONSENT}&rdquo;</p>
          <Field label="Your recording">
            {(control) => <Input {...control} name="clip" type="file" accept="audio/*" required className="max-w-xs" />}
          </Field>
          <PressButton submit busy={work.busy}>
            Copy my voice
          </PressButton>
          <p className="text-muted-foreground">The copy speaks only in your own calls. You can delete it at any time.</p>
        </AskForm>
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
      {call.recorded ? (
        <audio
          controls
          preload="none"
          aria-label={`Recording of the call to ${call.number}`}
          data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"'
          data-quint="mayHearCall"
          src={`/api/cloud/calls/${encodeURIComponent(call.id)}/recording`}
          className="h-10 w-full"
        />
      ) : null}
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
        {(person) => (
          <section aria-label="Dashboard" data-story='spec/core/plans.md, "Story: Call as myself with fifteen minutes free"' className="flex flex-col gap-6">
            <PageTitle>Dashboard</PageTitle>
            <AccountWindow person={person} />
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
          </section>
        )}
      </SignedIn>
    </Page>
  );
}
