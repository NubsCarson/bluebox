// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import { Sessions, formatPhoneDisplay, type ConsoleSessionView, type ConsoleSnapshot } from "@bluebox/core";
import { Alert, Button, Card, CardTitle, Input, cn } from "@repo/ui";
import { useState, type FormEvent } from "react";
import { ownWindowWords } from "../ownWindow.ts";
import type { ConsoleActions } from "../useConsole.ts";

function statusLabel(status: Sessions.SessionStatus): string {
  switch (status) {
    case "SessionTalking":
      return "Talking";
    case "SessionProposed":
      return "Waiting for your yes";
    case "SessionCalling":
      return "On the phone";
    case "SessionDone":
      return "Done";
  }
}

function ModelCard({ snapshot, actions }: { readonly snapshot: ConsoleSnapshot; readonly actions: ConsoleActions }) {
  const [code, setCode] = useState("");
  const [own, setOwn] = useState({ url: "", key: "", model: "" });

  if (snapshot.model !== null) {
    return (
      <section aria-label="Language model" className="flex flex-wrap items-center justify-between gap-2 border border-border bg-card p-3 text-xs">
        <p>
          {snapshot.model.signedIn ? "Signed in. Bluebox thinks with the hosted model at " : "Bluebox thinks with your own model at "}
          <code>{snapshot.model.address}</code>.
        </p>
        <Button size="sm" variant="ghost" onClick={actions.signOut}>
          {snapshot.model.signedIn ? "Sign out" : "Forget this model"}
        </Button>
      </section>
    );
  }

  const signIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (code.trim() === "") return;
    actions.signIn(code.trim());
    setCode("");
  };
  const submitOwn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    actions.useOwnModel(own);
    setOwn({ url: "", key: "", model: "" });
  };

  return (
    <Card aria-label="Sign in" className="gap-4 p-5">
      <CardTitle>Sign in</CardTitle>
      <p className="text-xs text-muted-foreground">
        Bluebox needs a language model to plan a call and to talk on it. Sign in to use the hosted one: make a code on your account page and
        enter it here. A code works once, for ten minutes.
      </p>
      <form onSubmit={signIn} className="flex items-center gap-2">
        <Input aria-label="Sign-in code" placeholder="Code from your account page" value={code} onChange={(event) => setCode(event.target.value)} className="text-xs" />
        <Button type="submit" size="sm" variant="primary" disabled={code.trim() === ""}>
          Sign in
        </Button>
      </form>
      <details className="text-xs">
        <summary className="cursor-pointer">Use your own model instead</summary>
        <form onSubmit={submitOwn} className="mt-3 flex flex-col gap-2">
          <Input aria-label="Model address" placeholder="https://api.example.com/v1" value={own.url} onChange={(event) => setOwn({ ...own, url: event.target.value })} className="text-xs" />
          <Input aria-label="Model key" type="password" placeholder="Key, if the model needs one" value={own.key} onChange={(event) => setOwn({ ...own, key: event.target.value })} className="text-xs" />
          <Input aria-label="Model name" placeholder="Model name" value={own.model} onChange={(event) => setOwn({ ...own, model: event.target.value })} className="text-xs" />
          <Button type="submit" size="sm" variant="secondary" disabled={own.url.trim() === ""} className="self-start">
            Use this model
          </Button>
        </form>
      </details>
    </Card>
  );
}

function SessionView({
  view,
  snapshot,
  actions,
}: {
  readonly view: ConsoleSessionView;
  readonly snapshot: ConsoleSnapshot;
  readonly actions: ConsoleActions;
}) {
  const [text, setText] = useState("");
  const { session } = view;
  const busy = view.working !== "";
  const open = Sessions.isOpenForPlans(session.status);
  const turns = (snapshot.metadata.transcripts[session.callId] ?? []).filter((turn) => turn.speaker !== "TurnSystem");

  const say = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (text.trim() === "" || busy) return;
    actions.saySession(view.sessionId, text.trim());
    setText("");
  };

  return (
    <Card aria-label="Call session" data-story='spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"' className="gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <CardTitle>{view.title}</CardTitle>
        <output aria-label="Session status" className="font-mono text-xs text-muted-foreground">
          {statusLabel(session.status)}
        </output>
      </div>

      {view.messages.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Say whom to call and what you want, like: Call Dr. Patel&apos;s office and move my cleaning to next Friday afternoon.
        </p>
      ) : (
        <ol aria-label="Conversation" className="flex flex-col gap-2">
          {view.messages.map((message, index) => (
            <li
              key={`${String(index)}-${message.from}`}
              className={cn(
                "max-w-[85%] rounded-lg border border-border px-3 py-2 text-sm whitespace-pre-wrap",
                message.from === "person" ? "self-end bg-secondary" : "self-start bg-background",
              )}
            >
              <span className="sr-only">{message.from === "person" ? "You: " : "Bluebox: "}</span>
              {message.text}
            </li>
          ))}
        </ol>
      )}

      {session.status === "SessionProposed" ? (
        <section aria-label="Proposed call" className="flex flex-col gap-2 rounded-lg border-2 border-border bg-background p-3 text-sm">
          <p className="font-bold">
            Call {view.name === "" ? "" : `${view.name} at `}
            <span className="font-mono">{formatPhoneDisplay(session.proposed.destination)}</span>
          </p>
          <p>{session.proposed.task}</p>
          <p className="text-xs text-muted-foreground">
            Nothing is dialed until you say yes here, and then in {ownWindowWords()}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              data-story='spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"'
              data-quint="confirm"
              onClick={() => actions.confirmSession(view.sessionId, session.proposed.destination, session.proposed.task)}
            >
              Call
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} data-story='spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"' data-quint="withdraw" onClick={() => actions.withdrawSession(view.sessionId)}>
              Not this
            </Button>
          </div>
        </section>
      ) : null}

      {session.callId === "" ? null : (
        <section aria-label="The call" className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3 text-sm">
          <p className="font-bold">
            {session.status === "SessionCalling" ? "Calling " : "Called "}
            {view.name === "" ? "" : `${view.name} at `}
            <span className="font-mono">{formatPhoneDisplay(session.called.destination)}</span>
          </p>
          <p className="text-xs text-muted-foreground">{session.called.task}</p>
          {turns.length === 0 ? null : (
            <ol aria-label="What was said" className="flex flex-col gap-1 text-xs">
              {turns.map((turn) => (
                <li key={turn.turnId}>
                  <span className="font-bold">{turn.speaker === "TurnAgent" ? "Bluebox" : "They"}:</span> {turn.text}
                </li>
              ))}
            </ol>
          )}
          {session.status === "SessionCalling" ? (
            <Button size="sm" variant="destructive" className="self-start" onClick={() => actions.killCall(session.callId)}>
              Hang up
            </Button>
          ) : null}
        </section>
      )}

      {busy ? (
        <p role="status" className="text-xs text-muted-foreground">
          {view.working}…
        </p>
      ) : null}
      {view.notice === "" ? null : <Alert variant="destructive">{view.notice}</Alert>}

      {open ? (
        <form onSubmit={say} className="flex items-center gap-2">
          <Input
            aria-label="What do you want"
            placeholder={view.messages.length === 0 ? "Whom should Bluebox call, and what for?" : "Answer, or change what you want"}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={busy}
          />
          <Button type="submit" size="sm" variant="secondary" disabled={busy || text.trim() === ""}>
            Send
          </Button>
        </form>
      ) : null}
    </Card>
  );
}

export function SessionPanel({ snapshot, actions }: { readonly snapshot: ConsoleSnapshot; readonly actions: ConsoleActions }) {
  const [chosen, setChosen] = useState("");
  const sessions = snapshot.sessions;
  const active = sessions.find((view) => view.sessionId === chosen) ?? sessions.at(-1);

  return (
    <div className="flex flex-col gap-4">
      <ModelCard snapshot={snapshot} actions={actions} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setChosen("");
            actions.openSession();
          }}
        >
          New call
        </Button>
        {sessions
          .slice()
          .reverse()
          .map((view) => (
            <Button
              key={view.sessionId}
              size="sm"
              variant={view === active ? "secondary" : "ghost"}
              aria-current={view === active ? "true" : undefined}
              onClick={() => setChosen(view.sessionId)}
            >
              {view.title}
            </Button>
          ))}
      </div>
      {active === undefined ? (
        <div className="rounded-lg border border-dashed border-border bg-background px-4 py-6 text-center text-xs text-muted-foreground">
          No calls yet. Press New call, say whom to call and what you want, and Bluebox does the rest after your yes.
        </div>
      ) : (
        <SessionView key={active.sessionId} view={active} snapshot={snapshot} actions={actions} />
      )}
    </div>
  );
}
