import type { Post } from "../types.ts";

export const post: Post = {
  slug: "is-ai-cold-calling-legal",
  market: "sales",
  keyword: "is ai cold calling legal",
  title: "Is AI cold calling legal? US rules on consent and penalties",
  description:
    "AI voice calls are legal in the US only with the right consent. What the FCC, the FTC and state laws say, what each call can cost, and what is still grey.",
  date: "2026-12-30",
  summary:
    "In the US, cold calling consumers with an AI voice is illegal in most cases, because the FCC ruled in February 2024 that AI-generated voices are artificial voices under the Telephone Consumer Protection Act. AI voice calls are legal when you have the consent the law requires, and that depends on who you call, which line they answer and whether you are selling.",
  body: [
    { h2: "Is AI cold calling legal in the US?" },
    {
      p: "Mostly no, if you mean calling consumers who never agreed to it. On February 8, 2024 [the FCC announced a unanimous declaratory ruling](https://docs.fcc.gov/public/attachments/DOC-400393A1.pdf) that calls made with AI-generated voices are artificial under the Telephone Consumer Protection Act (TCPA). It took effect immediately. The FCC said its rules require telemarketers to get prior express written consent from consumers before robocalling them, and that AI-generated voices are held to the same standard.",
    },
    {
      p: "[The statute itself bars calls](https://www.law.cornell.edu/uscode/text/47/227) that use an artificial or prerecorded voice to cell phones and to residential lines without the prior express consent of the person called, with listed exceptions. Nothing in that wording depends on volume. One call placed by an AI voice is still a call that uses an artificial voice. Dialing the number by hand does not change that.",
    },
    {
      p: "This post describes US federal rules and a few state and foreign examples as of December 2026. Rules vary by state and country and they change. It is general information, not legal advice. If you only want an AI to run an errand for you, read [is AI calling illegal](/blog/is-ai-calling-illegal) instead.",
    },
    { h2: "What consent do you need for an AI voice call?" },
    {
      ul: [
        "A sales call to a consumer: prior express written consent. [The FTC describes a signed agreement](https://www.ftc.gov/business-guidance/resources/complying-telemarketing-sales-rule), which can be electronic, that shows the person agreed to these calls from that specific seller and names the number to call. It cannot be a condition of buying. Courts do not all agree on the word written: on February 25, 2026 [the Fifth Circuit held](https://www.ca5.uscourts.gov/opinions/pub/24/24-20379-CV0.pdf) that the statute asks only for prior express consent, which can be spoken. Written consent is the safer standard to meet.",
        "A call that sells nothing, to a cell phone: the statute still asks for prior express consent. The word written is in the FCC's telemarketing rules, not in this part of the statute.",
        "Consent from a lead seller: the FTC says a seller must get permission for prerecorded sales calls directly from the consumer, not through a lead generator, and that affiliates and marketing partners are not covered by it.",
      ],
    },
    {
      p: "You may have read about the FCC's one-to-one consent rule, adopted in December 2023, which would have required separate consent for each seller. The Eleventh Circuit vacated it on January 24, 2025 in a challenge brought by the Insurance Marketing Coalition, days before it was due to take effect. [Law firm Kelley Drye reported](https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/eleventh-circuit-vacates-tcpa-11-consent-rule) that the FCC had postponed the rule minutes before the decision and said the previous requirements for prior express written consent remain in effect.",
    },
    { h2: "What do the Do Not Call Registry and the FTC rule add?" },
    {
      p: "The FTC's Telemarketing Sales Rule applies to sales calls whatever voice makes them. According to [the FTC's guidance for businesses](https://www.ftc.gov/business-guidance/resources/qa-telemarketers-sellers-about-dnc-provisions-tsr), sellers must check their lists against the National Do Not Call Registry at least every 31 days. Data for the first five area codes is free. You may call a registered number if you have an established business relationship, which lasts 18 months after a purchase or payment and three months after an inquiry, or if you have the person's written permission.",
    },
    {
      ul: [
        "Stop when asked. A request not to be called again overrides any business relationship, and you must keep your own do-not-call list.",
        "Call homes only between 8 a.m. and 9 p.m. in the time zone of the person you are calling.",
        "Say promptly who the seller is and that the call is a sales call.",
        "An established business relationship does not permit prerecorded sales calls. Those need the written agreement described above.",
      ],
    },
    { h2: "Is AI cold calling businesses legal?" },
    {
      p: "It is less restricted, and less clear. The FTC says most calls to a business to solicit sales are exempt from the Do Not Call provisions, with an exception for sellers of nondurable office and cleaning supplies. Since May 16, 2024 [the FTC's rule also prohibits](https://www.govinfo.gov/content/pkg/FR-2024-04-16/html/2024-07180.htm) material misrepresentations and false or misleading statements in sales calls to businesses. The exemption does not switch off the TCPA either.",
    },
    {
      p: "The TCPA's artificial voice limits turn on the line, not on the buyer. The statute names cell phones and residential lines. A company's main landline is neither, but a founder's or a sales manager's direct number is often a cell phone, and you usually cannot tell before you dial. Treat an AI voice call to a business contact who never agreed to it as a real risk, not a loophole.",
    },
    { h2: "State laws, penalties and other countries" },
    {
      p: "States add their own rules. [Florida's telemarketing statute](http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0500-0599/0501/Sections/0501.059.html), section 501.059, bars unsolicited sales calls that use an automated dialing system or a recorded message without prior express written consent, and lets the person called recover actual damages or $500, whichever is greater, with up to three times that for a willful or knowing violation. California's [Business and Professions Code section 17941](https://codes.findlaw.com/ca/business-and-professions-code/bpc-sect-17941/) makes it unlawful to use a bot online to mislead someone about its artificial identity in order to sell, and removes liability when the bot is disclosed.",
    },
    {
      p: "The California law is written for online conversations, not phone calls, but the principle travels: say what is calling.",
    },
    {
      ul: [
        "TCPA artificial voice violations: $500 per violation in a private lawsuit, and up to three times that if the violation was willful or knowing.",
        "TCPA do-not-call violations: up to $500 per violation for someone who received more than one call in 12 months, with the same tripling.",
        "FTC Telemarketing Sales Rule: a civil penalty of up to $53,088 per violation, and each call may count as a separate violation.",
      ],
    },
    {
      p: "Other countries differ. In the UK, [the government's guidance for businesses](https://www.gov.uk/marketing-advertising-law/direct-marketing) says it is illegal to phone someone registered with the Telephone Preference Service without their permission, that calls with prerecorded messages need the permission of the individual or business first, and that fines reach 500,000 pounds per unsolicited call. Other countries, EU member states included, have their own rules.",
    },
    { h2: "What is clearly fine, clearly not, and grey" },
    {
      ul: [
        "Clearly fine: an AI voice call to a person who gave you written consent to receive AI or prerecorded calls from you at that number, placed in permitted hours, that says who is calling and stops when asked.",
        "Clearly not: AI voice sales calls to consumers from a bought or scraped list, calls to numbers on the Do Not Call Registry with no relationship or permission, and calling again after someone said stop.",
        "Grey: AI voice calls to business contacts who have not agreed to them, calls where you cannot tell if the number is a cell phone, consent wording that never mentions an artificial voice, and states with stricter laws than the federal ones.",
      ],
    },
    { h2: "Scripts and free options that keep you on the right side" },
    {
      p: "Get consent in writing where the lead comes in. A line next to an unticked box works: I agree that [company] may call me at this number about my request, including calls made with an AI or prerecorded voice. I understand this is not a condition of buying.",
    },
    {
      p: "On the phone, lead with the truth: Hi, this is an AI assistant calling for Maya at Northside Roofing. You asked for a quote on Tuesday and agreed to a call. Is now a good time? If the answer is no or stop, end the call and add the number to your own do-not-call list.",
    },
    {
      p: "The free option is to dial it yourself. The artificial voice rules are about artificial and prerecorded voices, so a live call in your own voice does not need that consent, though the Do Not Call Registry, calling hours and state laws still apply. Email is often the better first touch for a stranger, and a booking link lets a prospect pick the time for a call they actually want.",
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "Bluebox is not a dialer and will not work through a list. It makes one call at a time to a number you choose, in your own cloned voice or a ready-made one, and every call opens by saying it is an AI assistant calling on your behalf. It suits the calls you owe people: the follow-up someone asked for, a meeting confirmation, a question for a vendor. The first 15 minutes are free. Having the consent the law requires for each call is your responsibility.",
    },
  ],
  faq: [
    {
      q: "Is AI cold calling illegal?",
      a: "Calling US consumers with an AI voice without their prior consent generally violates the TCPA, following the FCC's February 2024 ruling. Sales calls need prior express written consent. With that consent, and within Do Not Call and state rules, AI voice calls are legal.",
    },
    {
      q: "Do I need consent if a person asked me to call them?",
      a: "An inquiry gives you three months to call under the FTC's Do Not Call rules. It does not by itself cover an artificial voice. For an AI voice sales call, get written consent that mentions AI or prerecorded calls when the person makes the request.",
    },
    {
      q: "Does saying the caller is an AI make the call legal?",
      a: "No. Disclosure is honest and some laws reward it, but the TCPA question is consent, not disclosure. A disclosed AI voice call to someone who never agreed to it can still be a violation.",
    },
    {
      q: "How much is the fine for an illegal AI call?",
      a: "Under the TCPA a person can sue for $500 per violation, tripled for willful or knowing violations. The FTC lists a civil penalty of up to $53,088 per violation of its telemarketing rule. State laws such as Florida's add their own damages.",
    },
  ],
  sources: [
    {
      name: "Federal Communications Commission: FCC Makes AI-Generated Voices in Robocalls Illegal (February 8, 2024)",
      url: "https://docs.fcc.gov/public/attachments/DOC-400393A1.pdf",
    },
    {
      name: "Cornell Law School Legal Information Institute: 47 U.S. Code 227, Restrictions on use of telephone equipment",
      url: "https://www.law.cornell.edu/uscode/text/47/227",
    },
    {
      name: "Federal Trade Commission: Q&A for Telemarketers and Sellers About DNC Provisions in TSR",
      url: "https://www.ftc.gov/business-guidance/resources/qa-telemarketers-sellers-about-dnc-provisions-tsr",
    },
    {
      name: "Federal Trade Commission: Complying with the Telemarketing Sales Rule",
      url: "https://www.ftc.gov/business-guidance/resources/complying-telemarketing-sales-rule",
    },
    {
      name: "Federal Register (FTC): Telemarketing Sales Rule, final rule on business calls and records (April 16, 2024)",
      url: "https://www.govinfo.gov/content/pkg/FR-2024-04-16/html/2024-07180.htm",
    },
    {
      name: "US Court of Appeals for the Fifth Circuit: Bradford v. Sovereign Pest Control of TX, No. 24-20379 (February 25, 2026)",
      url: "https://www.ca5.uscourts.gov/opinions/pub/24/24-20379-CV0.pdf",
    },
    {
      name: "Kelley Drye: Eleventh Circuit Vacates TCPA 1:1 Consent Rule",
      url: "https://www.kelleydrye.com/viewpoints/blogs/ad-law-access/eleventh-circuit-vacates-tcpa-11-consent-rule",
    },
    {
      name: "Florida Legislature: Florida Statutes section 501.059, Telephone solicitation",
      url: "http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0500-0599/0501/Sections/0501.059.html",
    },
    {
      name: "FindLaw: California Business and Professions Code section 17941",
      url: "https://codes.findlaw.com/ca/business-and-professions-code/bpc-sect-17941/",
    },
    {
      name: "GOV.UK: Marketing and advertising, the law. Direct marketing",
      url: "https://www.gov.uk/marketing-advertising-law/direct-marketing",
    },
  ],
};
