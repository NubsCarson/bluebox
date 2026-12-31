import type { Market } from "../types.ts";

export const market: Market = {
  slug: "quotes",
  name: "Getting quotes",
  keyword: "ai that calls businesses for quotes",
  keywords: [
    "ai to call for quotes",
    "ai to call for prices",
    "someone to call plumbers for me",
    "ai to call auto shops for a quote",
    "what ai is best for quotes",
  ],
  title: "AI That Calls Businesses for Quotes | Bluebox",
  description:
    "Bluebox calls the mover, plumber or auto shop you choose, asks for a price and tells you what they said. One business per call. First 15 minutes free.",
  headline: "Get quotes without calling around.",
  sub: "Give Bluebox the job and a number. It calls the business and tells you what they quoted.",
  asks: [
    "Call this plumber and ask the price to replace a 50-gallon gas water heater.",
    "Call the mover and ask for a quote for a two-bedroom move on June 14.",
    "Call the auto shop and ask what front brake pads cost for a 2018 Civic.",
  ],
  points: [
    {
      title: "Same question every time",
      body: "Each business hears the job description you typed, so the quotes are easier to compare.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
    },
    {
      title: "You get the answers",
      body: "After each call, Bluebox tells you what the business said.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "Can it call several businesses?",
      a: "Yes, one call at a time. You start a call to each one with the same job description, and you get each answer.",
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
  post: "how-to-get-quotes-without-calling-around",
};
