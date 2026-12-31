import type { Market } from "../types.ts";

export const market: Market = {
  slug: "medication",
  name: "Pharmacy stock",
  keyword: "find a pharmacy with my medication in stock",
  keywords: [
    "find pharmacy with adderall in stock",
    "why can't i find a pharmacy with adderall in stock",
    "find a pharmacy that has my prescription in stock",
    "call pharmacies to check medication stock",
    "which pharmacy has my prescription",
  ],
  title: "Find a Pharmacy With My Medication in Stock | Bluebox",
  description:
    "Bluebox calls the pharmacy you choose, asks if your prescription is in stock, and tells you what they said. Your first 15 minutes are free.",
  headline: "Find out which pharmacy has your medication",
  sub: "Tell Bluebox what you take and which pharmacy to call. It asks about stock and reports back.",
  asks: [
    "Call Main Street Pharmacy and ask if generic Adderall XR 20 mg is in stock.",
    "Ask Oak Avenue Pharmacy when they expect Wegovy 1 mg and whether they keep a waitlist.",
    "Call my pharmacy and ask what they need to transfer my prescription to another store.",
  ],
  points: [
    {
      title: "It makes the calls",
      body: "Bluebox calls one pharmacy at a time, at the numbers you choose, and does the talking.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
    },
    {
      title: "You get the answer",
      body: "After each call, Bluebox tells you what the pharmacy said, so you know where to try next.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "Can it call more than one pharmacy?",
      a: "Yes, one call at a time. You start a call to each number, and it tells you what that pharmacy said.",
    },
    {
      q: "What if the pharmacy answers with a phone menu?",
      a: "Bluebox does not work through a phone menu or wait on hold, and many chain stores answer with one. It suits pharmacies where a person picks up.",
    },
    {
      q: "What can it ask?",
      a: "Whether your prescription is in stock, when it is expected, and what a transfer needs.",
    },
    {
      q: "Which numbers can it call?",
      a: "Ordinary numbers in the United States and Canada. Calls are in English and run up to 30 minutes each.",
    },
    {
      q: "What does it cost?",
      a: "Your first 15 minutes of calling are free. After that you pay by the minute.",
    },
  ],
  post: "how-to-find-a-pharmacy-with-your-medication-in-stock",
};
