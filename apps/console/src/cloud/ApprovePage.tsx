// spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
import { Links, PERMISSION_WORDS, type AskView } from "@bluebox/core";
import { useState } from "react";
import { SystemWindow } from "../components/shared.tsx";
import type { PageProps } from "../pages.ts";
import { createResource } from "../resource.ts";
import { callCloud, type Reply } from "./client.ts";
import { leaveTo } from "./leave.ts";
import { Loaded, Page, PageTitle, PressButton, Problem, SignInAgain, SignedIn } from "./parts.tsx";
import { useWork } from "./state.ts";
import { NEVER_THROUGH_A_LINK } from "./words.ts";

function whereItGoes(address: string): string {
  if (!URL.canParse(address)) return "an address we cannot read";
  const { protocol, host } = new URL(address);
  return protocol === "https:" ? host : host === "" ? `an app on your device (${protocol})` : `${host} on your device`;
}

function Question({ ask, mayAllow, next }: { readonly ask: AskView; readonly mayAllow: boolean; readonly next: string }) {
  const work = useWork();
  const answer = (allow: boolean) =>
    work.attempt(async () => {
      const reply = await callCloud("POST /api/cloud/asks/:id", { params: { id: ask.id }, asks: { allow } });
      return reply.ok ? leaveTo(reply.gives.returnTo) : reply.refusal.message;
    });
  return (
    <section
      aria-label="Allow an agent"
      data-story='spec/core/link.md, "Story: Reach my own Bluebox from an online agent"'
      data-quint="approveAgent"
    >
      <SystemWindow title="Allow an agent" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
        <PageTitle>
          Let <span className="break-words">{ask.agentName}</span> use {ask.linkName}?
        </PageTitle>
        <p>
          The agent chose this name itself. Say yes only if you just started this. After your answer you go back to{" "}
          <strong className="break-words">{whereItGoes(ask.returnsTo)}</strong>.
        </p>
        <div>
          <h2 className="font-bold">It could</h2>
          <ul className="list-disc pl-5">
            {ask.permissions.map((permission) => (
              <li key={permission}>
                {PERMISSION_WORDS[permission]}
                {Links.needsAllowing(permission) ? ", but only if you also allowed that on your own computer" : ""}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-bold">It can never</h2>
          <ul className="list-disc pl-5">
            {NEVER_THROUGH_A_LINK.map((permission) => (
              <li key={permission}>{PERMISSION_WORDS[permission]}</li>
            ))}
          </ul>
        </div>
        <p>You can remove it on your account page at any time.</p>
        <div className="flex flex-wrap gap-2">
          {mayAllow ? (
            <PressButton busy={work.busy} onPress={() => answer(true)}>
              Allow
            </PressButton>
          ) : (
            <SignInAgain what="Allowing an agent" next={next} />
          )}
          <PressButton busy={work.busy} onPress={() => answer(false)}>
            Do not allow
          </PressButton>
        </div>
        <Problem message={work.problem} />
      </SystemWindow>
    </section>
  );
}

export default function ApprovePage({ address }: PageProps) {
  const [, , id = ""] = address.pathname.split("/");
  const [asked] = useState(() =>
    createResource<Reply<AskView> | null>(null, (signal) =>
      callCloud("GET /api/cloud/asks/:id", { params: { id }, signal }),
    ),
  );
  return (
    <Page>
      <SignedIn next={address.pathname}>
        {(person) => (
          <Loaded from={asked} next={address.pathname}>
            {(ask) => <Question ask={ask} mayAllow={person.mayAddKeys} next={address.pathname} />}
          </Loaded>
        )}
      </SignedIn>
    </Page>
  );
}
