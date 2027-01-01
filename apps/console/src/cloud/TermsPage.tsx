// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { Links, Plans } from "@bluebox/core";
import { Draft } from "./Draft.tsx";
import { DAY_LIMITS, ITEM_NAMES, aboutMinutes, counted, priceOf } from "./words.ts";

const SOLD = (["Starter", "Creator", "Studio"] as const).map(
  (item) => `${ITEM_NAMES[item]} costs ${priceOf(item)} and gives ${aboutMinutes(Plans.creditMicros(item))} of speech.`,
);

export default function TermsPage() {
  return (
    <Draft title="Terms for the hosted service">
      <h2>What this covers</h2>
      <p>
        Only the service we host on this website. Bluebox itself is open source under the MIT license. Running it yourself needs no agreement with us.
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
        {SOLD.map((line) => (
          <li key={line}>{line}</li>
        ))}
        <li>A minute is about 1,000 letters. We count letters, not minutes.</li>
        <li>You pay first and use after. When your money is used up, work stops. We do not send a bill for more.</li>
        <li>A plan renews each month until you cancel. Cancel in your account. It then works until the paid month ends.</li>
        <li>
          Link costs {priceOf("Link")}, when it is for sale. It carries {counted(Links.requestsPerMonth, "request")} and{" "}
          {counted(Links.minutesPerMonth, "minute")} in use a month. Then it pauses.
        </li>
        <li>{DAY_LIMITS} Two jobs can run at the same time.</li>
        <li>All customers together have a limit for each day too. When it is reached, new work waits until midnight UTC.</li>
        <li>Money you added to spend does not expire. Speaking needs an open plan.</li>
        <li>Work that fails is not charged. If you close the page while a text is spoken, the text is charged.</li>
        <li>[Refunds: to be decided and written with a lawyer.]</li>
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
        <li>The hosted service makes no phone calls. Calls happen on your own computer, and you are responsible for them.</li>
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
