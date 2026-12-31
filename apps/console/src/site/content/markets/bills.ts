import type { Market } from "../types.ts";

export const market: Market = {
  slug: "bills",
  name: "Bill negotiation",
  keyword: "ai to negotiate medical bills",
  keywords: [
    "ai negotiate bill",
    "ai to negotiate hospital bill",
    "ai to lower my internet bill",
    "ai to call the billing department",
    "someone to negotiate my bills for me",
    "ai to negotiate phone bill",
  ],
  title: "AI to Negotiate Medical Bills by Phone | Bluebox",
  description:
    "Bluebox calls the billing office for you, asks for an itemized bill, a lower amount or a payment plan, and reports back. First 15 minutes free.",
  headline: "Bluebox calls the billing office for you.",
  sub: "Type what to ask for, such as an itemized bill or a payment plan, and hear what they said.",
  asks: [
    "Call the hospital billing office and ask for an itemized bill for my March visit.",
    "Call my internet provider and ask if there is a cheaper plan at my address.",
    "Call the clinic and ask if they offer an interest-free payment plan.",
  ],
  points: [
    {
      title: "It makes the ask",
      body: "Bluebox asks for the itemized bill, the assistance application, a lower amount or a payment plan.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
    },
    {
      title: "You decide",
      body: "Bluebox tells you what they offered. You decide what to agree to.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "What can it ask for?",
      a: "An itemized bill, a financial assistance application, a lower amount or a payment plan. You choose what to ask.",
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
  post: "how-to-negotiate-a-medical-bill-by-phone",
};
