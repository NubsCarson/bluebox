// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { Draft } from "./Draft.tsx";

const KEPT: readonly { readonly what: string; readonly why: string }[] = [
  { what: "The recording you make your voice from", why: "It is the copy. Our voice computer learns from it how you sound, each time you type something." },
  {
    what: "The sentence you read out loud, when you read it and that you agreed",
    why: "To show that you copied your own voice and wanted it. We keep this note after the voice is deleted. [How long: to be filled in by a lawyer.]",
  },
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
    why: "What was paid, what was used, when, and how many letters or seconds. Never the words.",
  },
  {
    what: "A copy of this list for each day, for 30 days",
    why: "To bring it back when our database breaks. What you delete is out of the last copy after 30 days. Recordings are not in it.",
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

      <h2>How long we keep your voice</h2>
      <ul>
        <li>Until you delete it on the page My voice, or delete your account. It stops working at once. The recording is deleted right after.</li>
        <li>Without a plan: 7 days after you made it.</li>
        <li>With a plan: until 30 days after the time you paid for ends.</li>
      </ul>
      <p>
        A voice can tell who you are. In some places the law calls this biometric data. [Consent, and your rights under that law: to be written by a lawyer.]
      </p>

      <h2>What we do not keep</h2>
      <p>
        We do not store the text you type or the sound we make from it. We do not store a recording that did not become a voice, a sound file a program
        sends to be turned into text, or what an agent says to your Bluebox over a link. They pass through and are gone.
      </p>
      <p>We do not use your voice to train a model for anybody else. We do not sell data. The pages have no ads and no trackers.</p>

      <h2>Marks in the sound</h2>
      <p>Sound files say inside that they were made by AI. So a program can tell that nobody said this.</p>

      <h2>Who else handles data for us</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> runs the website, stores the list above except the recordings, sends the sign-in emails, and checks that you read
          the sentence.
        </li>
        <li>
          <strong>[The company we rent the voice computer from: to be filled in]</strong> houses the computer that keeps your recording and speaks with your
          voice. We run the program on it ourselves. No other voice company gets your recording.
        </li>
        <li>
          <strong>Stripe</strong> takes payments. It keeps your card, your invoices and the address you give it. We never see your card number.
        </li>
      </ul>

      <h2>Taking it away</h2>
      <p>
        You can remove any voice, key, link, agent or passkey yourself, and delete the account on your account page. We keep records of payments for as long
        as the law asks. [How long: to be filled in by a lawyer.]
      </p>

      <h2>Cookies</h2>
      <p>One, while you are signed in. It only keeps you signed in.</p>
    </Draft>
  );
}
