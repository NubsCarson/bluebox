// spec/cloud/keep.md, "Story: Let it go on before my minutes run out"; spec/core/plans.md, "Story: See what hosting costs / A quiet hint comes when about 15 minutes of calls are left"
import { Plans, type KeepGoingProblem, type WalletView } from "@bluebox/core";
import { Alert } from "@repo/ui";
import type { ReactNode } from "react";
import { aboutCallMinutes } from "../calls/minutes.ts";
import { Panel } from "../components/shared.tsx";
import { callCloud } from "./client.ts";
import { AmountForm, PressButton, Problem, showFromTheTop } from "./parts.tsx";
import { showWallet, useWork } from "./state.ts";
import { asSentence, dayWords, dollars, newDayWords } from "./words.ts";

const STORY = 'spec/cloud/keep.md, "Story: Let it go on before my minutes run out"';
const STEP = dollars(Plans.creditMicros("TopUp10"));

const WHAT_HAPPENED: Readonly<Record<KeepGoingProblem, string>> = {
  CardSaidNo: "Your card said no, so nothing was added and this is off now. Put in another card above, or add money yourself.",
  NeedsYou: "Your bank wants you to confirm the payment yourself, so nothing was added and this is off now. Add money yourself above.",
  NoCard: "There is no card in your account that we may use, so nothing was added and this is off now.",
};

export function KeepGoing({ money, isWanted }: { readonly money: WalletView; readonly isWanted: boolean }) {
  const work = useWork();
  const { isOn, limit, addedThisMonth, problem } = money.keepGoing;
  if (!money.plan.open || money.plan.ending) return null;
  const set = (on: boolean, next: number) => callCloud("POST /api/cloud/wallet/keep-going", { asks: { on, limit: next } });
  return (
    <section aria-label="Keep going" data-story={STORY}>
      <Panel id="keep-going" title="Keep going when I run out" onShown={isWanted ? showFromTheTop : undefined}>
        {problem === null ? null : <Alert variant="warn">{WHAT_HAPPENED[problem]}</Alert>}
        {isOn ? (
          <p>
            This is on. When less than {aboutCallMinutes(Plans.littleLeftMicros)} are left, Bluebox adds {STEP} by itself. At most {dollars(limit)} a month. This month
            it has added {dollars(addedThisMonth)}.
          </p>
        ) : (
          <p>
            This is off. Switch it on, and Bluebox adds {STEP} by itself when less than {aboutCallMinutes(Plans.littleLeftMicros)} are left. So no call ends because
            your money is gone.
          </p>
        )}
        <p className="text-muted-foreground">
          {isOn
            ? "You get a letter each time. The month starts again on the first."
            : `When you switch it on, you let Bluebox charge the card of your plan ${STEP} each time, at most ${dollars(limit)} a month, until you switch it off. You get a letter each time.`}
        </p>
        <div>
          <PressButton strong={!isOn} busy={work.busy} onPress={() => work.run("POST /api/cloud/wallet/keep-going", { asks: { on: !isOn, limit } }, showWallet)}>
            {isOn ? "Switch it off" : "Switch it on"}
          </PressButton>
        </div>
        <Problem message={work.problem} />
        {isOn ? <AmountForm label="At most each month, in dollars, from 10 to 200" set={(next) => set(true, next)} show={showWallet} /> : null}
      </Panel>
    </section>
  );
}

export function LittleLeft({ money, children }: { readonly money: WalletView; readonly children?: ReactNode }) {
  const { plan, left, keepGoing } = money;
  if (!plan.open || left < 0 || !Plans.isNearlyEmpty(left) || money.stopped || money.frozen || money.disputed) return null;
  const what = left > 0 ? `${asSentence(aboutCallMinutes(left))} left.` : "Your minutes are used up.";
  return (
    <p role="status">
      {what}{" "}
      {keepGoing.isOn && keepGoing.addedThisMonth + Plans.creditMicros("TopUp10") <= keepGoing.limit
        ? `Bluebox adds ${STEP} by itself.`
        : left <= 0 && !plan.ending
          ? `New ones come on ${dayWords(plan.paidUntil)}.`
          : null}{" "}
      {children}
    </p>
  );
}

export function LittleRoomToday({ money }: { readonly money: WalletView }) {
  const room = Math.max(0, money.dayLimitToday - money.usedToday);
  return Plans.isNearlyEmpty(room) ? (
    <Alert variant="warn">
      Your limit for today is {room > 0 ? `nearly reached. You can use ${dollars(room)} more today` : "reached"}. What you add now works from {newDayWords()} your time.
    </Alert>
  ) : null;
}
