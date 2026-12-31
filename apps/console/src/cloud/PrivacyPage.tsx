// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { Draft } from "./Draft.tsx";

const KEPT: readonly { readonly what: string; readonly why: string }[] = [
  { what: "Your email address", why: "To send sign-in codes and to know which account is yours." },
  {
    what: "Fingerprints (hashes) of sign-in codes, sessions and keys",
    why: "To check them. We cannot turn a fingerprint back into the key.",
  },
  {
    what: "Fingerprints (hashes) of your internet address, your email and the numbers you called, for up to two days",
    why: "To stop people from guessing codes, and from ringing one number over and over.",
  },
  {
    what: "A fingerprint (hash) of your email after you delete an account that ever paid, was on hold, used free call time or had a free call running, for 180 days",
    why: "So that a hold or a debt does not go away with the account, and free minutes are given once. If there is a hold or a debt, we keep it until that is settled.",
  },
  {
    what: "Your calls: the number, what you asked for, what was said as text, the report, and a recording of the sound",
    why: "So you can read and hear what happened. Only you can play a recording. They are removed when you delete your account.",
  },
  {
    what: "That you have a copy of your voice, when it was made, the words heard in your recording and a fingerprint (hash) of it",
    why: "To use it in your calls only, and to show that you said yes. Deleting the copy or the account removes it.",
  },
  { what: "Your passkeys' public halves", why: "To check your sign-in. The private half never leaves your device." },
  { what: "Names you give to projects, keys, links and passkeys", why: "So you can tell them apart." },
  { what: "Agents you approved, and how much a link was used this month", why: "To let them in, and to pause at the limit." },
  {
    what: "Payments and charges",
    why: "What was paid, what was used, when, and how many letters or seconds. Never the words or the sound.",
  },
];

export default function PrivacyPage() {
  return (
    <Draft title="What we keep about you">
      <h2>Running Bluebox yourself</h2>
      <p>Nothing. Your own copy has no account and does not call us, unless you link it to the hosted service.</p>

      <h2>What the hosted service keeps</h2>
      <ul>
        {KEPT.map(({ what, why }) => (
          <li key={what}>
            <strong>{what}.</strong> {why}
          </li>
        ))}
      </ul>

      <h2>What it does not keep</h2>
      <p>
        We do not store the text you speak, the sound you send, or what an agent says to your Bluebox over a link. They
        pass through and are gone.
      </p>
      <p>
        Every call says at the start that it is recorded. The recording is kept with your call, and only you can play it.
        We do not keep the recording you send to copy your voice. If you try your voice without an account, the copy and
        what was said are deleted after two minutes.
      </p>
      <p>We do not sell data. The pages have no ads.</p>

      <h2>Counting visits</h2>
      <p>
        The pages that anyone may read can count visits with Google Analytics: which page was opened, where the
        visit came from, and whether a start button was pressed. Advertising features are switched off. Account pages are
        never counted. Neither is a copy on your own
        computer, or a browser that asks not to be tracked (Do Not Track or Global Privacy Control).
      </p>

      <h2>Who else handles data for us</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> runs the service, stores the list above, sends the sign-in emails and runs hosted
          speech. Its check on the sign-in page looks at your browser and your internet address, to tell people from robots.
        </li>
        <li>
          <strong>Google</strong> counts visits to the public pages, where that is switched on.
        </li>
        <li>
          <strong>Twilio</strong> carries the phone calls. It sees the number called, carries the sound of the call and
          keeps its recording until you delete your account.
        </li>
        <li>
          <strong>Cartesia</strong> makes and keeps the copy of your voice, and speaks with it in your calls, until you delete
          the copy or your account. A copy made to try your voice is deleted there after two minutes.
        </li>
        <li>
          <strong>Anthropic</strong> reads the task you wrote and what was said in the call, to choose what Bluebox says
          next.
        </li>
        <li>
          <strong>Stripe</strong> takes payments. It keeps your card, your invoices and the address you give it. We never see
          your card number.
        </li>
      </ul>

      <h2>Taking it away</h2>
      <p>
        You can remove any key, link, agent or passkey on your account page, and delete the account there. We keep records of
        payments for as long as the law asks. [How long: to be filled in by a lawyer.]
      </p>

      <h2>Cookies</h2>
      <p>One of ours keeps you signed in, while you are signed in.</p>
      <p>
        Another of ours stays for a year after you sign in, or until you delete your account. It only says that this browser has
        signed in to your account before, so nobody else can use up your sign-in codes. It does not hold your email address, and
        it signs nobody in.
      </p>
      <p>Where visits are counted, Google Analytics sets its own cookies to tell one visit from the next.</p>
    </Draft>
  );
}
