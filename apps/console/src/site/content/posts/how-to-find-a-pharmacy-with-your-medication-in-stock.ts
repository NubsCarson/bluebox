import type { Post } from "../types.ts";

export const post: Post = {
  slug: "how-to-find-a-pharmacy-with-your-medication-in-stock",
  market: "medication",
  keyword: "how to check if a pharmacy has a medication in stock",
  title: "How to Check If a Pharmacy Has Your Medication in Stock",
  description:
    "Which drugs are short right now, why pharmacies may not share stock by phone, a script for the call, and how transfers work for controlled prescriptions.",
  date: "2026-12-30",
  summary:
    "Check the FDA shortage database, then ask pharmacies one by one, giving the exact drug, strength, form and quantity. If nobody has it, ask the pharmacy that does have stock how the prescription should reach them, and ask your prescriber about alternatives.",
  body: [
    { h2: "The short answer" },
    {
      p: "[The FDA's shortage database](https://www.accessdata.fda.gov/scripts/drugshortages/default.cfm) tells you whether a drug is short nationally. It does not tell you which store has it. To find that out you still have to ask pharmacies directly, by phone or in person, with the exact drug, strength, form and quantity. Then you get the prescription to the store that can fill it.",
    },
    {
      p: "This guide is general information for the United States. It is not medical advice. Your prescriber and your pharmacist are the people to ask about your treatment, and pharmacy rules vary by state.",
    },
    { h2: "Which medications are in shortage right now?" },
    {
      p: "The FDA keeps a public Drug Shortages database. When we checked it on December 31, 2026, it listed several ADHD stimulants as currently in shortage: amphetamine mixed salts tablets, the generic form of Adderall, lisdexamfetamine capsules and chewable tablets, the generic form of Vyvanse, methylphenidate extended-release tablets and extended-release film, and the dextroamphetamine patch.",
    },
    {
      p: "GLP-1 drugs are a mixed picture. [The FDA says it determined](https://www.fda.gov/drugs/drug-alerts-and-statements/fda-clarifies-policies-compounders-national-glp-1-supply-begins-stabilize) that the tirzepatide shortage was resolved in December 2024 and the semaglutide shortage in February 2025. The same FDA page warns that patients and prescribers may still see intermittent and limited local supply disruptions. Liraglutide injection was still listed as in shortage when we checked.",
    },
    {
      p: "Shortages reach well beyond these names. [AJMC reported in July 2026](https://www.ajmc.com/view/active-us-drug-shortages-rise-for-third-straight-quarter) that the American Society of Health-System Pharmacists counted 227 active shortages in the second quarter of 2026, below a peak of 323 in early 2024, and that 16 percent of active shortages involved controlled substances. The lists change, so look at the FDA database on the day you search.",
    },
    { h2: "Why can't I find a pharmacy with Adderall in stock?" },
    {
      p: "Part of it is supply. [NBC News reported in 2023](https://www.nbcnews.com/health/health-news/adderall-shortage-pharmacies-still-unable-stock-enough-drug-patients-rcna80260) that the FDA confirmed the Adderall shortage in October 2022 after demand rose during the pandemic. Because Adderall is a controlled substance, the DEA limits how much of the active ingredient drugmakers can produce in a given period. A pharmacy cannot simply order more when its shelf is empty.",
    },
    {
      p: "Part of it is that stock is hard to see from outside. [The Baltimore Banner reported in 2023](https://www.thebanner.com/community/public-health/adhd-medication-shortage-causes-BDDT6SACVZDGXE7ZIAZOONAQ7Q/) on a patient who found that large chains would not give her information on their stock by phone, citing restrictions for controlled substances. Policies differ by chain and by store. Some pharmacies will not confirm controlled-substance stock by phone to anyone: not to you, not to a relative, not to an AI assistant. Others will answer for a patient they already know.",
    },
    { h2: "How do you find out if a pharmacy has a medication in stock?" },
    {
      ol: [
        "Write down the exact prescription from the label or your prescriber: drug name, brand or generic, strength, form such as tablet, capsule or extended release, and quantity.",
        "Look the drug up in the FDA Drug Shortages database so you know whether the problem is national or local.",
        "List the pharmacies you could realistically use: your usual one, other branches of the same chain, independent pharmacies, grocery and big-box pharmacies, and any mail-order option your insurance plan offers.",
        "Call or visit them one at a time. Start with the pharmacy that already has you on file.",
        "Ask the questions in the script below and note the answer, the time and who you spoke to.",
        "When a pharmacy says it can fill the prescription, ask right away how the prescription should reach them and whether they can set the medication aside.",
      ],
    },
    { h2: "What to say on the phone" },
    {
      p: "Keep it short and specific. Pharmacy staff are busy, and a clear question gets a faster answer. You can say something like this:",
    },
    {
      ul: [
        "Hi, I have a prescription for [drug], [strength], [form], quantity [number]. Are you able to fill that right now?",
        "If you can't share that over the phone, what is the best way for me to find out?",
        "If it is out, do you know when you expect more, or can you order it?",
        "Is a different strength, or the brand or generic version, available? I would ask my prescriber before changing anything.",
        "If my prescriber sends the prescription today, can you hold the medication for me?",
        "Do you accept my insurance plan?",
      ],
    },
    {
      p: "If the answer is that they do not discuss controlled medications by phone, take it at face value. Thank them and ask what they suggest. Some pharmacies will only answer in person, or only once they have the prescription.",
    },
    { h2: "Can a prescription be transferred to another pharmacy?" },
    {
      p: "For controlled substances there is a federal rule. Under [a DEA regulation that took effect](https://www.govinfo.gov/content/pkg/FR-2023-07-27/html/2023-15847.htm) on August 28, 2023, an electronic prescription for a Schedule II to V controlled substance may be transferred from one retail pharmacy to another for its first fill. It can happen one time only, and only at the patient's request.",
    },
    {
      p: "The conditions are strict. The prescription has to stay electronic, the transfer has to be communicated directly between two licensed pharmacists, and it is allowed only where state or other applicable law permits it. The rule does not cover paper, phoned-in or faxed prescriptions. Schedule II prescriptions cannot be refilled, so every fill starts with a new prescription.",
    },
    {
      p: "In practice, ask the pharmacy that has the medication whether it can receive a transfer. If it cannot, or your state does not allow it, ask your prescriber's office to cancel the original prescription and send a new one to the pharmacy that has stock. For medications that are not controlled, ask the new pharmacy how it handles transfers.",
    },
    { h2: "Ask your prescriber about alternatives, and ask for help" },
    {
      p: "[The FDA's advice](https://www.fda.gov/drugs/drug-safety-and-availability/drug-shortages) for a drug that is already in its shortage database is to talk with your health care provider or pharmacist about other treatment options during the shortage. Bring your notes from the calls: which strengths, forms, and brand or generic versions pharmacies said they had. Whether a different strength, form or medication is right for you is your prescriber's decision.",
    },
    {
      p: "You also do not have to make every call alone. These options are free:",
    },
    {
      ul: [
        "Ask your prescriber's office whether staff can call pharmacies or know which ones have been filling the drug.",
        "Ask your regular pharmacist whether they can check other locations or suggest a pharmacy to try.",
        "Split the list with a friend or family member so each of you makes a few calls.",
        "Call the member number on your insurance card and ask whether a mail-order pharmacy is an option for your prescription.",
      ],
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "Bluebox makes phone calls for you. You type what you need, such as asking a pharmacy whether your prescription is in stock. It places the call, does the talking, and tells you what was said. It makes one call at a time, to numbers you choose, in your own cloned voice or a ready-made one. The first 15 minutes of calling are free.",
    },
    {
      p: "Every call opens by saying it is an AI assistant calling on your behalf. The same limits apply to it as to you. A pharmacy that will not discuss controlled-substance stock by phone will not make an exception for an AI caller.",
    },
  ],
  faq: [
    {
      q: "Is there a website that shows which pharmacy has my medication?",
      a: "The FDA Drug Shortages database shows whether a drug is in shortage nationally, not what an individual store has on its shelf. For store-level answers you still need to ask the pharmacy.",
    },
    {
      q: "Why won't the pharmacy tell me if they have Adderall?",
      a: "Many pharmacies limit what they say about controlled substances by phone, and policies differ by chain and store. Ask what the best way to find out is. Some will answer in person or for existing patients.",
    },
    {
      q: "Can I transfer an Adderall prescription to another pharmacy?",
      a: "A DEA rule in effect since August 28, 2023 allows a one-time transfer of an electronic controlled-substance prescription for its first fill, at the patient's request, where state law permits. Otherwise your prescriber can send a new prescription.",
    },
    {
      q: "Are Ozempic and Wegovy still in shortage?",
      a: "The FDA determined the semaglutide shortage was resolved in February 2025, while noting that intermittent local supply disruptions can still happen. Check the FDA database for the current status.",
    },
  ],
  sources: [
    {
      name: "FDA: Drug Shortages database, current and resolved shortages",
      url: "https://www.accessdata.fda.gov/scripts/drugshortages/default.cfm",
    },
    {
      name: "FDA: Drug Shortages",
      url: "https://www.fda.gov/drugs/drug-safety-and-availability/drug-shortages",
    },
    {
      name: "FDA: FDA clarifies policies for compounders as national GLP-1 supply begins to stabilize",
      url: "https://www.fda.gov/drugs/drug-alerts-and-statements/fda-clarifies-policies-compounders-national-glp-1-supply-begins-stabilize",
    },
    {
      name: "Federal Register (DEA): Transfer of Electronic Prescriptions for Schedules II-V Controlled Substances Between Pharmacies for Initial Filling",
      url: "https://www.govinfo.gov/content/pkg/FR-2023-07-27/html/2023-15847.htm",
    },
    {
      name: "AJMC: Active US Drug Shortages Rise for Third Straight Quarter",
      url: "https://www.ajmc.com/view/active-us-drug-shortages-rise-for-third-straight-quarter",
    },
    {
      name: "NBC News: Adderall shortage, pharmacies still unable to stock enough of the drug for patients",
      url: "https://www.nbcnews.com/health/health-news/adderall-shortage-pharmacies-still-unable-stock-enough-drug-patients-rcna80260",
    },
    {
      name: "The Baltimore Banner: Regulators and drug makers deflect blame in ADHD medication shortage",
      url: "https://www.thebanner.com/community/public-health/adhd-medication-shortage-causes-BDDT6SACVZDGXE7ZIAZOONAQ7Q/",
    },
  ],
};
