import type { Market } from "../types.ts";

export const market: Market = {
  slug: "customer-service",
  name: "Customer service",
  keyword: "ai to call customer service",
  keywords: [
    "ai that makes phone calls for me",
    "ai to call customer service for me",
    "someone to call and cancel my subscription",
    "ai to call about my order",
    "ai to call a company for me",
    "call customer service without talking",
  ],
  title: "AI to Call Customer Service for You | Bluebox",
  description:
    "Bluebox calls the shop, the repair company or the front desk for you, asks your question and tells you what they said. Your first 15 minutes are free.",
  headline: "Get the answer without making the call",
  sub: "Type the number and what you need to know. Bluebox calls, asks, and tells you what they said.",
  asks: [
    "Call the furniture store and ask when my sofa will be delivered.",
    "Call the repair shop and ask if the part for my dishwasher has come in.",
    "Call my gym and ask what I need to do to cancel at the end of the month.",
  ],
  points: [
    {
      title: "It does the talking",
      body: "Bluebox makes your request to the person who answers, using the details you typed.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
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
      a: "Shops, repair companies, gyms, front desks, local offices: any ordinary number where a person picks up. It does not wait on hold or work through a phone menu.",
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
