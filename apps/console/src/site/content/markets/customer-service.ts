import type { Market } from "../types.ts";

export const market: Market = {
  slug: "customer-service",
  name: "Customer service",
  keyword: "ai to wait on hold for me",
  keywords: [
    "app that waits on hold for you",
    "ai to call customer service",
    "ai that makes phone calls for me",
    "someone to call and cancel my subscription",
    "ai to call my internet provider",
    "ai to call the airline for a refund",
  ],
  title: "AI to Wait on Hold for Me and Make the Call | Bluebox",
  description:
    "Bluebox calls the airline, bank or internet provider for you, waits, does the talking and tells you what was said. Your first 15 minutes are free.",
  headline: "Skip the hold music. Bluebox makes the call.",
  sub: "Type what you need from the airline, bank or provider, and get back what they said.",
  asks: [
    "Call my internet provider and cancel my plan at the end of this billing cycle.",
    "Call the airline and ask where my refund for the cancelled flight is.",
    "Call the DMV office and ask what documents I need to renew in person.",
  ],
  points: [
    {
      title: "It waits, not you",
      body: "Bluebox sits through the phone menu and the hold music.",
    },
    {
      title: "It does the talking",
      body: "It makes your request to the person who answers, using the details you typed.",
    },
    {
      title: "You get the answer",
      body: "When the call ends, Bluebox tells you what was said.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "Who can it call?",
      a: "Airlines, banks, internet providers, government offices: any ordinary number you give it.",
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
  post: "how-to-stop-waiting-on-hold",
};
