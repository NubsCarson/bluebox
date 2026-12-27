// spec/core/plans.md, "Story: See what hosting costs"; spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { CLOUD_ITEMS, CLOUD_METERS, CLOUD_VOICES, Links, Plans } from "@bluebox/core";
import { linksToHosted, sells } from "../../gen/console.ts";
import { hostedAddress, surroundings, type Surroundings } from "../place.ts";
import { useResource } from "../resource.ts";
import { SystemWindow } from "../components/shared.tsx";
import { HostedLink, LinkButton, Note, Page, PageTitle } from "./parts.tsx";
import { DAY_LIMITS, ITEM_NAMES, SPEECH_LIMITS, counted, dollars, priceOf, whatYouGet } from "./words.ts";

const ABOUT: Readonly<Partial<Record<Plans.Item, string>>> = {
  Link: `One web address that lets online agents use the Bluebox on your own computer. ${counted(Links.requestsPerMonth, "request")} and ${counted(Links.minutesPerMonth, "minute")} in use a month. A minute counts when an agent uses the link in it. Then it pauses. It never bills extra.`,
  Pro: `${whatYouGet("Pro")}. The money is for hosted speech.`,
  TopUp10: "Money to spend on hosted speech. No plan needed.",
  TopUp25: "Money to spend on hosted speech. No plan needed.",
};

const EVER_SOLD = CLOUD_ITEMS.filter((item) => Plans.isOffered(item, true, true, true));

const METERS: Readonly<Record<Plans.Meter, { readonly what: string; readonly units: number; readonly per: string }>> = {
  SpokenLetters: { what: "Speaking", units: 1_000, per: "for 1,000 letters" },
  HeardSeconds: { what: "Listening to a file", units: 60, per: "a minute" },
};

const COMPARED: readonly { readonly what: string; readonly own: string; readonly hosted: string }[] = [
  { what: "Price", own: "Free", hosted: `From ${priceOf("Link")}` },
  { what: "Account", own: "None", hosted: "An email address" },
  {
    what: "Where sound goes",
    own: "It stays on your computer, unless you set up a cloud voice",
    hosted: "Through our service and Cloudflare. We do not store it",
  },
  { what: "Fast local voices", own: "Yes, on a Mac with an Apple chip", hosted: `No. Hosted speech has ${counted(CLOUD_VOICES.length, "other English voice")}` },
  { what: "Copying your own voice", own: "Yes, with consent", hosted: "No" },
  { what: "Practice calls", own: "Yes", hosted: "Through a link to your own Bluebox" },
  { what: "Real calls", own: "Yes, from your own computer", hosted: "No" },
  { what: "An address online agents can reach", own: "You set up your own tunnel", hosted: "Yes, a link" },
  { what: "What must be awake", own: "Your computer", hosted: "Your computer for a link. Nothing for hosted speech" },
];

function ItemRow({ item, here }: { readonly item: Plans.Item; readonly here: Surroundings }) {
  const offered = here.offer?.items.some((entry) => entry.item === item && entry.offered) ?? false;
  return (
    <li className="flex flex-col items-start gap-3 border-t-2 border-border pt-4 first:border-t-0 first:pt-0">
      <div className="flex w-full flex-wrap items-baseline justify-between gap-x-4">
        <h3 data-sys="chicago" className="text-xl font-bold">
          {ITEM_NAMES[item]}
        </h3>
        <span data-sys="chicago" className="text-xl">
          {priceOf(item)}
        </span>
      </div>
      <p>{ABOUT[item]}</p>
      {sells(here.place, offered) ? (
        <LinkButton href={`/billing?item=${item}`}>Get {ITEM_NAMES[item]}</LinkButton>
      ) : here.place === "HostedService" ? (
        <p className="text-muted-foreground">Not for sale right now.</p>
      ) : null}
    </li>
  );
}

function WhereYouAre({ here }: { readonly here: Surroundings }) {
  if (!here.settled) return null;
  if (here.place === "OwnComputer") {
    return here.linked ? (
      <p>You are looking at your own copy. It sells nothing. It is linked to the hosted service, because you set that up.</p>
    ) : (
      <p>You are looking at your own copy. It sells nothing, and it never calls us unless you link it.</p>
    );
  }
  if (here.place === "PublicSite") {
    return linksToHosted(here.place, hostedAddress() !== undefined) ? (
      <HostedLink />
    ) : (
      <p>Hosting is not open yet. These are the planned prices. Nothing is for sale today.</p>
    );
  }
  return here.offer?.items.some((entry) => entry.offered) ? null : <p>Nothing is for sale right now.</p>;
}

export default function PricesPage() {
  const here = useResource(surroundings);
  return (
    <Page>
      <SystemWindow title="Prices" ariaLabel="Prices" paneClassName="flex flex-col items-start gap-5 p-5 sm:p-7">
        <PageTitle>Free on your own computer. Pay only if you want us to host a part.</PageTitle>
        <p>Bluebox is open source. Running it yourself is free and complete, with no account.</p>
        <LinkButton href="/run" strong>
          Run it yourself
        </LinkButton>
        <WhereYouAre here={here} />
      </SystemWindow>

      <section aria-label="What hosting costs" data-story='spec/core/plans.md, "Story: See what hosting costs"'>
        <SystemWindow title="Hosting" paneClassName="flex flex-col gap-5 p-5 sm:p-7">
          <h2 className="sr-only">What we can host for you</h2>
          <ul className="flex flex-col gap-5">
            {EVER_SOLD.map((item) => (
              <ItemRow key={item} item={item} here={here} />
            ))}
          </ul>
        </SystemWindow>
      </section>

      <SystemWindow title="What use costs" ariaLabel="What use costs" paneClassName="flex flex-col gap-4 p-5 sm:p-7">
        <ul className="flex flex-col gap-2">
          {CLOUD_METERS.map((meter) => {
            const { what, units, per } = METERS[meter];
            return (
              <li key={meter} className="flex flex-wrap justify-between gap-x-4">
                <span>{what}</span>
                <span>
                  {dollars(Plans.chargeMicros(meter, units))} {per}
                </span>
              </li>
            );
          })}
        </ul>
        <p>You pay first and spend after. At zero, work stops. You never get a bill for more.</p>
        <p>Work that fails costs nothing. $20 paid is $20 to spend, and it does not expire.</p>
        <p>{DAY_LIMITS} Two jobs can run at the same time.</p>
        <p>
          All customers together can use{" "}
          {here.offer === null ? "only so much each day" : `${dollars(here.offer.dayLimit)} a day`}. When that is reached, new work
          waits until midnight UTC.
        </p>
        <p>{SPEECH_LIMITS}</p>
      </SystemWindow>

      <Note title="What hosting does not do">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>It makes no real phone calls. Those stay on your own computer.</li>
          <li>It does not copy voices.</li>
          <li>A link works only while your computer is awake and Bluebox is running.</li>
        </ul>
      </Note>

      <section
        aria-label="Compare"
        data-story='spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"'
      >
        <SystemWindow title="Compare" paneClassName="p-5 sm:p-7">
          <div role="table" aria-label="Running it yourself and hosting, compared" className="flex flex-col gap-4">
            <div role="row" data-sys="chicago" className="grid grid-cols-2 gap-x-4 font-bold sm:grid-cols-3">
              <span role="columnheader" className="sr-only sm:not-sr-only" />
              <span role="columnheader">Run it yourself</span>
              <span role="columnheader">Hosted by us</span>
            </div>
            {COMPARED.map(({ what, own, hosted }) => (
              <div key={what} role="row" className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border pt-3 sm:grid-cols-3">
                <span role="rowheader" className="col-span-2 font-bold sm:col-span-1">
                  {what}
                </span>
                <span role="cell">{own}</span>
                <span role="cell">{hosted}</span>
              </div>
            ))}
          </div>
        </SystemWindow>
      </section>
    </Page>
  );
}
