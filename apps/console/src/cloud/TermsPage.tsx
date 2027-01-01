// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { Links, Plans } from "@bluebox/core";
import { Draft } from "./Draft.tsx";
import { aboutCallMinutes } from "../calls/minutes.ts";
import { DAY_LIMITS, aboutMinutes, counted, dollars, priceOf } from "./words.ts";

const MONEY = Plans.creditMicros("Bluebox");

export default function TermsPage() {
  return (
    <Draft title="Terms for the hosted service">
      <h2>What this covers</h2>
      <p>
        The service we host on this website, and what the Bluebox program on your computer does with your key: speaking, listening and answering. The program itself is
        open source under the MIT license.
      </p>
      <p>
        We do not do all of the work ourselves. The voice comes from Cartesia, the answers from Cerebras or Cloudflare, and the listening from Cloudflare. [Which of
        their rules also bind you: to be written by a lawyer.]
      </p>

      <h2>Your voice</h2>
      <ul>
        <li>You must be 18 or older. You may copy only your own voice.</li>
        <li>Before each copy you read a new sentence out loud in which you agree to it. We check that you said it.</li>
        <li>Your voice stays yours. You let us use it for one thing: to say what you, or a program with your key, ask it to say.</li>
        <li>Nobody else can use it through your account, as long as you keep your sign-in and your keys to yourself.</li>
        <li>You can delete it at any time. After that we cannot bring it back.</li>
        <li>[Consent for voice as biometric data: to be written by a lawyer.]</li>
      </ul>

      <h2>Paying</h2>
      <ul>
        <li>
          Your first call is free: one call of at most 3 minutes, once for each person and once for each Mac, as long as the free calls of that day last. You need
          no card, and it never turns into a plan by itself. When it reached nobody, you can try it again, three times at most.
        </li>
        <li>
          There is one plan. It costs {priceOf("Bluebox")} and gives {dollars(MONEY)} to spend each month. That is {aboutCallMinutes(MONEY)}, or {aboutMinutes(MONEY)} of
          typed speech.
        </li>
        <li>We count letters, seconds and pieces of words, not minutes. What each of them costs is in your account. Who needs more adds $10, $25 or $100.</li>
        <li>After the free call you pay first and use after. When your money is used up, work stops. We do not send a bill for more.</li>
        <li>
          You can switch on &quot;Keep going when I run out&quot;. Then we charge the card of your plan $10 when less than about 15 minutes of calls are left, and never
          more in a calendar month than the limit you chose. You get a letter each time. It is off until you switch it on, and you can switch it off at any time.
        </li>
        <li>A plan renews each month until you cancel. Cancel in your account. It then works until the paid month ends.</li>
        <li>
          The plan has one link for online agents, when links are open. It carries {counted(Links.requestsPerMonth, "request")} and{" "}
          {counted(Links.minutesPerMonth, "minute")} in use a month. Then it pauses.
        </li>
        <li>{DAY_LIMITS} Only a few jobs can run at the same time.</li>
        <li>All customers together have a limit for each day too. When it is reached, new work waits until midnight UTC.</li>
        <li>Money you added to spend does not expire. Calls and speaking need the open plan, so without it your money waits until you have the plan again.</li>
        <li>
          Work that fails is not charged. If a sound breaks off, only the parts you heard are charged. If you close the page while it plays, the parts that were
          already being made are charged, too. In a call, an answer that had begun is charged.
        </li>
        <li>
          Within 7 days after your first payment you get back what you did not use. Write to us for that. [The exact words, and the rights of people in other
          countries: to be written by a lawyer.]
        </li>
      </ul>

      <h2>What you may not do</h2>
      <ul>
        <li>Copy somebody else&apos;s voice, also not with their consent.</li>
        <li>Pretend that a person really said what the computer said, to trick or hurt somebody.</li>
        <li>Remove the mark that says a sound was made by AI, or hide that a voice is a machine from the people who hear it in a call.</li>
        <li>Call people who did not agree to be called, or record a call without the consent the law asks for.</li>
        <li>Break the law, attack the service, or resell hosted speech by itself.</li>
      </ul>

      <h2>What you should know</h2>
      <ul>
        <li>A copied voice can make mistakes. Listen before you send a sound to somebody.</li>
        <li>We dial nobody. Calls go out from your own Mac, over your own phone line, and you are responsible for them.</li>
        <li>A link works only while your computer is awake and Bluebox is running there.</li>
        <li>You are responsible for the texts you type, the agents you approve and the keys you make.</li>
        <li>We make no promise about how often the service is up.</li>
        <li>We can stop the service, or put one account on hold, to prevent harm or a loss.</li>
      </ul>

      <h2>Who we are</h2>
      <p>[Legal name, address and support email: to be filled in before opening.]</p>
      <p>[Which law applies, and limits on what we owe you: to be written by a lawyer.]</p>
    </Draft>
  );
}
