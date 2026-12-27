// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { Draft } from "./Draft.tsx";

const KEPT: readonly { readonly what: string; readonly why: string }[] = [
  { what: "Your email address", why: "To send sign-in codes and to know which account is yours." },
  {
    what: "Fingerprints (hashes) of sign-in codes, sessions and keys",
    why: "To check them. We cannot turn a fingerprint back into the key.",
  },
  {
    what: "Fingerprints (hashes) of your internet address and email, for up to two days",
    why: "To stop people from guessing codes.",
  },
  {
    what: "A fingerprint (hash) of your email after you delete an account that ever paid or was on hold, for 180 days",
    why: "So that a hold or a debt does not go away with the account. If there is one, we keep it until that is settled.",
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
      <p>We do not sell data. The pages have no ads and no trackers.</p>

      <h2>Who else handles data for us</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> runs the service, stores the list above, sends the sign-in emails and runs hosted
          speech.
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
      <p>One, while you are signed in. It only keeps you signed in.</p>
    </Draft>
  );
}
