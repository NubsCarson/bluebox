import type { Market } from "../types.ts";

export const market: Market = {
  slug: "bills",
  name: "Billing questions",
  keywords: [
    "ai to call the billing department",
    "someone to call about my medical bill",
    "ask for an itemized bill by phone",
    "ask for a payment plan by phone",
  ],
  title: "Have Bluebox Call the Billing Office and Ask | Bluebox",
  description:
    "Bluebox calls the billing office for you, asks for an itemized bill, a lower amount or a payment plan, and tells you what they said. First 15 minutes free.",
  headline: "Bluebox calls the billing office for you.",
  sub: "Type what to ask for, such as an itemized bill or a payment plan, and hear what they said.",
  asks: [
    "Call my dentist's office and ask for an itemized bill for my March visit.",
    "Call the vet and ask if I can pay Luna's bill in two parts.",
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
      q: "Does it negotiate for me?",
      a: "No. It asks what you typed and tells you the answer. It never agrees to pay for anything, and it cannot promise a lower bill.",
    },
    {
      q: "What if the office answers with a phone menu?",
      a: "Bluebox does not work through a phone menu or wait on hold, and large hospitals often use both. Give it a number that reaches a person.",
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
