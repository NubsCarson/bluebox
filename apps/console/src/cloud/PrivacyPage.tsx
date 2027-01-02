// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { Draft, WhoWeAre } from "./Draft.tsx";

const KEPT: readonly { readonly what: string; readonly why: string }[] = [
  {
    what: "The number of your copied voice, its name and when you made it",
    why: "The copy itself is at Cartesia, a voice company. We need the number to let it speak, and to have it deleted.",
  },
  {
    what: "The sentence you read out loud, when you read it and that you agreed",
    why: "To show that you copied your own voice and wanted it. We keep this note after the voice is deleted, for as long as somebody could still ask whether you agreed.",
  },
  { what: "Your email address", why: "To send sign-in codes and receipts, and to know which account is yours." },
  {
    what: "The day on which you said that you are 18 or older and agree to the terms and to this page, and the version of the words",
    why: "To show that you agreed, and to ask you again when the words change.",
  },
  {
    what: "Your email address, if you got in line or were invited",
    why: "To write you one mail when it is your turn. We keep it until you open your account, until you take it away with the link in the mail, or for one year.",
  },
  {
    what: "A keyed fingerprint of your mailbox, if you took your address out of the line, and the day",
    why: "So that nobody can put you in line again and no mail comes to you. We keep it until you open an account with that address. Nobody can read the address from it.",
  },
  {
    what: "A keyed fingerprint of a phone number that must never be called again, the day, and a keyed fingerprint of the account whose Bluebox heard it",
    why: "So that nobody's Bluebox calls it, and so that a mistake can be taken back. We keep no number, and nobody can read from it who called whom.",
  },
  {
    what: "Fingerprints (hashes) of sign-in codes, sessions and keys",
    why: "To check them. We cannot turn a fingerprint back into the key.",
  },
  {
    what: "Fingerprints (hashes) of your internet address and email, for up to two days",
    why: "To stop people from guessing codes, and one network from using up the free calls of everybody.",
  },
  {
    what: "A fingerprint (hash) of your email after you delete an account that ever paid or was on hold, for 180 days",
    why: "So that a hold or a debt does not go away with the account. If there is one, we keep it until that is settled.",
  },
  {
    what: "Two keyed fingerprints for the free call: one of your email address, one of a number that Bluebox made up by chance on your Mac",
    why: "So that each person and each Mac gets one free call. We keep them as long as you have an account, and 180 days after you deleted it. The number itself never leaves your Mac.",
  },
  { what: "Your passkeys' public halves", why: "To check your sign-in. The private half never leaves your device." },
  { what: "Names you give to projects, keys, links and passkeys", why: "So you can tell them apart." },
  { what: "Agents you approved, and how much a link was used this month", why: "To let them in, and to pause at the limit." },
  {
    what: "Payments and charges",
    why: "What was paid, what was used and when, counted in letters, seconds and tokens (pieces of words). Never the words themselves.",
  },
  {
    what: "A copy of this list for each day, for 30 days",
    why: "To bring it back when our database breaks. What you delete is out of the last copy after 30 days. Recordings are not in it.",
  },
];

export default function PrivacyPage() {
  return (
    <Draft title="What we keep about you" openPlaces={0}>
      <h2>The Bluebox program on your own computer</h2>
      <p>
        It keeps your settings, your saved numbers, your key and the written words of your calls on your computer, also of the calls that it picked up for you. It
        calls us only when you gave it your key or linked it. When you name somebody, it looks that name up in the Contacts of your Mac. Your Contacts stay there,
        and it keeps only the name and the number of the person you call. In a call with your key, the sound of both sides and the words pass through us and the companies named below, so that Bluebox can hear, answer
        and speak. Bluebox makes no sound recording of a call.
      </p>
      <p>
        You can delete one call there, or all of them with every name and number that Bluebox kept. Besides your settings three things stay on your computer then: the numbers of people
        who said never to call again, the wishes that you saved under a name, and for one day how often a number was called.
      </p>
      <p>
        An AI agent that you connected, such as Claude Code or Codex, can start calls, get their answers, and read, search and delete earlier calls when you ask
        it to. What it reads goes to the company that makes this agent, by the terms that you have with that company.
      </p>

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
        <li>Until you delete it on the page My voice, or delete your account. It stops working at once. Then we have the copy deleted at Cartesia.</li>
        <li>Without a plan: 7 days after you made it.</li>
        <li>With a plan: until 30 days after the time you paid for ends.</li>
      </ul>
      <p>
        A voice can tell who you are. In some places the law calls this biometric data. We make a copy only after you agreed
        to it out loud. We use it only to speak for you, we never sell it, and only Cartesia gets it. You can ask us at any time what we have about your voice.
      </p>

      <h2>What we do not keep</h2>
      <p>
        We do not store your recording, the text you type, the sound made from it, or what is said in a call. We do not store what an agent says to your Bluebox
        over a link. They pass through us. When you copy your voice we compare how the parts of your recording sound, and keep nothing of that. Before each call your
        Bluebox asks us if this number must never be called. We answer and do not write the number down. Cerebras says that it keeps
        neither what it gets nor what it answers. Cloudflare says that it keeps both only for as long as the answer takes. Cartesia does not say in public how long it keeps
        the sound and the words of a call.
      </p>
      <p>
        We do not use your voice to train a model. We do not sell data. The pages have no ads and no trackers. Cartesia could use what it gets
        from us to train its models. We switched that off on January 1, 2027. Cloudflare says that it
        trains nothing with it.
      </p>

      <h2>Marks in the sound</h2>
      <p>Sound files say inside that they were made by AI. So a program can tell that nobody said this.</p>

      <h2>Who else handles data for us</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> runs the website, stores the list above, sends the sign-in emails, and turns sound into words when we check that you read the
          sentence. In a call it does that only when Cartesia cannot. Then it gets the sound of the other side and the name that Bluebox
          calls for.
        </li>
        <li>
          <strong>Cartesia</strong> makes the copy of your voice from your recording, keeps the copy, and speaks with it. In a call it also turns what the other side
          says into words. It gets your recording, the text that is to be spoken, and the sound of the other side. It also gets the name that Bluebox calls for,
          which is usually yours, so that it spells that name right.
        </li>
        <li>
          <strong>Cerebras or Cloudflare</strong> writes the answers in a call. It gets what you want from the call, the name that Bluebox calls for, and the words
          said so far. If you called the same number in the last six months, it also gets one sentence about what came out of that call, and the day. That sentence
          is kept on your computer, and it is gone when you delete the call there.
        </li>
        <li>
          <strong>Stripe</strong> takes payments. It keeps your card, your invoices and the address you give it. We never see your card number.
        </li>
      </ul>

      <h2>Taking it away</h2>
      <p>
        You can remove any voice, key, link, agent or passkey yourself, and delete the account on your account page. We keep records of payments for as long
        as the law asks. For taxes that is usually up to seven years.
      </p>

      <h2>Cookies, and what your browser keeps</h2>
      <p>
        Two cookies. One keeps you signed in. The other one stays for a year and only tells us that this browser has signed in before, so that a stranger who asks
        for codes again and again cannot keep you out. It does not hold your address. Deleting your account, or signing out
        everywhere, deletes it.
      </p>
      <p>
        Your browser also keeps three small things for itself: which voices you listened to, the text you are typing, and your email address while you wait for a
        code. The text and the address are gone when you close the tab, and all three when you sign out.
      </p>

      <WhoWeAre />
    </Draft>
  );
}
