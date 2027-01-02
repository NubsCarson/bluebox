// spec/core/plans.md, "Story: See what hosting costs"; spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { CLOUD_ITEMS, Plans, type WalletView } from "@bluebox/core";
import { Button, cn, focusRing } from "@repo/ui";
import type { ReactNode } from "react";
import { firstVoice, linksToHosted, nextStep, sells } from "../../gen/console.ts";
import { CallsNeed, CallsPlanLine } from "../calls/CallsSection.tsx";
import { Panel } from "../components/shared.tsx";
import type { PageProps } from "../pages.ts";
import { hostedAddress, surroundings, takesNewPeople, type Surroundings } from "../place.ts";
import { useResource } from "../resource.ts";
import { voices } from "../voice/calls.ts";
import { callCloud } from "./client.ts";
import { GetInLine } from "./GetInLine.tsx";
import { LittleLeft, LittleRoomToday } from "./KeepGoing.tsx";
import { leaveTo } from "./leave.ts";
import { HostedLink, Lead, LinkButton, Page, PageTitle, Problem, showFromTheTop } from "./parts.tsx";
import { useWork, wallet } from "./state.ts";
import { CALL_MINUTE_PRICE, aboutCallMinutes } from "../calls/minutes.ts";
import { DAY_LIMITS, ITEM_NAMES, PLAN_COSTS, counted, dollars, firstCallWords, isFirstCallFree, newDayWords, priceOf, whatYouGet } from "./words.ts";

const TOP_UPS = CLOUD_ITEMS.filter((item) => !Plans.isMonthly(item));

function isForSale(here: Surroundings, item: Plans.Item): boolean {
  return sells(here.place, here.offer?.items.some((entry) => entry.item === item && entry.offered) ?? false);
}

function PayButton({ item, strong = false, children }: { readonly item: Plans.Item; readonly strong?: boolean; readonly children: ReactNode }) {
  const work = useWork();
  return (
    <>
      <Button
        size="lg"
        variant={strong ? "primary" : "outline"}
        loading={work.busy}
        onClick={() =>
          work.attempt(async () => {
            const reply = await callCloud("POST /api/cloud/checkout", { asks: { item } });
            return reply.ok ? leaveTo(reply.gives.url) : reply.refusal.message;
          })
        }
      >
        {children}
      </Button>
      <Problem message={work.problem} />
    </>
  );
}

function Check() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-1.5 size-4 shrink-0 stroke-info">
      <path d="m3 8.5 3.5 3.5 6.5-8" />
    </svg>
  );
}

function PlanCard({ action }: { readonly action: ReactNode }) {
  return (
    <div data-bbx="plan-card" className="flex flex-col gap-5 rounded-xl border border-primary bg-card p-[min(1.25rem,6.25vw)] shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{ITEM_NAMES.Bluebox}</h2>
        <span data-bbx="pill-tag">Everything included</span>
      </div>
      <p>
        <span className="text-5xl font-semibold tracking-tight">{dollars(Plans.creditMicros("Bluebox"))}</span> <span className="text-muted-foreground">a month</span>
      </p>
      <ul className="flex flex-1 flex-col gap-2">
        {[...whatYouGet("Bluebox"), "Everything Bluebox can do", "What you don't use stays yours"].map((line) => (
          <li key={line} className="flex gap-2.5">
            <Check />
            {line}
          </li>
        ))}
      </ul>
      {action}
    </div>
  );
}

interface Ask {
  readonly ask: string;
  readonly answer: ReactNode;
}

const ABOUT_THE_FREE_CALL: readonly Ask[] = [
  {
    ask: "Is the first call really free?",
    answer: "Yes. One call, at most 3 minutes, with a ready voice. Hold music counts, so do not begin with the place that lets everybody wait. You need no card. When nobody picks up, it is still yours, for up to 3 tries.",
  },
  { ask: "What happens after the 3 minutes?", answer: "Bluebox says a short goodbye and hangs up. It never stops in the middle of a word." },
  { ask: "How often can I have a free call?", answer: "Once for each person and once for each Mac. Free calls also have a limit for each day, for everybody together." },
];

const QUESTIONS: readonly Ask[] = [
  {
    ask: "What happens when my minutes are used up?",
    answer: "Calls stop, and you never get a surprise bill. Add more for $10, $25 or $100, or wait for the next month. You can also let Bluebox add $10 by itself, up to a limit you choose. That is off until you switch it on. Minutes you don't use stay yours and move to the next month.",
  },
  {
    ask: "How much is a minute?",
    answer: `A minute of a call costs about ${CALL_MINUTE_PRICE}, because Bluebox listens, thinks and talks. A minute of typed speech is about 1,000 letters. Talking more or less changes it a little, so we say “about”.`,
  },
  { ask: "Can I cancel?", answer: "Any time, in your account. The plan then works until the month you paid for ends. Minutes you have left wait for you and work again when you have the plan. Your voice stays for 30 more days, so you can come back." },
  { ask: "Can I get my money back?", answer: "Within 7 days after your first payment you get back what you did not use. Write to us." },
  { ask: "What if something goes wrong?", answer: "A text that could not be spoken costs nothing." },
  { ask: "Is my card safe?", answer: "You pay on Stripe's secure page. We never see your card number. Tax may be added there." },
];

function Question({ ask, children }: { readonly ask: string; readonly children: ReactNode }) {
  return (
    <details className="group border-t border-border first:border-t-0">
      <summary className={cn("flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-md py-3 text-lg font-medium", focusRing)}>
        {ask}
        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 stroke-muted-foreground group-open:rotate-180">
          <path d="m3 6 5 5 5-5" />
        </svg>
      </summary>
      <p className="pb-5 text-muted-foreground">{children}</p>
    </details>
  );
}

function WhereYouAre({ here }: { readonly here: Surroundings }) {
  if (!here.settled) return null;
  if (here.place === "OwnComputer") {
    return here.linked ? (
      <p>You are looking at your own copy. It sells nothing. It is linked to the hosted service, because you set that up.</p>
    ) : (
      <p>You are looking at your own copy. It sells nothing, and it calls us only when you link it or give it your key for calls.</p>
    );
  }
  if (here.place === "PublicSite") {
    return linksToHosted(here.place, hostedAddress() !== undefined) ? (
      <div>
        <HostedLink />
      </div>
    ) : (
      <p>This is not open yet. These are the planned prices. Nothing is for sale today.</p>
    );
  }
  return here.offer?.items.some((entry) => entry.offered) ? null : <p>Nothing is for sale right now.</p>;
}

interface Customer {
  readonly known: boolean;
  readonly signedIn: boolean;
  readonly hasOwnVoice: boolean;
  readonly hasVoice: boolean;
  readonly hasPlan: boolean;
  readonly money: WalletView | null;
  readonly whatIsUsed: "Your free call is" | "Your three free tries are" | null;
}

const USED: Readonly<Record<Plans.FreeCallAnswer, Customer["whatIsUsed"]>> = {
  ItIsThere: null,
  ItIsUsedUp: "Your free call is",
  TheTriesAreUsed: "Your three free tries are",
  UsedUpForToday: null,
  TooManyAtOnce: null,
  NoFreeCalls: null,
};
const NOBODY: Customer = { known: true, signedIn: false, hasOwnVoice: false, hasVoice: false, hasPlan: false, money: null, whatIsUsed: null };

function Hosted({ children }: { readonly children: (who: Customer) => ReactNode }) {
  const theirs = useResource(voices);
  const money = useResource(wallet);
  const first = theirs?.ok === true ? firstVoice(theirs.gives.voices.length, theirs.gives.ready.length) : "MakesOneFirst";
  return children({
    known: theirs !== null && money !== null,
    signedIn: theirs?.ok === true,
    hasOwnVoice: first === "OwnVoiceSpeaks",
    hasVoice: first !== "MakesOneFirst",
    hasPlan: money?.ok === true && money.gives.plan.open,
    money: money?.ok === true ? money.gives : null,
    whatIsUsed: money?.ok === true ? USED[money.gives.freeCall.answer] : null,
  });
}

function FirstCall({ here, whatIsUsed }: { readonly here: Surroundings } & Pick<Customer, "whatIsUsed">) {
  const isThere = isFirstCallFree(here.offer) && whatIsUsed === null;
  return (
    <p className="text-xl font-medium text-pretty">
      {whatIsUsed === null ? firstCallWords(here.offer) : `${whatIsUsed} used. Calls go on for ${PLAN_COSTS}.`}
      {isThere ? " No card needed for the first one." : null} {isThere && here.place === "HostedService" ? <a href="/calls?to=start">Make my first call</a> : null}
    </p>
  );
}

function GetThePlan({ here, who }: { readonly here: Surroundings; readonly who: Customer }) {
  const step = nextStep(who.signedIn, who.hasVoice, false, true);
  if (who.hasPlan) return <p className="font-medium">You have this plan.</p>;
  if (!isForSale(here, "Bluebox")) {
    return here.place === "HostedService" ? <p className="text-muted-foreground">Not for sale right now.</p> : null;
  }
  if (!who.signedIn && !takesNewPeople(here)) return <p className="text-muted-foreground">Not open for new people right now.</p>;
  return step === "PayStep" ? (
    <PayButton item="Bluebox" strong>
      Pay {dollars(Plans.creditMicros("Bluebox"))} and start
    </PayButton>
  ) : step === "SignInStep" ? (
    <LinkButton href="/sign-in?next=/plans" strong size="lg">
      Sign in to start
    </LinkButton>
  ) : (
    <LinkButton href="/voice" strong size="lg">
      Make my voice first
    </LinkButton>
  );
}

function Offer({ here, who, part }: { readonly here: Surroundings; readonly who: Customer; readonly part: string }) {
  return (
    <>
      <div className="flex max-w-2xl flex-col gap-4">
        <PageTitle>{who.hasPlan ? "Your plan and more" : who.hasOwnVoice ? "Keep your voice" : "One price"}</PageTitle>
        <Lead>
          {who.hasPlan
            ? "You have everything. Add more whenever you need it, and cancel any time in your account."
            : who.hasOwnVoice
              ? "Call and type as much as your minutes allow. Cancel any time."
              : "Everything is in it. Ready voices speak from the first minute, and you can copy your own and hear it once before you pay. Cancel any time."}
        </Lead>
        {who.hasPlan ? null : <FirstCall here={here} whatIsUsed={who.whatIsUsed} />}
        <CallsNeed />
        <WhereYouAre here={here} />
        {here.place === "HostedService" && who.known && !who.signedIn && !takesNewPeople(here) ? <GetInLine /> : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        <section aria-label="The plan" data-story='spec/core/plans.md, "Story: See what hosting costs"'>
          <PlanCard action={<GetThePlan here={here} who={who} />} />
        </section>

        <Panel key={String(who.known)} id="more" title="Need more?" ariaLabel="Add more" onShown={part === "#more" ? showFromTheTop : undefined}>
          <p className="text-muted-foreground">
            Add some to your plan. You pay once, and it does not expire. It works while you have the plan. After that it waits until you have it again.
          </p>
          {who.hasPlan && who.money !== null ? (
            <>
              <LittleLeft money={who.money} />
              <LittleRoomToday money={who.money} />
            </>
          ) : null}
          <ul className="flex flex-col gap-3">
            {TOP_UPS.map((item) => (
              <li key={item} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted p-3 sm:p-4">
                <p className="text-lg">
                  <span className="font-semibold">{priceOf(item)}</span> for {aboutCallMinutes(Plans.creditMicros(item))}
                </p>
                {who.hasPlan && isForSale(here, item) ? <PayButton item={item}>Add {dollars(Plans.creditMicros(item))}</PayButton> : null}
              </li>
            ))}
          </ul>
          {who.hasPlan ? (
            <p>
              Or <a href="/billing#keep-going">let Bluebox add {dollars(Plans.creditMicros("TopUp10"))} by itself</a> when you run out, up to a limit you choose.
            </p>
          ) : null}
        </Panel>
      </div>

      <CallsPlanLine />
    </>
  );
}

export default function PlansPage({ address }: PageProps) {
  const here = useResource(surroundings);
  return (
    <Page at="/plans" wide>
      {here.place === "HostedService" ? (
        <Hosted>{(who) => <Offer here={here} who={who} part={address.hash} />}</Hosted>
      ) : (
        <Offer here={here} who={NOBODY} part={address.hash} />
      )}
      <section
        aria-label="Questions"
        data-story='spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"'
        className="mx-auto w-full max-w-2xl"
      >
        <h2 className="mb-4 text-2xl font-semibold tracking-tight">Good to know</h2>
        <div data-bbx="faq-list">
          {[...(isFirstCallFree(here.offer) ? ABOUT_THE_FREE_CALL : []), ...QUESTIONS].map(({ ask, answer }) => (
            <Question key={ask} ask={ask}>
              {answer}
            </Question>
          ))}
          <Question ask="Are there limits?">
            {DAY_LIMITS} {dollars(1_000_000)} is about {counted(Plans.aboutMinutes(1_000_000), "minute")}. All customers together can use{" "}
            {here.offer === null ? "only so much each day" : `${dollars(here.offer.dayLimit)} a day`}. When that is reached, new work waits for the next day. It starts at {newDayWords()} your time.
          </Question>
          <Question ask="Can I run it myself?">
            The program for your Mac is open source and free. It uses the voice you make here. How that works is on the page <a href="/developers">for developers</a>.
          </Question>
        </div>
      </section>
    </Page>
  );
}
