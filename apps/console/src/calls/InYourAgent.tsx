// spec/console/calls.md, "Story: Learn what a call from my own phone is and costs / Whoever wants to call finds the way, and never a closed door"
import { mayBegin, wayToStart } from "../../gen/console__calls.ts";
import { linksToHosted } from "../../gen/console.ts";
import { hostedAddress, type Surroundings } from "../place.ts";
import { SAY_THIS, TheAgentLine } from "./parts.tsx";

export function takesNewCallers({ place, offer }: Surroundings): boolean {
  if (place !== "HostedService" || offer === null) return linksToHosted(place, hostedAddress() !== undefined);
  const isOpen = (wanted: string) => offer.prices.some(({ meter, open }) => meter === wanted && open);
  return mayBegin(offer.signupsOpen, offer.stopped, isOpen("SpokenLetters"), isOpen("HeardSeconds"), isOpen("ThoughtTokens"));
}

export function PasteIt({ here, isMember = false }: { readonly here: Surroundings; readonly isMember?: boolean }) {
  return wayToStart(isMember || takesNewCallers(here), false) === "PasteTheLine" ? <TheAgentLine /> : <p className="text-lg">It takes one line to paste. You find it here from the day on which Bluebox opens.</p>;
}

export function InYourAgent({ here }: { readonly here: Surroundings }) {
  return (
    <section aria-label="In your AI agent" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6 shadow-sm sm:p-10">
      <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Or just tell your AI agent</h2>
      <p className="max-w-2xl text-lg text-pretty text-muted-foreground">
        You stay in the chat that you have open anyway, and say: “{SAY_THIS}” The answer comes back there.
      </p>
      <PasteIt here={here} />
    </section>
  );
}
