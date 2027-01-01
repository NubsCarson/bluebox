// spec/cloud/money.md, "Story: Pay first, then use"
import { Links } from "@bluebox/core";
import { Draft } from "./Draft.tsx";
import { DAY_LIMITS, counted, priceOf } from "./words.ts";

export default function TermsPage() {
  return (
    <Draft title="Terms for the hosted service">
      <h2>What this covers</h2>
      <p>
        Only the service we host. Bluebox itself is open source under the MIT license. Running it yourself needs no
        agreement with us.
      </p>

      <h2>Paying</h2>
      <ul>
        <li>You pay first and use after. When your money is used up, work stops. We do not send a bill for more.</li>
        <li>A plan renews each month until you cancel. Cancel on the billing page. It then works until the paid month ends.</li>
        <li>
          Link costs {priceOf("Link")}. It carries {counted(Links.requestsPerMonth, "request")} and{" "}
          {counted(Links.minutesPerMonth, "minute")} in use a month. Then it pauses.
        </li>
        <li>{DAY_LIMITS} Two jobs can run at the same time.</li>
        <li>All customers together have a limit for each day too. When it is reached, new work waits until midnight UTC.</li>
        <li>Money you added to spend does not expire.</li>
        <li>Work that fails is not charged. That includes a call that breaks on our side after somebody answered.</li>
        <li>[Refunds: to be decided and written with a lawyer.]</li>
      </ul>

      <h2>What you may not do</h2>
      <ul>
        <li>Copy a voice without that person&apos;s consent.</li>
        <li>Call people who did not agree to be called, or hide that a voice is a machine.</li>
        <li>Record a call without the consent the law asks for.</li>
        <li>Break the law, attack the service, or resell hosted speech by itself.</li>
      </ul>

      <h2>What you should know</h2>
      <ul>
        <li>
          The hosted service calls ordinary numbers in the United States and Canada, never an emergency number. Every call
          says first that an AI assistant is calling and that the call is recorded. You are responsible for the calls you
          ask for, and for calling only where recording a call this way is allowed.
        </li>
        <li>A copy of a voice is made only from your own voice, with your recorded yes, and speaks only in your own calls.</li>
        <li>A call needs one minute covered, lasts at most 30 minutes, and one runs at a time. Free minutes are given once to a person.</li>
        <li>There is a limit on how many calls you can start in an hour and a day, and on how often one number is rung.</li>
        <li>A link works only while your computer is awake and Bluebox is running there.</li>
        <li>You are responsible for the agents you approve and the keys you make.</li>
        <li>We make no promise about how often the service is up.</li>
        <li>We can stop the service, or put one account on hold, to prevent harm or a loss.</li>
      </ul>

      <h2>Who we are</h2>
      <p>[Legal name, address and support email: to be filled in before opening.]</p>
      <p>[Which law applies, and limits on what we owe you: to be written by a lawyer.]</p>
    </Draft>
  );
}
